/**
 * この端末のログインを終わらせる。
 * ★サーバーに届かなくても（圏外・サーバーの不調）、端末のログインの印は必ず消す（supabase の signOut は、届かないと消さずに戻る）
 */
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+)?$/
const LOGIN_COOKIE = /^sb-.+-auth-token(\.\d+)?$|^sb-.+-code-verifier$/

type CookieJar = { cookie: string }
type LeavingWindow = {
    addEventListener: (type: "pagehide", listener: () => void, options: { once: true }) => void
    location: { replace: (url: string) => void }
}
type AuthClient = { auth: { signOut: (options: { scope: "local" }) => Promise<{ error: unknown }> } }

const cookieNames = (jar: CookieJar) => jar.cookie.split(";").map((c) => c.split("=")[0].trim()).filter(Boolean)

/** この端末にログインの印があるか */
export function hasSessionCookie(jar: CookieJar = document): boolean {
    return cookieNames(jar).some((name) => SESSION_COOKIE.test(name))
}

export function clearSessionCookies(jar: CookieJar = document): void {
    for (const name of cookieNames(jar)) {
        if (LOGIN_COOKIE.test(name)) jar.cookie = `${name}=; path=/; max-age=0; samesite=lax`
    }
}

/**
 * @returns reached … サーバーにも届いた（届かなくても、端末の印は消えている）
 *          cleared … 端末の印が消えた（false なら、まだログインしたまま）
 */
export async function endSession(
    client: AuthClient,
    { online = navigator.onLine, timeoutMs = 5000, jar = document }: { online?: boolean; timeoutMs?: number; jar?: CookieJar } = {},
): Promise<{ reached: boolean; cleared: boolean }> {
    let reached = false
    if (online) {
        // ★この端末だけ（#4）。既定の global は同じ口座の全セッションを切り、マッチング側まで切れていた
        const signOut = client.auth.signOut({ scope: "local" }).then(({ error }) => !error, () => false)
        // ★期限の切れた印を持っていると、signOut の中の更新のやり直しで 30 秒ほど待つことがある
        const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs))
        reached = await Promise.race([signOut, timeout])
    }
    clearSessionCookies(jar)
    return { reached, cleared: !hasSessionCookie(jar) }
}

/**
 * サーバーに届かないままログアウトしたとき、画面ごと開き直す。
 * ★移り終わるまでは前の画面が動いていて、待つのをやめた通信が遅れて成功すると、印が書き直される。画面が閉じる瞬間にもう一度消す
 */
export function leaveSignedOut(
    url: string,
    { win = window, jar = document }: { win?: LeavingWindow; jar?: CookieJar } = {},
): void {
    // ★1 回だけ（「戻る」でこの画面が戻ったあとに閉じるとき、入り直したログインまで消さない）
    win.addEventListener("pagehide", () => clearSessionCookies(jar), { once: true })
    clearSessionCookies(jar)
    win.location.replace(url)
}
