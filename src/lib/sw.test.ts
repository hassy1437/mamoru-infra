import { readFileSync } from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { beforeEach, describe, expect, it } from "vitest"
import { PAGE_OWNER_HEADER } from "@/lib/page-owner"

/** public/sw.js（画面の写しを端末に残す部品）を、偽の保存先と偽の通信で動かす */
const SOURCE = readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8")
const ORIGIN = "https://app.example.test"
const HOUR = 60 * 60 * 1000

type Kept = { url: string; headers: Headers; response: Response }
type Query = { ignoreVary?: boolean; ignoreSearch?: boolean }
/** ★本物と同じく、返事の Vary に挙げた見出しが違う写しは、別の写しとして並ぶ */
class FakeCache {
    entries: Kept[] = []
    private isAnswer = (r: Request | string, query: Query = {}) => {
        const asked = typeof r === "string" ? new Request(new URL(r, ORIGIN)) : r
        const place = (url: string) => (query.ignoreSearch ? url.split("?")[0] : url)
        return (e: Kept) => place(e.url) === place(asked.url) && (query.ignoreVary === true
            || (e.response.headers.get("vary") ?? "").split(",").map((h) => h.trim()).filter(Boolean)
                .every((h) => e.headers.get(h) === asked.headers.get(h)))
    }
    async match(r: Request | string, query?: Query) { return this.entries.find(this.isAnswer(r, query))?.response.clone() }
    async put(r: Request | string, response: Response) {
        await this.delete(r)
        const asked = typeof r === "string" ? new Request(new URL(r, ORIGIN)) : r
        this.entries.push({ url: asked.url, headers: new Headers(asked.headers), response })
    }
    async delete(r: Request | string, query?: Query) {
        const before = this.entries.length
        const answers = this.isAnswer(r, query)
        this.entries = this.entries.filter((e) => !answers(e))
        return before !== this.entries.length
    }
    async keys(r?: Request | string, query?: Query) {
        return (r === undefined ? this.entries : this.entries.filter(this.isAnswer(r, query))).map((e) => new Request(e.url, { headers: e.headers }))
    }
}

let stores: Map<string, FakeCache>
let handlers: Record<string, (event: unknown) => void>
let now: number
let online: boolean
let user: string | null
/** 画面ごとの返事を差し替える（無ければ、いまの利用者の画面） */
let pages: Record<string, () => Promise<Response> | Response>
/** 部品（sw.js）が自分から取りに行ったもの */
let fetched: string[]
/** 部品が通信を待つ上限（本物は 20 秒） */
let giveUpMs: number
/** 移る材料に入っている印 */
let materialMark: string

/** 点検票の画面の印（まだ保存したことがない） */
const MARK = '"savedUpdatedAt":null'
const page = (url: string, body: string, owner: string | null, final = url) => {
    const r = new Response(body, { headers: { vary: "rsc, next-router-state-tree, x-how", ...(owner ? { [PAGE_OWNER_HEADER]: owner } : {}) } })
    Object.defineProperties(r, {
        url: { value: new URL(final, ORIGIN).href },
        redirected: { value: final !== url },
        type: { value: "basic" },
        clone: { value: () => page(url, body, owner, final) },
    })
    return r
}

function start() {
    stores = new Map()
    handlers = {}
    now = Date.UTC(2026, 11, 25)
    online = true
    user = "user-a"
    pages = {}
    fetched = []
    giveUpMs = 20_000
    materialMark = MARK
    class FakeDate extends Date { static now() { return now } }
    const caches = {
        keys: async () => [...stores.keys()],
        open: async (name: string) => stores.get(name) ?? stores.set(name, new FakeCache()).get(name)!,
        delete: async (name: string) => stores.delete(name),
    }
    const fetch = (input: Request | string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
        const signal = init.signal
        if (signal?.aborted) return reject(signal.reason)
        signal?.addEventListener("abort", () => reject(signal.reason))
        answerTo(input).then(resolve, reject)
    })
    const answerTo = async (input: Request | string) => {
        if (!online) throw new TypeError("offline")
        const p = new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname
        if (typeof input === "string") fetched.push(p)
        if (typeof input !== "string" && input.headers.has("rsc")) {
            now += 1 // 届くまでに時間がたつ（丸ごとの画面は、材料が届いてから取り始める）
            return page(p, `${user} の材料 ${p}${materialMark}`, user)
        }
        if (pages[p]) return pages[p]()
        if (p.startsWith("/_next/static/")) return page(p, "部品", null)
        if (p === "/offline") return page(p, "オフラインです", null)
        return user ? page(p, `${user} の ${p}`, user) : page(p, "ログイン", null, "/login")
    }
    const self = {
        location: { origin: ORIGIN },
        addEventListener: (type: string, fn: (event: unknown) => void) => { handlers[type] = fn },
        skipWaiting: () => {},
        clients: { claim: () => {} },
    }
    vm.runInNewContext(SOURCE, { self, caches, fetch, Date: FakeDate, URL, Request, Response, Headers, Promise, Set, Map, Math, Number, String, console, AbortController, clearTimeout,
        setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms === 20_000 ? giveUpMs : ms),
    })
}

