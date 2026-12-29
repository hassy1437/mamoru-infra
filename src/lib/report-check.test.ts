import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { alreadyUploaded, CHECK_MS, fetchReportVersion, record, RECORD_MS } from "@/lib/report-check"
import { pdfFailedWords } from "@/lib/report-words"

const VERSION = { soukatsu: "s", itiran: "i", property: "p", forms: {}, delivered: [], finalized: [] }
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe("fetchReportVersion（いまの中身を聞く）", () => {
    const answer = (status: number, body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })))

    it("聞けたら、そのまま返す。番号を付けて、控えを使わずに聞く", async () => {
        answer(200, JSON.stringify(VERSION))
        expect(await fetchReportVersion("a", "b")).toEqual(VERSION)
        expect(await fetchReportVersion("a", null)).toEqual(VERSION)
        const calls = vi.mocked(fetch).mock.calls
        expect(calls.map((c) => c[0])).toEqual(["/api/report-version?soukatsuId=a&itiranId=b", "/api/report-version?soukatsuId=a"])
        expect(calls[0][1]?.cache).toBe("no-store")
    })

    it.each([[401, "auth"], [400, "server"], [503, "server"]] as const)("%i → %s", async (status, why) => {
        answer(status, "{}")
        expect(await fetchReportVersion("a", "b")).toBe(why)
    })

    it("★形が違う答え（空・別の画面）を「直されていない」と取り違えない", async () => {
        answer(200, "{}")
        expect(await fetchReportVersion("a", "b")).toBe("server")
        answer(200, "<html>")
        expect(await fetchReportVersion("a", "b")).toBe("network")
    })

    it("つながらない・いつまでも来ない → network", async () => {
        vi.stubGlobal("fetch", async () => { throw new TypeError("Load failed") })
        expect(await fetchReportVersion("a", "b")).toBe("network")
        vi.stubGlobal("fetch", () => new Promise(() => {}))
        const waiting = fetchReportVersion("a", "b")
        await vi.advanceTimersByTimeAsync(CHECK_MS)
        expect(await waiting).toBe("network")
    })
})

describe("record（記録の口を呼んだ結果）", () => {
    const reply = (status: number, code?: string) => record(async () => ({ status, error: status >= 200 && status < 300 ? null : { code, message: "m" } }))

    it("できた・DB が断った・ログイン切れ", async () => {
        expect(await reply(204)).toEqual({ kind: "ok" })
        expect(await reply(400, "P0001")).toEqual({ kind: "refused", message: "m" })
        expect(await reply(401, "PGRST301")).toEqual({ kind: "auth" })
        expect(await reply(401, "42501")).toEqual({ kind: "auth" })
    })

    it("★同じ番号がもうある・サーバーの不具合・間の機械の答え・返事なし → 「分からない」", async () => {
        expect(await reply(409, "23505")).toEqual({ kind: "unknown", why: "server" })
        expect(await reply(500, "57014")).toEqual({ kind: "unknown", why: "server" })
        expect(await reply(408)).toEqual({ kind: "unknown", why: "server" })
        expect(await reply(0, "")).toEqual({ kind: "unknown", why: "network" })
        expect(await record(async () => { throw new TypeError("Load failed") })).toEqual({ kind: "unknown", why: "network" })
        const waiting = record(() => new Promise<never>(() => {}))
        await vi.advanceTimersByTimeAsync(RECORD_MS)
        expect(await waiting).toEqual({ kind: "unknown", why: "network" })
    })
})

describe("pdfFailedWords（作れなかった PDF の文）", () => {
    const failed = (name: string, why: "network" | "server" | "auth" | "fit") => ({ label: name, name, why })

    it("電波・アプリの不具合・ログイン切れで、することが違う", () => {
        const text = (why: "network" | "server" | "auth") => pdfFailedWords([failed("屋内消火栓設備点検票", why)]).text
        expect(text("network")).toBe("屋内消火栓設備点検票の PDF を作れませんでした。電波の届く所で、もう一度押してください。")
        expect(text("server")).toBe("屋内消火栓設備点検票の PDF を作れませんでした。入力の間違いではありません。続くときは、お問い合わせください。")
        expect(text("auth")).toContain("ログインし直してから")
    })

    it("★わけが混ざったら、押し直しても直らないほうを言う", () => {
        expect(pdfFailedWords([failed("a", "network"), failed("b", "server")]).why).toBe("server")
        expect(pdfFailedWords([failed("a", "server"), failed("b", "auth")]).why).toBe("auth")
    })

    it("多いときは 3 つまで。1 枚も作れなければ名前を並べない", () => {
        const many = ["a", "b", "c", "d", "e"].map((n) => failed(n, "network"))
        expect(pdfFailedWords(many).text).toMatch(/^a・b・c ほか 2 枚の PDF/)
        expect(pdfFailedWords(many, true).text).toBe("電波の届く所で、もう一度押してください。")
    })
})

describe("alreadyUploaded（同じ番号のファイルが、もう送り終わっているか）", () => {
    it("番号 409 なら、送り終わっている", () => {
        expect(alreadyUploaded({ message: "The resource already exists", status: 400, statusCode: "409" })).toBe(true)
        expect(alreadyUploaded({ message: "x", status: 409, statusCode: "KeyAlreadyExists" })).toBe(true)
    })
    it("★「無い」の文を、もうあると読まない（ファイルの無い納品を記録してしまう）", () => {
        for (const [message, status, statusCode] of [
            ['relation "x" does not exist', 500, "42P01"], ["Bucket not found", 400, "404"], ["The resource does not exist", 404, "404"], ["Unauthorized", 400, "403"],
        ] as const) expect(alreadyUploaded({ message, status, statusCode })).toBe(false)
        expect(alreadyUploaded({ message: "Failed to fetch" })).toBe(false)
    })
})
