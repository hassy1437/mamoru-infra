import { describe, expect, it, vi } from "vitest"
import { clearSessionCookies, endSession, hasSessionCookie, leaveSignedOut } from "@/lib/end-session"

/** document.cookie と同じ動きの入れ物 */
function jar(initial: Record<string, string>) {
    const store = new Map(Object.entries(initial))
    return {
        get cookie() { return [...store].map(([k, v]) => `${k}=${v}`).join("; ") },
        set cookie(line: string) {
            const [pair, ...attrs] = line.split(";").map((s) => s.trim())
            const [name, value] = pair.split("=")
            if (attrs.includes("max-age=0")) store.delete(name)
            else store.set(name, value)
        },
        names: () => [...store.keys()],
    }
}
const COOKIES = { "sb-ref-auth-token.0": "x", "sb-ref-auth-token.1": "y", "sb-ref-auth-token-code-verifier": "z", theme: "light" }
const client = (signOut: () => Promise<{ error: unknown }>) => ({ auth: { signOut: vi.fn(signOut) } })

describe("この端末のログインを終わらせる", () => {
    it("サーバーに届いたときは、この端末だけを切る", async () => {
        const c = client(async () => ({ error: null }))
        const j = jar(COOKIES)
        expect(await endSession(c, { online: true, jar: j })).toEqual({ reached: true, cleared: true })
        expect(c.auth.signOut).toHaveBeenCalledWith({ scope: "local" })
    })
    it("★圏外では、サーバーに聞かずに端末の印を消す（ほかの Cookie は残す）", async () => {
        const c = client(async () => ({ error: null }))
        const j = jar(COOKIES)
        expect(await endSession(c, { online: false, jar: j })).toEqual({ reached: false, cleared: true })
        expect(c.auth.signOut).not.toHaveBeenCalled()
        expect(j.names()).toEqual(["theme"])
    })
    it.each([
        ["サーバーがエラーを返す", async () => ({ error: new Error("500") })],
        ["通信に失敗する", async () => { throw new Error("network") }],
        ["返事が来ない", () => new Promise<never>(() => {})],
    ])("★%s ときも、端末の印は消える", async (_name, signOut) => {
        const j = jar(COOKIES)
        expect(await endSession(client(signOut), { online: true, timeoutMs: 20, jar: j })).toEqual({ reached: false, cleared: true })
        expect(j.names()).toEqual(["theme"])
    })
    it("★待つのをやめた通信が遅れて成功し、印が書き直されても、画面が閉じるときに消える", async () => {
        const j = jar(COOKIES)
        const late = () => new Promise<{ error: unknown }>((resolve) => setTimeout(() => {
            j.cookie = "sb-ref-auth-token.0=renewed; path=/"
            resolve({ error: new Error("500") })
        }, 40))
        await endSession(client(late), { online: true, timeoutMs: 10, jar: j })
        const page = new EventTarget()
        const replace = vi.fn()
        leaveSignedOut("/login", {
            win: { addEventListener: (type, listener, options) => page.addEventListener(type, listener, options), location: { replace } },
            jar: j,
        })
        expect(replace).toHaveBeenCalledWith("/login")
        await new Promise((resolve) => setTimeout(resolve, 60))
        expect(hasSessionCookie(j)).toBe(true)
        page.dispatchEvent(new Event("pagehide"))
        expect(j.names()).toEqual(["theme"])
        // 入り直したあとに、戻ってきた前の画面が閉じても、新しいログインは消さない
        j.cookie = "sb-ref-auth-token.0=next; path=/"
        page.dispatchEvent(new Event("pagehide"))
        expect(hasSessionCookie(j)).toBe(true)
    })
    it("ログインの印の見分け", () => {
        expect(hasSessionCookie(jar(COOKIES))).toBe(true)
        expect(hasSessionCookie(jar({ theme: "light", "sb-ref-auth-token-code-verifier": "z" }))).toBe(false)
        const j = jar(COOKIES)
        clearSessionCookies(j)
        expect(hasSessionCookie(j)).toBe(false)
    })
})
