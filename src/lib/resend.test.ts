import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { keepResending } from "@/lib/resend"

type Screen = EventTarget & { visibilityState: string }
let screen: Screen
let phone: EventTarget
let signal: { onLine: boolean }
let waiting: boolean
let asked: boolean[]
let answer: unknown
let stop: () => void

beforeEach(() => {
    vi.useFakeTimers()
    screen = Object.assign(new EventTarget(), { visibilityState: "visible" })
    phone = new EventTarget()
    signal = { onLine: true }
    vi.stubGlobal("document", screen)
    vi.stubGlobal("window", phone)
    vi.stubGlobal("navigator", signal)
    waiting = true
    asked = []
    answer = "device"
    stop = keepResending({ waiting: () => waiting, resend: async (quiet) => { asked.push(quiet); return answer } })
})
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe("触らなくても送り直す", () => {
    it("電波が戻った知らせで、すぐと 3 秒後", async () => {
        phone.dispatchEvent(new Event("online"))
        expect(asked).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(3_000)
        expect(asked).toHaveLength(2)
    })
    it("ほかのアプリから戻ったとき。隠れたときは送らない", () => {
        screen.visibilityState = "hidden"
        screen.dispatchEvent(new Event("visibilitychange"))
        expect(asked).toHaveLength(0)
        screen.visibilityState = "visible"
        screen.dispatchEvent(new Event("visibilitychange"))
        expect(asked).toHaveLength(1)
    })
    it("★戻った知らせが来なくても、画面が出ている間は 30 秒ごと", async () => {
        await vi.advanceTimersByTimeAsync(90_000)
        expect(asked).toEqual([true, true, true])
    })
    it("送るものが無い・電波なしのときは、何もしない。画面を離れたら止まる", async () => {
        waiting = false
        await vi.advanceTimersByTimeAsync(60_000)
        waiting = true
        signal.onLine = false
        await vi.advanceTimersByTimeAsync(60_000)
        signal.onLine = true
        stop()
        phone.dispatchEvent(new Event("online"))
        await vi.advanceTimersByTimeAsync(60_000)
        expect(asked).toEqual([])
    })
    it("★断られ続けたら、3 回目だけ画面に出す（毎回は出さない）。届くようになったら数え直す", async () => {
        answer = false
        await vi.advanceTimersByTimeAsync(5 * 30_000)
        expect(asked).toEqual([true, true, false, true, true])
        answer = "server"
        await vi.advanceTimersByTimeAsync(30_000)
        answer = false
        asked = []
        await vi.advanceTimersByTimeAsync(3 * 30_000)
        expect(asked).toEqual([true, true, false])
    })
})
