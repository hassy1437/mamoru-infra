import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { canWriteOffline, cannotOpenOffline, getReadiness, onReadinessChanged, prepareForms, readinessOf, readyLine, stopPreparing, type KeptState, type Readiness } from "@/lib/offline-ready"
import { inTurn } from "@/lib/send-lane"

type Data = { type: string; forms?: { path: string }[]; form?: { path: string } }
type Answer = { state: KeptState; why?: string }

/** 偽の部品（sw.js）。端末に入っているものと、頼まれたことを覚える */
let onDevice: Record<string, KeptState>
let asked: string[]
/** 1 枚を取った結果（無ければ、入る） */
let results: Record<string, () => Answer | Promise<Answer>>
/** 前の版の部品は、知らない頼みに返事をしない */
let old: boolean
let signal: { onLine: boolean; serviceWorker?: unknown }
let screen: EventTarget & { visibilityState: string }
let phone: EventTarget
let workers: EventTarget & { ready: Promise<unknown>; controller: unknown }
/** 一覧に出た文（変わったときだけ） */
let lines: (string | null)[]
let unwatch: () => void

class FakeChannel {
    port1 = { onmessage: null as ((e: { data: unknown }) => void) | null, close: () => {} }
    port2 = { postMessage: (data: unknown) => queueMicrotask(() => this.port1.onmessage?.({ data })) }
}

const worker = {
    postMessage: (data: Data, [port]: { postMessage: (m: unknown) => void }[] = []) => {
        asked.push(data.type + (data.form ? ` ${data.form.path}` : ""))
        if (old || !port) return
        port.postMessage("here")
        if (data.type === "look-forms") port.postMessage(data.forms!.map((f) => onDevice[f.path] ?? "none"))
        if (data.type === "keep-form") {
            const { path } = data.form!
            void Promise.resolve(results[path]?.() ?? { state: "ready" }).then((a) => { onDevice[path] = a.state; port.postMessage(a) })
        }
    },
}

const HOUR = 60 * 60 * 1000
const forms = (...paths: string[]) => paths.map((path) => ({ path, version: "1" }))
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const states = () => Object.fromEntries(getReadiness().states ?? [])
const line = () => { const l = readyLine(getReadiness(), signal.onLine); return l && l.text + (l.more ?? "") }
const comeBack = () => { screen.visibilityState = "visible"; screen.dispatchEvent(new Event("visibilitychange")) }
const kept = () => asked.filter((a) => a.startsWith("keep-form")).map((a) => a.split(" ")[1])

