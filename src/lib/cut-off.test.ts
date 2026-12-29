import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cutOff, TimedOut, watchSilence } from "@/lib/cut-off"

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe("cutOff（待つ長さを決めて切り上げる）", () => {
    it("間に合えば、その答えを返し、時計を残さない", async () => {
        await expect(cutOff(1000, async () => "ok")).resolves.toBe("ok")
        expect(vi.getTimerCount()).toBe(0)
    })

    it("★返事が来ないままなら TimedOut。切り上げたことも伝える", async () => {
        let signal: AbortSignal | undefined
        const waiting = cutOff(1000, (s) => { signal = s; return new Promise<never>(() => {}) })
        const failed = expect(waiting).rejects.toBeInstanceOf(TimedOut)
        await vi.advanceTimersByTimeAsync(999)
        expect(signal?.aborted).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        await failed
        expect(signal?.aborted).toBe(true)
    })

    it("その場で投げても、失敗として返す（呼ぶ側で落ちない）", async () => {
        await expect(cutOff(1000, () => { throw new Error("x") })).rejects.toThrow("x")
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe("watchSilence（何も届かないままの見張り）", () => {
    it("★届き続けている間は、合計が長くても切らない", async () => {
        const watch = watchSilence(1000)
        for (let i = 0; i < 10; i++) {
            await vi.advanceTimersByTimeAsync(900)
            watch.heard()
        }
        expect(watch.signal.aborted).toBe(false)
        await vi.advanceTimersByTimeAsync(1000)
        expect(watch.signal.aborted).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
    })

    it("終えたら切らない。切ったあとに届いても、時計を戻さない", async () => {
        const done = watchSilence(1000)
        done.stop()
        await vi.advanceTimersByTimeAsync(5000)
        expect(done.signal.aborted).toBe(false)

        const cut = watchSilence(1000)
        await vi.advanceTimersByTimeAsync(1000)
        cut.heard()
        expect(vi.getTimerCount()).toBe(0)
    })
})