/** イベントを起こし、後の仕事が全部終わるまで待つ */
async function fire(type: string, event: Record<string, unknown> = {}) {
    const jobs: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => jobs.push(p), respondWith: (p: Promise<Response>) => { answer = p } })
    const response = await answer
    for (let i = 0; i < jobs.length; i++) await jobs[i]
    return response
}
const visit = async (url: string, mode = "navigate", headers: Record<string, string> = {}) => {
    const request = new Request(new URL(url, ORIGIN), { headers })
    Object.defineProperty(request, "mode", { value: mode })
    const r = await fire("fetch", { request })
    return r ? r.text() : null
}
/** 画面の中のリンクで移る（続きを描く材料だけが届く） */
const move = (path: string, headers: Record<string, string> = {}) => visit(`${path}?_rsc=1`, "cors", { rsc: "1", ...headers })
const keptPages = () => [...stores].filter(([n]) => n.startsWith("mamoru-pages")).flatMap(([, c]) => c.entries.map((e) => new URL(e.url).pathname))

beforeEach(async () => {
    start()
    await fire("install")
    await fire("activate")
})

describe("圏外で開ける", () => {
    it("開いた画面と、先に取っておいたホームが出る。開いていない画面は「オフラインです」", async () => {
        await visit("/properties/p1")
        online = false
        expect(await visit("/properties/p1")).toBe("user-a の /properties/p1")
        expect(await visit("/tool")).toBe("user-a の /tool")
        expect(await visit("/reports/r1")).toBe("オフラインです")
    })
    it("ホームが使う部品も先に取っておく", async () => {
        pages["/tool"] = () => page("/tool", '<script src="/_next/static/chunks/home.js"></script>', "user-a")
        await visit("/properties")
        online = false
        expect(await visit("/_next/static/chunks/home.js", "no-cors")).toBe("部品")
    })
    it("★招待・ログイン・公開ページ・持ち主の分からない画面は残さない", async () => {
        for (const p of ["/invite/abc", "/privacy", "/"]) await visit(p)
        pages["/reports/x"] = () => page("/reports/x", "だれの画面か不明", null)
        await visit("/reports/x")
        expect(keptPages()).toEqual([])
    })
    it("画面でない口（/api）には手を出さない", async () => {
        expect(await visit("/api/generate-pdf", "cors")).toBeNull()
    })
})