beforeEach(() => {
    vi.useFakeTimers()
    onDevice = {}
    asked = []
    results = {}
    old = false
    lines = []
    screen = Object.assign(new EventTarget(), { visibilityState: "visible" })
    phone = new EventTarget()
    workers = Object.assign(new EventTarget(), { ready: Promise.resolve({ active: worker }), controller: worker })
    signal = { onLine: true, serviceWorker: workers }
    vi.stubGlobal("document", screen)
    vi.stubGlobal("window", phone)
    vi.stubGlobal("navigator", signal)
    vi.stubGlobal("MessageChannel", FakeChannel)
    unwatch = onReadinessChanged(() => { if (lines.at(-1) !== line()) lines.push(line()) })
})
afterEach(() => { unwatch(); stopPreparing(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe("一覧を開いたら、点検票を 1 枚ずつ端末に入れる", () => {
    it("渡した順に、1 枚ずつ。進みと、終わりが出る", async () => {
        prepareForms(forms("/a", "/b", "/c"))
        await settle()
        expect(kept()).toEqual(["/a", "/b", "/c"])
        expect(lines).toEqual(["圏外でも書けるように準備中（1／3）", "圏外でも書けるように準備中（2／3）", "圏外でも書けるように準備中（3／3）", "点検票は全部、圏外でも書けます"])
    })
    it("★1 枚が終わるまで、次を頼まない", async () => {
        let finish: (a: Answer) => void = () => {}
        results["/a"] = () => new Promise((resolve) => { finish = resolve })
        prepareForms(forms("/a", "/b"))
        await settle(10_000)
        expect(kept()).toEqual(["/a"])
        finish({ state: "ready" })
        await settle()
        expect(kept()).toEqual(["/a", "/b"])
    })
    it("新しい写しがもうあるものは、頼まない。全部あれば「準備中」と出さない", async () => {
        onDevice = { "/a": "ready", "/b": "old" }
        prepareForms(forms("/a", "/b"))
        await settle()
        expect(kept()).toEqual(["/b"])
        lines = []
        prepareForms([{ path: "/a", version: "2" }])
        await settle()
        expect(lines).toEqual([null, "点検票は全部、圏外でも書けます"])
    })
    it("同じ一覧に戻ったときは、いまの状態を見直すだけ", async () => {
        prepareForms(forms("/a", "/b"))
        await settle()
        asked = []
        prepareForms(forms("/b", "/a"))
        await settle()
        expect(asked).toEqual(["look-forms"])
    })
    it("★別の点検の一覧を開いたら、前の点検の分はやめる", async () => {
        results["/a"] = () => new Promise(() => {})
        prepareForms(forms("/a", "/b"))
        await settle()
        prepareForms(forms("/x"))
        await settle()
        expect(asked).toEqual(["look-forms", "keep-form /a", "stop-forms", "look-forms", "keep-form /x"])
        expect(states()).toEqual({ "/x": "ready" })
    })
    it("★書いたものを送っている間は、次の 1 枚を待つ", async () => {
        let sent: () => void = () => {}
        const sending = inTurn("k", () => new Promise<void>((resolve) => { sent = resolve }))
        prepareForms(forms("/a"))
        await settle(5_000)
        expect(kept()).toEqual([])
        sent()
        await sending
        await settle(1_000)
        expect(kept()).toEqual(["/a"])
    })
})

describe("入らなかったとき", () => {
    it("★途中で電波が切れたら、そこで止める。「書けます」と出さない", async () => {
        results["/b"] = () => ({ state: "none", why: "unreachable" })
        prepareForms(forms("/a", "/b", "/c"))
        await settle()
        expect(kept()).toEqual(["/a", "/b"])
        expect(states()).toEqual({ "/a": "ready", "/b": "none", "/c": "none" })
        expect(line()).toBe("圏外で書けるのは、まだ 1 枚です。電波の良い所で、お待ちください。")
    })
    it("★電波が戻ると、触らなくても続きをする。何度やり直しても「準備中」とちらつかない", async () => {
        results["/b"] = () => ({ state: "none", why: "unreachable" })
        prepareForms(forms("/a", "/b"))
        await settle()
        lines = [line()]
        await settle(90_000)
        expect(kept().filter((p) => p === "/b")).toHaveLength(4)
        expect(lines).toHaveLength(1)
        delete results["/b"]
        phone.dispatchEvent(new Event("online"))
        await settle()
        expect(line()).toBe("点検票は全部、圏外でも書けます")
        // 全部入ったら、もう頼まない
        asked = []
        await settle(120_000)
        expect(asked).toEqual([])
    })
    it("圏外で一覧を開いたら、通信を頼まない。書ける数を言い、開けない行だけに札を出す", async () => {
        signal.onLine = false
        onDevice = { "/a": "ready" }
        prepareForms(forms("/a", "/b"))
        await settle()
        expect(kept()).toEqual([])
        expect(line()).toBe("圏外で書けるのは、1 枚だけです。ほかは、電波の届く所で開けます。")
        expect([cannotOpenOffline(getReadiness(), "/a"), cannotOpenOffline(getReadiness(), "/b")]).toEqual([false, true])
    })
    it("★サーバーに断られた 1 枚のために、残りを止めない。30 秒ごとに頼み続けない", async () => {
        results["/a"] = () => ({ state: "none", why: "refused" })
        prepareForms(forms("/a", "/b"))
        await settle()
        expect(states()).toEqual({ "/a": "none", "/b": "ready" })
        expect(line()).toBe("圏外で書けるのは、1 枚だけです。ほかは、電波の届く所で開けます。")
        asked = []
        await settle(120_000)
        expect(asked).toEqual([])
    })
    it("断られたものは、画面に戻ったときに、もう一度だけ頼む", async () => {
        results["/a"] = () => ({ state: "none", why: "refused" })
        prepareForms(forms("/a", "/b"))
        await settle()
        delete results["/a"]
        comeBack()
        await settle()
        expect(kept()).toEqual(["/a", "/b", "/a"])
        expect(line()).toBe("点検票は全部、圏外でも書けます")
    })
    it("途中で止まっているときに画面へ戻っても、二重に頼まない", async () => {
        results["/a"] = () => ({ state: "none", why: "unreachable" })
        prepareForms(forms("/a"))
        await settle()
        comeBack()
        await settle()
        expect(kept()).toEqual(["/a", "/a"])
    })
    it("取っている途中に画面へ戻っても、その 1 枚を続けて頼み直さない", async () => {
        let finish: (a: Answer) => void = () => {}
        results["/a"] = () => new Promise((resolve) => { finish = resolve })
        prepareForms(forms("/a"))
        await settle()
        comeBack()
        finish({ state: "none", why: "unreachable" })
        await settle()
        expect(kept()).toEqual(["/a"])
    })
    it("★ログインの画面へ飛ばされたら、全部やめる", async () => {
        results["/a"] = () => ({ state: "none", why: "signed-out" })
        prepareForms(forms("/a", "/b"))
        await settle(120_000)
        expect(kept()).toEqual(["/a"])
        expect(line()).toBeNull()
    })
    it("やめたら、やり直しの時計も、画面に戻ったかの見張りも止める", async () => {
        const [on, off] = [vi.spyOn(screen, "addEventListener"), vi.spyOn(screen, "removeEventListener")]
        results["/a"] = () => ({ state: "none", why: "unreachable" })
        prepareForms(forms("/a"))
        await settle()
        expect(vi.getTimerCount()).toBe(2)
        stopPreparing()
        expect(vi.getTimerCount()).toBe(0)
        expect(on.mock.calls.length).toBeGreaterThan(0)
        for (const [type, listener] of on.mock.calls) expect(off).toHaveBeenCalledWith(type, listener)
    })
    it("★ログアウトでやめる。取っている途中の通信も切る", async () => {
        let finish: (a: Answer) => void = () => {}
        results["/a"] = () => new Promise((resolve) => { finish = resolve })
        prepareForms(forms("/a", "/b"))
        await settle()
        stopPreparing()
        finish({ state: "ready" })
        await settle(120_000)
        expect(asked).toEqual(["look-forms", "keep-form /a", "stop-forms"])
        expect(line()).toBeNull()
    })
})

describe("一覧を開いたまま、一晩おいたとき", () => {
    beforeEach(async () => {
        prepareForms(forms("/a", "/b"))
        await settle()
        asked = []
        lines = [line()]
    })
    it("まだ新しければ、見直すだけ。文も変わらない", async () => {
        comeBack()
        await settle()
        expect(asked).toEqual(["look-forms"])
        expect(lines).toHaveLength(1)
    })
    it("★写しが消えていたら、触らなくても入れ直す", async () => {
        onDevice = {}
        comeBack()
        await settle()
        expect(kept()).toEqual(["/a", "/b"])
        expect(lines.slice(1)).toEqual(["圏外でも書けるように準備中（1／2）", "圏外でも書けるように準備中（2／2）", "点検票は全部、圏外でも書けます"])
    })
    it("★圏外なら、「全部、書けます」のままにしない", async () => {
        onDevice = {}
        signal.onLine = false
        comeBack()
        await settle()
        expect(line()).toBe("圏外では、点検票を開けません。電波の届く所で開けます。")
    })
    it("画面を離れないままでも、1 時間ごとに見直す", async () => {
        onDevice = {}
        await settle(HOUR - 1)
        expect(asked).toEqual([])
        await settle(1)
        expect(kept()).toEqual(["/a", "/b"])
    })
    it("画面を離れたときと、やめたあとは、見直さない", async () => {
        screen.visibilityState = "hidden"
        screen.dispatchEvent(new Event("visibilitychange"))
        await settle()
        expect(asked).toEqual([])
        stopPreparing()
        comeBack()
        await settle()
        expect(asked).toEqual(["stop-forms"])
    })
})

describe("写しを使えない・部品が前の版のとき", () => {
    it("何も出さず、点検票も頼まない", async () => {
        old = true
        prepareForms(forms("/a"))
        await settle(10_000)
        expect(kept()).toEqual([])
        expect(lines.filter(Boolean)).toEqual([])
    })
    it("★部品が新しくなったら、やり直す", async () => {
        old = true
        prepareForms(forms("/a"))
        await settle(1_000)
        old = false
        workers.dispatchEvent(new Event("controllerchange"))
        await settle(5_000)
        expect(line()).toBe("点検票は全部、圏外でも書けます")
    })
    it("部品の無い端末・点検票が 0 枚", async () => {
        prepareForms([])
        delete signal.serviceWorker
        prepareForms(forms("/a"))
        await settle(5_000)
        expect(asked).toEqual([])
        expect(line()).toBeNull()
    })
})

describe("一覧に出す文", () => {
    const r = (list: KeptState[], over: Partial<Readiness> = {}): Readiness => ({ states: new Map(list.map((s, i) => [String(i), s])), busy: false, reached: false, ...over })
    const text = (x: Readiness, online = true) => { const l = readyLine(x, online); return l && `${l.tone}: ${l.text}${l.more ?? ""}` }
    it("全部新しいときだけ「圏外でも書けます」", () => {
        expect(text(r(["ready", "ready"]))).toBe("ready: 点検票は全部、圏外でも書けます")
        for (const s of ["old", "none"] as const) for (const online of [true, false]) expect(text(r(["ready", s]), online)).not.toContain("全部")
    })
    it("★圏外では、少し前の中身のものも「書ける数」に入れる。1 枚も無ければ、どうすれば開けるかを言う", () => {
        expect(text(r(["ready", "old", "none"]), false)).toBe("notice: 圏外で書けるのは、2 枚だけです。ほかは、電波の届く所で開けます。")
        expect(text(r(["none", "none"]), false)).toBe("notice: 圏外では、点検票を開けません。電波の届く所で開けます。")
    })
    it("★開けるが少し前の中身のものは、新しいと言わない", () => {
        expect(text(r(["ready", "old"]), false)).toBe("ready: 点検票は、圏外でも書けます。少し前の中身のものがあります。")
        expect(text(r(["ready", "old"]))).toContain("少し前の中身")
    })
    it("準備中は、行の札を出さない", () => {
        expect(cannotOpenOffline(r(["none"], { busy: true }), "0")).toBe(false)
        expect(cannotOpenOffline(r(["none"]), "0")).toBe(true)
        expect(cannotOpenOffline(r(["old"]), "0")).toBe(false)
    })
    it("★開けない点検票があるときだけ、書ける行にも札を出す", () => {
        const of = (list: KeptState[], over?: Partial<Readiness>) => list.map((_, i) => canWriteOffline(r(list, over), String(i)))
        expect(of(["ready", "old", "none"])).toEqual([true, true, false])
        expect(of(["ready", "old"])).toEqual([false, false])
        expect(of(["ready", "none"], { busy: true })).toEqual([false, false])
        expect(canWriteOffline(r(["none"]), "知らない")).toBe(false)
    })
    it("★別の点検の一覧へ移った直後に、前の点検の状態を出さない", () => {
        const before = r(["ready", "ready"])
        expect(readinessOf(before, ["0", "1"])).toBe(before)
        expect(readyLine(readinessOf(before, ["/x"]), true)).toBeNull()
        expect(readyLine(readinessOf(before, ["0", "1", "足した設備"]), true)).toBeNull()
    })
    it("分からないうちは、何も出さない", () => {
        expect(readyLine({ states: null, busy: false, reached: false }, true)).toBeNull()
        expect(readyLine(r([]), true)).toBeNull()
    })
})
