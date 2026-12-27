import { describe, expect, it } from "vitest"
import { baseFrom, type DraftBody } from "@/lib/draft-rules"
import { isNotKept, setNotKept, subscribeNotKept, tellingKept } from "@/lib/not-kept"

const BASE = baseFrom(null, [])
const body = (memo: string): DraftBody => ({ soukatsu_id: "s", itiran_id: "i", property_id: null, payload: { memo } })

describe("圏外の帯に伝える、残せたかどうか", () => {
    /** answer … 端末に書いたときの答え（broken … 保存先が使えない） */
    const setup = () => {
        const env = { answer: true as boolean | "broken" }
        const told = { kept: true }
        const store = tellingKept({
            load: async () => null,
            save: async () => {
                if (env.answer === "broken") throw new Error("no storage")
                return env.answer
            },
            markSynced: async () => false,
            markClashed: async () => {},
            remove: async () => {},
        }, (kept) => { told.kept = kept })
        const keep = (memo: string, synced = false) => store.save("k", body(memo), null, BASE, synced)
        const arrived = (memo: string) => store.markSynced("k", body(memo), "2026-01-01T00:00:00.000Z")
        return { env, told, keep, arrived }
    }
    it.each([["別のタブの分がある", false], ["保存先が使えない", "broken"]] as const)("★残せなければ、残っていないと伝える（%s）。残せたら戻す", async (_, answer) => {
        const { env, told, keep } = setup()
        env.answer = answer
        await keep("甲").catch(() => {})
        expect(told.kept).toBe(false)
        env.answer = true
        await keep("甲乙")
        expect(told.kept).toBe(true)
    })
    it("残せなくても、サーバーに入ったら、残っていると伝える", async () => {
        const { env, told, keep, arrived } = setup()
        env.answer = false
        await keep("甲")
        await arrived("甲")
        expect(told.kept).toBe(true)
    })
    it("★送っている間に書き足した分が残せなければ、前の分が届いても、残っていないと伝える", async () => {
        const { env, told, keep, arrived } = setup()
        env.answer = false
        await keep("甲")
        await keep("甲乙")
        await arrived("甲")
        expect(told.kept).toBe(false)
        await arrived("甲乙")
        expect(told.kept).toBe(true)
    })
    it("★「ほかの人の分を残す」で端末に書けなかったときは、画面は自分の分のまま。前の答えを変えない", async () => {
        const { env, told, keep } = setup()
        env.answer = "broken"
        await keep("甲").catch(() => {})
        await expect(keep("同僚", true)).rejects.toThrow()
        expect(told.kept).toBe(false)
    })
    it("「ほかの人の分を残す」で、別のタブの分があって書けなくても、その分はサーバーにある", async () => {
        const { env, told, keep } = setup()
        env.answer = false
        await keep("甲")
        await keep("同僚", true)
        expect(told.kept).toBe(true)
    })
    it("変わったときだけ、帯に知らせる", () => {
        const seen: boolean[] = []
        const stop = subscribeNotKept(() => seen.push(isNotKept()))
        for (const value of [true, true, false]) setNotKept(value)
        stop()
        setNotKept(true)
        setNotKept(false)
        expect(seen).toEqual([true, false])
    })
})
