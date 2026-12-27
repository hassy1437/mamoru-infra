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
type Query = { ignoreVary?: boolean }
/** ★本物と同じく、返事の Vary に挙げた見出しが違う写しは、別の写しとして並ぶ */
class FakeCache {
    entries: Kept[] = []
    private isAnswer = (r: Request | string, query: Query = {}) => {
        const asked = typeof r === "string" ? new Request(new URL(r, ORIGIN)) : r
        return (e: Kept) => e.url === asked.url && (query.ignoreVary === true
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
    async keys() { return this.entries.map((e) => new Request(e.url, { headers: e.headers })) }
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
    class FakeDate extends Date { static now() { return now } }
    const caches = {
        keys: async () => [...stores.keys()],
        open: async (name: string) => stores.get(name) ?? stores.set(name, new FakeCache()).get(name)!,
        delete: async (name: string) => stores.delete(name),
    }
    const fetch = async (input: Request | string) => {
        if (!online) throw new TypeError("offline")
        const p = new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname
        if (typeof input === "string") fetched.push(p)
        if (typeof input !== "string" && input.headers.has("rsc")) return page(p, `${user} の材料 ${p}`, user)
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
    vm.runInNewContext(SOURCE, { self, caches, fetch, Date: FakeDate, URL, Request, Response, Headers, Promise, Set, Math, Number, String, console })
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
        pages[FORM] = () => page(FORM, '丸ごと<script src="/_next/static/chunks/form.js"></script>', "user-a")
        await move(LIST)
        await move(FORM)
        online = false
        expect(await visit(LIST)).toBe(`user-a の ${LIST}`)
        expect(await visit(FORM)).toContain("丸ごと")
        expect(await visit("/_next/static/chunks/form.js", "no-cors")).toBe("部品")
    })
    it("★先読みでは取らない（一覧を開いただけで、全部の点検票を取りに行かない）", async () => {
        await move(FORM, { "next-router-prefetch": "1" })
        await move(FORM, { "next-router-segment-prefetch": "/_tree" })
        expect(fetched).not.toContain(FORM)
    })
    it("点検者の編集・結果出力・ほかの画面は取らない", async () => {
        for (const p of [`${LIST}/edit`, `${LIST}/output`, "/inspection/s1", "/properties/p1"]) await move(p)
        expect(fetched.filter((p) => p !== "/offline" && p !== "/tool")).toEqual([])
    })
    it("★写しは 1 つだけ。あとから取ったほうが出る（取り方で見出しが違っても）", async () => {
        const version = (text: string) => { pages[FORM] = () => page(FORM, text, "user-a") }
        version("古い")
        await visit(FORM, "navigate", { "x-how": "reload" })
        version("新しい")
        await move(FORM)
        online = false
        expect(await visit(FORM, "navigate", { "x-how": "reload" })).toBe("新しい")
        expect(await visit(FORM)).toBe("新しい")
    })
    it("移る材料は、取り方が同じときだけ出す（違う画面からの材料は、続きを描けない）", async () => {
        await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1", "next-router-state-tree": "a" })
        online = false
        expect(await visit(`${FORM}?_rsc=1`, "cors", { rsc: "1", "next-router-state-tree": "a" })).toBe(`user-a の材料 ${FORM}`)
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
