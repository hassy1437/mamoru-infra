import { expect, it } from "vitest"
import { inTurn, isSending } from "@/lib/send-lane"

const tick = () => new Promise((r) => setTimeout(r, 0))
/** 手で終わらせる仕事 */
function job(log: string[], name: string) {
    let finish: (error?: Error) => void = () => {}
    const work = () => {
        log.push(name)
        return new Promise<string>((resolve, reject) => { finish = (error) => (error ? reject(error) : resolve(name)) })
    }
    return { work, finish: (error?: Error) => finish(error) }
}

it("同じ点検票は 1 本ずつ。待っている間に来た新しいほうだけを送り、結果はどちらにも返す", async () => {
    const log: string[] = []
    const [a, b, c] = ["a", "b", "c"].map((n) => job(log, n))
    const first = inTurn("k", a.work)
    const second = inTurn("k", b.work)
    const third = inTurn("k", c.work)
    expect(log).toEqual(["a"])
    a.finish()
    expect(await first).toBe("a")
    await tick()
    expect(log).toEqual(["a", "c"])
    c.finish()
    expect(await Promise.all([second, third])).toEqual(["c", "c"])
    await tick()
    expect(isSending("k")).toBe(false)
})
it("ほかの点検票は待たせない", () => {
    const log: string[] = []
    void inTurn("k1", job(log, "a").work)
    void inTurn("k2", job(log, "b").work)
    expect(log).toEqual(["a", "b"])
})
it("失敗しても、次が止まらない", async () => {
    const log: string[] = []
    const [a, b] = ["a", "b"].map((n) => job(log, n))
    const first = inTurn("k3", a.work)
    const second = inTurn("k3", b.work)
    a.finish(new Error("x"))
    await expect(first).rejects.toThrow("x")
    await tick()
    b.finish()
    expect(await second).toBe("b")
})