describe("点検票は、リンクで開いただけでも、圏外で読み直せる", () => {
    const LIST = "/inspection/s1/itiran/i1"
    const FORM = `${LIST}/shokaki`

    it("一覧と点検票。画面が使う部品も残す", async () => {
        pages[FORM] = () => page(FORM, `丸ごと<script src="/_next/static/chunks/form.js"></script>${MARK}`, "user-a")
        await move(LIST)
        await move(FORM)
        online = false
        expect(await visit(LIST)).toBe(`user-a の ${LIST}`)
        expect(await visit(FORM)).toContain("丸ごと")
        expect(await visit("/_next/static/chunks/form.js", "no-cors")).toBe("部品")
    })
    it("★先読みでは取らない（まだ開いていない点検票は、一覧からの頼みで 1 枚ずつ取る）", async () => {
        await move(FORM, { "next-router-prefetch": "1" })
        await move(FORM, { "next-router-segment-prefetch": "/_tree" })
        expect(fetched).not.toContain(FORM)
    })
    it("点検者の編集・結果出力・ほかの画面は取らない", async () => {
        for (const p of [`${LIST}/edit`, `${LIST}/output`, "/inspection/s1", "/properties/p1"]) await move(p)
        expect(fetched.filter((p) => p !== "/offline" && p !== "/tool")).toEqual([])
    })
    it("★写しは 1 つだけ。あとから取ったほうが出る（取り方で見出しが違っても）", async () => {
        const version = (text: string) => { pages[FORM] = () => page(FORM, text + MARK, "user-a") }
        version("古い")
        await visit(FORM, "navigate", { "x-how": "reload" })
        version("新しい")
        await move(FORM)
        online = false
        expect(await visit(FORM, "navigate", { "x-how": "reload" })).toContain("新しい")
        expect(await visit(FORM)).toContain("新しい")
    })
    it("移る材料は、取り方が同じときだけ出す（違う画面からの材料は、続きを描けない）", async () => {
        await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1", "next-router-state-tree": "a" })
        online = false
        expect(await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1", "next-router-state-tree": "a" })).toContain(`user-a の材料 ${FORM}`)
        expect(await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1", "next-router-state-tree": "b" })).toBe("Offline")
    })
    it("★丸ごとを取っている間にログアウトしたら、書き込まれない", async () => {
        let arrive: (r: Response) => void = () => {}
        pages[FORM] = () => new Promise<Response>((resolve) => { arrive = resolve })
        const moving = move(FORM)
        await new Promise((r) => setTimeout(r, 5))
        await fire("message", { data: { type: "forget-pages" }, ports: [] })
        arrive(page(FORM, "user-a の画面", "user-a"))
        await moving
        expect(keptPages()).not.toContain(FORM)
    })
})

describe("まだ開いていない点検票を、一覧からの頼みで取っておく", () => {
    const LIST = "/inspection/s1/itiran/i1"
    const FORM = `${LIST}/shokaki`
    const V1 = "2026-12-24T01:00:00+00:00|a"
    const V2 = "2026-12-24T02:00:00+00:00|a"
    const JS = "/_next/static/chunks/form.js"
    /** 点検票の画面。saved が null なら、まだ保存したことがない */
    const serve = (text: string, saved: string | null = V1.split("|")[0], owner = "user-a") => {
        pages[FORM] = () => page(FORM, `${text}<script src="${JS}"></script>\\"savedUpdatedAt\\":${saved ? `\\"${saved}\\"` : "null"}`, owner)
    }
    type Answer = { state: string; why?: string }
    const send = async (data: object) => {
        const said: unknown[] = []
        await fire("message", { data, ports: [{ postMessage: (m: unknown) => said.push(m) }] })
        expect(said[0]).toBe("here")
        return said[1]
    }
    const keep = (version = V1, path = FORM) => send({ type: "keep-form", form: { path, version } }) as Promise<Answer>
    const look = async (version = V1, path = FORM) => (await send({ type: "look-forms", forms: [{ path, version }] }) as string[])[0]
    const times = (p: string) => fetched.filter((f) => f === p).length
    /** 画面の返事を、好きなときに届ける */
    const hold = () => {
        let arrive: (r: Response) => void = () => {}
        pages[FORM] = () => new Promise<Response>((resolve) => { arrive = resolve })
        return (text: string, saved = V1.split("|")[0]) => { serve(text, saved); arrive((pages[FORM] as () => Response)()) }
    }
    const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

    beforeEach(() => serve("点検票"))

    it("★一度も開いていない点検票が、圏外で開く。画面が使う部品も出る", async () => {
        expect(await look()).toBe("none")
        expect(await keep()).toEqual({ state: "ready", why: undefined })
        expect(await look()).toBe("ready")
        online = false
        expect(await visit(FORM)).toContain("点検票")
        expect(await visit(JS, "no-cors")).toBe("部品")
        expect(await look()).toBe("ready")
    })
    it("見るだけのときは、通信しない。版が同じなら、頼まれても取りに行かない", async () => {
        await look()
        expect(times(FORM)).toBe(0)
        await keep()
        await keep()
        expect(times(FORM)).toBe(1)
    })
    it("★版が違えば「前の中身」。取り直すと新しくなる", async () => {
        await keep(V1)
        expect(await look(V2)).toBe("old")
        serve("新しい", V2.split("|")[0])
        expect((await keep(V2)).state).toBe("ready")
        online = false
        expect(await visit(FORM)).toContain("新しい")
    })
    it("取り直せなければ「前の中身」のまま、わけを返す。開くことはできる", async () => {
        await keep(V1)
        online = false
        expect(await keep(V2)).toEqual({ state: "old", why: "unreachable" })
        expect(await visit(FORM)).toContain("点検票")
    })
    it("★12 時間を過ぎたら、版が同じでも取り直す", async () => {
        await keep()
        now += 12 * HOUR - 1
        expect(await look()).toBe("ready")
        now += 1
        expect(await look()).toBe("old")
        expect((await keep()).state).toBe("ready")
        expect(times(FORM)).toBe(2)
    })
    it("★24 時間を過ぎた写しは「開けない」", async () => {
        await keep()
        now += 24 * HOUR
        expect(await look()).toBe("none")
    })
    it("★部品が 1 つでも足りなければ「開けない」。次は、足りない分だけ取る", async () => {
        const OTHER = "/_next/static/chunks/other.js"
        pages[FORM] = () => page(FORM, `<script src="${JS}"></script><script src="${OTHER}"></script>"savedUpdatedAt":"T"`, "user-a")
        pages[OTHER] = () => { throw new TypeError("途中で切れた") }
        expect(await keep()).toEqual({ state: "none", why: "unreachable" })
        delete pages[OTHER]
        expect((await keep()).state).toBe("ready")
        expect(times(JS)).toBe(1)
        // 部品だけ消えたときも
        await stores.get("mamoru-static-v2")!.delete(JS)
        expect(await look()).toBe("none")
    })
    it("★返事が来ないまま待ち続けない", async () => {
        giveUpMs = 10
        hold()
        expect(await keep()).toEqual({ state: "none", why: "unreachable" })
    })
    it("サーバーに断られた・ログインの画面へ飛ばされた、を分けて返す。写しは残さない", async () => {
        pages[FORM] = () => new Response("x", { status: 500 })
        expect(await keep()).toEqual({ state: "none", why: "refused" })
        pages[FORM] = () => page(FORM, "ログイン", null, "/login")
        expect(await keep()).toEqual({ state: "none", why: "signed-out" })
        expect(keptPages()).not.toContain(FORM)
    })
    it("★保存したはずの中身が入っていない画面（サーバーの一時的な失敗）は、写しにしない", async () => {
        await keep(V1)
        serve("空", null)
        expect(await keep(V2)).toEqual({ state: "old", why: "refused" })
        online = false
        expect(await visit(FORM)).toContain("点検票")
        // まだ保存したことがない点検票なら、入っていないのが正しい
        online = true
        expect((await keep("-|a")).state).toBe("ready")
    })
    it("★画面の材料が字の途中で切れて届いても、印と部品の名前を読める", async () => {
        const piece = (text: string) => `<script>self.__next_f.push([1,"${text}"])</script>`
        const cut = JS.length - 6
        pages[FORM] = () => page(FORM, "点検票" + piece(String.raw`1:I[\"${JS.slice(0, cut)}`) + `<div hidden></div>` + piece(String.raw`${JS.slice(cut)}\"]\n2:{\"savedUpd`) + piece(String.raw`atedAt\":\"T\"}`), "user-a")
        expect(await keep()).toEqual({ state: "ready", why: undefined })
        expect(await look()).toBe("ready")
        expect(fetched.filter((p) => p.startsWith("/_next/"))).toEqual([JS])
    })
    it("★「見つかりません」の画面（正常の 200 で来る）は、写しにしない", async () => {
        pages[FORM] = () => page(FORM, "見つかりません", "user-a")
        materialMark = ""
        expect(await keep()).toEqual({ state: "none", why: "refused" })
        expect(await keep("-|a")).toEqual({ state: "none", why: "refused" })
        await visit(FORM)
        await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1" })
        expect(keptPages()).not.toContain(FORM)
    })
    it("★開いたときに「見つかりません」が来ても、前に入れた写しが残る。その材料も残さない", async () => {
        await keep()
        pages[FORM] = () => page(FORM, "見つかりません", "user-a")
        materialMark = ""
        now += 1000
        await visit(FORM)
        await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1" })
        expect(await look()).toBe("ready")
        online = false
        expect(await visit(FORM)).toContain("点検票")
        expect(await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1" })).toBe("Offline")
    })
    it("★前から端末にある「見つかりません」の写しも、「開けない」", async () => {
        await visit("/reports")
        const mine = [...stores].find(([name]) => name.startsWith("mamoru-pages"))![1]
        await mine.put(new Request(new URL(FORM, ORIGIN)), new Response("見つかりません", { headers: { "x-kept-at": String(now), "x-started-at": String(now), "x-form-version": V1 } }))
        expect(await look()).toBe("none")
    })
    it("★開いた画面に中身が入っていなかったときも、版を引き継がない", async () => {
        await keep()
        serve("空", null)
        now += 1000
        await visit(FORM)
        expect(await look()).toBe("old")
    })
    it("点検票を開いて写しが入れ替わっても、版を引き継ぐ（あとから取った中身は、その版と同じか新しい）", async () => {
        await keep()
        now += 1000
        await visit(FORM)
        expect(await look()).toBe("ready")
    })
    it("★先に取り始めた古い画面が、あとから届いても、新しい写しを上書きしない", async () => {
        const arrive = hold()
        const opening = visit(FORM)
        await tick()
        now += 1000
        serve("新しい", V2.split("|")[0])
        expect((await keep(V2)).state).toBe("ready")
        arrive("古い")
        await opening
        expect(await look(V2)).toBe("ready")
        online = false
        expect(await visit(FORM)).toContain("新しい")
    })
    it("端末の時計が戻されて、いまの写しが未来のものになっていたら、入れ替える", async () => {
        await keep(V1)
        now -= HOUR
        expect(await look(V1)).toBe("old")
        serve("新しい", V2.split("|")[0])
        expect((await keep(V2)).state).toBe("ready")
    })
    it("★取り直したら、前に取った「続きを描く材料」は出さない。開いたときの自分の材料は残す", async () => {
        const material = () => visit(`${FORM}?_rsc=1`, "cors", { rsc: "1" })
        await material()
        online = false
        expect(await material()).toContain("材料")
        online = true
        now += 1000
        expect((await keep(V2)).state).toBe("ready")
        online = false
        expect(await material()).toBe("Offline")
        expect(await visit(LIST)).toBe("オフラインです")
    })
    it("★取っている途中のものは、終わってから見る（途中のものは版が分からない）", async () => {
        const arrive = hold()
        const opening = move(FORM)
        await tick()
        const asked = keep(V2)
        await tick()
        expect(times(FORM)).toBe(1)
        arrive("古い")
        serve("新しい", V2.split("|")[0])
        now += 1000
        await opening
        expect((await asked).state).toBe("ready")
        expect(times(FORM)).toBe(2)
        online = false
        expect(await visit(FORM)).toContain("新しい")
    })
    it("点検票でない画面は、頼まれても取りに行かない", async () => {
        for (const p of [LIST, `${LIST}/edit`, `${LIST}/output`, "/reports/r1", "/invite/abc", "https://example.com/inspection/s/itiran/i/x"]) {
            expect(await keep(V1, p)).toEqual({ state: "none", why: "refused" })
        }
        expect(fetched.filter((p) => p !== "/offline")).toEqual([])
    })
    it.each([["やめる知らせ", "stop-forms"], ["ログアウト", "forget-pages"]])("★%s が来たら、通信を切る。あとから書き込まれない", async (_, type) => {
        const arrive = hold()
        const asked = keep()
        await tick()
        await fire("message", { data: { type }, ports: [] })
        expect(await asked).toEqual({ state: "none", why: "stopped" })
        arrive("user-a の画面")
        await tick()
        expect(keptPages()).not.toContain(FORM)
    })
    it("★ほかの取得が終わるのを待っている間にやめたら、取りに行かない", async () => {
        const arrive = hold()
        const opening = move(FORM)
        await tick()
        const asked = keep(V2)
        await tick()
        await fire("message", { data: { type: "stop-forms" }, ports: [] })
        arrive("開いた")
        await opening
        expect(await asked).toEqual({ state: "none", why: "stopped" })
        expect(times(FORM)).toBe(1)
    })
    it("やめる知らせは、開いた画面の写しを取る通信までは切らない", async () => {
        const arrive = hold()
        const opening = move(FORM)
        await tick()
        await fire("message", { data: { type: "stop-forms" }, ports: [] })
        arrive("開いた")
        await opening
        expect(await look()).toBe("old")
    })
    it("★別の人の画面が来たら、前の人の分は「開けない」", async () => {
        await keep()
        user = "user-b"
        await visit("/reports")
        expect(await look()).toBe("none")
    })
    it("端末がいっぱいで残せないときは、待っても入らないので「断られた」", async () => {
        const full = Object.assign(new Error("full"), { name: "QuotaExceededError" })
        await visit("/reports")
        for (const [name, c] of stores) if (name.startsWith("mamoru-pages")) c.put = async () => { throw full }
        expect(await keep()).toEqual({ state: "none", why: "refused" })
    })
    it("★端末がいっぱいで新しい写しを残せなくても、前の写しは残る", async () => {
        await keep(V1)
        const c = [...stores].find(([name]) => name.startsWith("mamoru-pages"))![1]
        const put = c.put.bind(c)
        c.put = async (r, response) => {
            if (response.headers.get("x-form-version") === V2) throw Object.assign(new Error("full"), { name: "QuotaExceededError" })
            return put(r, response)
        }
        expect(await keep(V2)).toEqual({ state: "old", why: "refused" })
        online = false
        expect(await visit(FORM)).toContain("点検票")
    })
})

describe("写しを消す", () => {
    beforeEach(async () => { await visit("/properties/p1") })

    it("ログアウトの知らせで全部消える。返事もする", async () => {
        const said: string[] = []
        await fire("message", { data: { type: "forget-pages" }, ports: [{ postMessage: (m: string) => said.push(m) }] })
        expect(said).toEqual(["done"])
        expect(keptPages()).toEqual([])
        online = false
        expect(await visit("/properties/p1")).toBe("オフラインです")
    })
    it("ログインの画面が出たら消える（画面の中で移ったときも）", async () => {
        user = null
        await visit("/reports", "cors")
        expect(keptPages()).toEqual([])
    })
    it("★別の人の画面が来たら、前の人の分は消える", async () => {
        user = "user-b"
        await visit("/properties/p2")
        online = false
        expect(await visit("/properties/p1")).toBe("オフラインです")
        expect(await visit("/properties/p2")).toBe("user-b の /properties/p2")
    })
    it("★24 時間たったら出さず、中身も消す", async () => {
        online = false
        now += 24 * HOUR - 1
        expect(await visit("/properties/p1")).toBe("user-a の /properties/p1")
        now += 1
        expect(await visit("/properties/p1")).toBe("オフラインです")
        expect(keptPages()).toEqual([])
    })
    it("端末の時計が 1 日以上戻されても、出さない", async () => {
        online = false
        now -= 24 * HOUR
        expect(await visit("/properties/p1")).toBe("オフラインです")
    })
    it("電波のある所でほかの画面を開いたときも、期限の過ぎた分を消す", async () => {
        now += 25 * HOUR
        await visit("/reports")
        expect(keptPages().sort()).toEqual(["/reports", "/tool"])
    })
    it("前の版の写し（だれのものか分からない）は、入れ替わったときに消える", async () => {
        stores.set("mamoru-infra-v1", new FakeCache())
        await fire("activate")
        expect(stores.has("mamoru-infra-v1")).toBe(false)
        expect(keptPages()).toContain("/properties/p1")
    })
})

it("★読み込み中にログアウトしたら、その画面はあとから書き込まれない", async () => {
    let arrive: (r: Response) => void = () => {}
    pages["/properties/p1"] = () => new Promise<Response>((resolve) => { arrive = resolve })
    const loading = visit("/properties/p1")
    await new Promise((r) => setTimeout(r, 0))
    await fire("message", { data: { type: "forget-pages" }, ports: [] })
    arrive(page("/properties/p1", "user-a の画面", "user-a"))
    await loading
    expect(keptPages()).toEqual([])
})
