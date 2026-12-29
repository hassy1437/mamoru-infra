import { describe, expect, it } from "vitest"
import { LOOK_WAITS_MS, lookForFinalization, readyToFinalize, recordFinalization } from "@/lib/record-finalization"
import type { Recorded, Why } from "@/lib/report-check"
import type { ReportVersion } from "@/lib/report-version"

const shown: ReportVersion = { soukatsu: "s1", itiran: null, property: "p", forms: {}, delivered: [], finalized: ["old"] }
const none = async () => {}
/** 確かめるたびに、順に返す（足りなければ最後のものをくり返す） */
const answers = (...list: (Partial<ReportVersion> | Why)[]) => {
    const state = { asked: 0 }
    const check = async (): Promise<ReportVersion | Why> => {
        const next = list[Math.min(state.asked++, list.length - 1)]
        return typeof next === "string" ? next : { ...shown, ...next }
    }
    return { state, check }
}
const run = async (sent: Recorded, ...list: (Partial<ReportVersion> | Why)[]) => {
    const { state, check } = answers(...list)
    let sends = 0, unsure = 0
    const outcome = await recordFinalization(shown, { check, wait: none, onUnsure: () => { unsure++ }, send: async () => { sends++; return sent } })
    return { outcome, sends, unsure, asked: state.asked }
}
const CUT: Recorded = { kind: "unknown", why: "network" }

describe("readyToFinalize（金額を見せる前と、確定する前の確かめ）", () => {
    it("同じなら、いま効いている確定の番号", async () => {
        expect(await readyToFinalize(shown, answers({}).check)).toEqual(["old"])
    })
    it("直された・先に確定された", async () => {
        expect(await readyToFinalize(shown, answers({ soukatsu: "s2" }).check)).toEqual({ kind: "changed", names: ["総括表"], taken: false })
        expect(await readyToFinalize(shown, answers({ finalized: ["old", "new"] }).check)).toEqual({ kind: "changed", names: [], taken: true })
    })
    it("★確定の記録が読めないときは進めない", async () => {
        expect(await readyToFinalize(shown, answers({ finalized: null }).check)).toEqual({ kind: "stopped", why: "server" })
        expect(await readyToFinalize(shown, answers("auth").check)).toEqual({ kind: "stopped", why: "auth" })
    })
})

describe("recordFinalization（確定の記録）", () => {
    it("ふつうに終わる", async () => {
        expect(await run({ kind: "ok" }, {})).toEqual({ outcome: { kind: "finalized" }, sends: 1, unsure: 0, asked: 1 })
    })
    it("★直されていたら送らない", async () => {
        const r = await run({ kind: "ok" }, { property: "p2" })
        expect(r.outcome.kind).toBe("changed")
        expect(r.sends).toBe(0)
    })
    it("★返事が切れた → 記録が増えていれば「確定した」。送り直さない", async () => {
        expect(await run(CUT, {}, { finalized: ["old", "new"] })).toEqual({ outcome: { kind: "finalized" }, sends: 1, unsure: 1, asked: 2 })
    })
    it("★遅れて届いても、待ってもう一度見る", async () => {
        expect((await run(CUT, {}, {}, {}, { finalized: ["old", "new"] })).outcome).toEqual({ kind: "finalized" })
    })
    it("★何度見ても無ければ「見つからない」。自動では送り直さない", async () => {
        const r = await run(CUT, {})
        expect(r).toEqual({ outcome: { kind: "missing" }, sends: 1, unsure: 1, asked: 1 + LOOK_WAITS_MS.length })
    })
    it("★見られないままなら「分からない」。前からある確定を覚えておく", async () => {
        expect((await run(CUT, {}, "network")).outcome).toEqual({ kind: "unknown", why: "network", before: ["old"] })
        expect((await run(CUT, {}, { finalized: null })).outcome).toEqual({ kind: "unknown", why: "server", before: ["old"] })
        // 途中で見られなくても、最後に見られて無ければ「見つからない」
        expect((await run(CUT, {}, "network", "network", {})).outcome).toEqual({ kind: "missing" })
    })
    it("ログイン切れ・断られた", async () => {
        expect((await run({ kind: "auth" }, {})).outcome).toEqual({ kind: "stopped", why: "auth" })
        expect(await run(CUT, {}, "auth")).toMatchObject({ outcome: { kind: "unknown", why: "auth" }, asked: 2 })
        expect((await run({ kind: "refused", message: "DUPLICATE_CONFIRM_REQUIRED" }, {})).outcome).toEqual({ kind: "refused", message: "DUPLICATE_CONFIRM_REQUIRED" })
    })
    it("「もう一度確かめる」は、送る前にあった確定と比べる", async () => {
        expect(await lookForFinalization(["old"], { check: answers({ finalized: ["old", "new"] }).check, wait: none })).toEqual({ kind: "finalized" })
        expect(await lookForFinalization(["old"], { check: answers({}).check, wait: none })).toEqual({ kind: "missing" })
    })
})
