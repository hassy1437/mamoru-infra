import { describe, expect, it } from "vitest"
import { recordDelivery, RESEND_MAX, type Attempt } from "@/lib/record-delivery"
import type { Recorded, Why } from "@/lib/report-check"
import type { ReportVersion } from "@/lib/report-version"

const base: ReportVersion = { soukatsu: "s1", itiran: "i1", property: "p", forms: { shokaki: "f1" }, delivered: [], finalized: ["k1"] }
const CUT: Recorded = { kind: "unknown", why: "network" }
type Step = "ok" | "届いたが返事が切れた" | "届く前に切れた" | "サーバーの不具合" | "ログイン切れ" | "断られた"

/** 納品の記録を持つ、にせの DB。steps … 送るたびに起きること・checks … 確かめが失敗する回（1 から） */
function stand(steps: Step[], opts: { checks?: Record<number, Why>; edit?: number; other?: number; late?: number } = {}) {
    const db = { ...base, delivered: [...base.delivered] }
    const attempt: Attempt = { id: "own", unsure: false, shown: base }
    const log = { sent: [] as string[], checks: 0, unsure: 0 }
    const io = {
        wait: async () => {},
        onUnsure: () => { log.unsure++ },
        check: async (): Promise<ReportVersion | Why> => {
            const n = ++log.checks
            if (opts.edit === n) db.forms = { shokaki: "f2" }
            if (opts.other === n) db.delivered.push({ id: "other", type: "機器点検" })
            if (opts.late === n) db.delivered.push({ id: "own", type: "機器点検" })
            return opts.checks?.[n] ?? { ...db, delivered: [...db.delivered] }
        },
        send: async (): Promise<Recorded> => {
            log.sent.push(attempt.id)
            // ★同じ番号は 2 回は記録しない（deliver_report の主キー）
            if (db.delivered.some((d) => d.id === attempt.id)) return { kind: "unknown", why: "server" }
            const step = steps[log.sent.length - 1] ?? "ok"
            if (step === "ok" || step === "届いたが返事が切れた") db.delivered.push({ id: attempt.id, type: "機器点検" })
            if (step === "ok") return { kind: "ok" }
            if (step === "ログイン切れ") return { kind: "auth" }
            if (step === "断られた") return { kind: "refused", message: "INT3b: 取消済み" }
            return step === "サーバーの不具合" ? { kind: "unknown", why: "server" } : CUT
        },
    }
    return { db, attempt, log, run: () => recordDelivery(attempt, "機器点検", io) }
}

describe("recordDelivery（納品の記録）", () => {
    it("ふつうに終わる: 1 回確かめて、1 回送る", async () => {
        const t = stand(["ok"])
        expect(await t.run()).toEqual({ kind: "delivered" })
        expect(t.log).toEqual({ sent: ["own"], checks: 1, unsure: 0 })
    })

    it("★届いたが返事が切れた → 自分の番号の記録を見つけて「納品した」。送り直さない", async () => {
        const t = stand(["届いたが返事が切れた"])
        expect(await t.run()).toEqual({ kind: "delivered" })
        expect(t.log).toEqual({ sent: ["own"], checks: 2, unsure: 1 })
        expect(t.db.delivered).toHaveLength(1)
    })

    it("★届く前に切れた → 同じ番号で送り直す", async () => {
        const t = stand(["届く前に切れた", "ok"])
        expect(await t.run()).toEqual({ kind: "delivered" })
        expect(t.log.sent).toEqual(["own", "own"])
        expect(t.db.delivered).toHaveLength(1)
    })

    it("★切れ続ける → 送り直しは決めた回数まで。「まだ分からない」で止まる", async () => {
        const t = stand(["サーバーの不具合", "届く前に切れた", "サーバーの不具合", "ok"])
        expect(await t.run()).toEqual({ kind: "unknown", why: "server" })
        expect(t.log.sent).toHaveLength(1 + RESEND_MAX)
        expect(t.db.delivered).toEqual([])
    })

    it("★「もう一度確かめる」: 遅れて届いていたら、送らずに「納品した」", async () => {
        const t = stand(["届く前に切れた", "届く前に切れた", "届く前に切れた"], { late: 5 })
        expect((await t.run()).kind).toBe("unknown")
        expect(await t.run()).toEqual({ kind: "delivered" })
        expect(t.log.sent).toHaveLength(3)
        expect(t.db.delivered).toHaveLength(1)
    })

    it("★送り直したあとに最初の分が届いても、記録は 1 つ", async () => {
        const t = stand(["届く前に切れた", "届く前に切れた"], { late: 3 })
        expect(await t.run()).toEqual({ kind: "delivered" })
        expect(t.db.delivered).toHaveLength(1)
    })

    it.each([["edit", ["消火器点検票"], false], ["other", [], true]] as const)("★送る直前に直された・先に納品された（%s） → 1 回も送らない", async (key, names, taken) => {
        const t = stand(["ok"], { [key]: 1 })
        expect(await t.run()).toEqual({ kind: "changed", names, taken })
        expect(t.log.sent).toEqual([])
        expect(t.attempt.unsure).toBe(false)
    })

    it("★送り直す前にも確かめる: 切れたあとに直されていたら、送り直さない", async () => {
        const t = stand(["届く前に切れた", "ok"], { edit: 2 })
        expect(await t.run()).toEqual({ kind: "changed", names: ["消火器点検票"], taken: false })
        expect(t.log.sent).toHaveLength(1)
        expect(t.attempt.unsure).toBe(true)
    })

    it("★届いていて、そのあとに直された → 「直された」ではなく「納品した」", async () => {
        const t = stand(["届いたが返事が切れた"], { edit: 2 })
        expect(await t.run()).toEqual({ kind: "delivered" })
    })

    it.each(["network", "server", "auth"] as const)("確かめられない（%s）: 送る前なら「まだ納品していない」、送ったあとなら「分からない」", async (why) => {
        const before = stand(["ok"], { checks: { 1: why } })
        expect(await before.run()).toEqual({ kind: "stopped", why })
        expect(before.log.sent).toEqual([])
        const after = stand(["届いたが返事が切れた"], { checks: { 2: why } })
        expect(await after.run()).toEqual({ kind: "unknown", why })
        expect(after.log.sent).toHaveLength(1)
    })

    it("★ログイン切れは送り直さない。1 回目なら「まだ納品していない」、送り直しでなら「分からない」", async () => {
        expect(await stand(["ログイン切れ"]).run()).toEqual({ kind: "stopped", why: "auth" })
        expect(await stand(["届く前に切れた", "ログイン切れ"]).run()).toEqual({ kind: "unknown", why: "auth" })
    })

    it("DB が決まりで断ったら、そのわけを返す（送り直さない）", async () => {
        const t = stand(["断られた"])
        expect(await t.run()).toEqual({ kind: "refused", message: "INT3b: 取消済み" })
        expect(t.log.sent).toHaveLength(1)
    })
})
