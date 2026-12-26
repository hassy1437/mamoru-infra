/**
 * ログインの印（クッキー）から利用者の ID を読む。★圏外で印の期限が切れていると、supabase の getSession は空を返す。
 * 端末に残した控えが自分のものかを、「オフラインです」の画面で見分けるためだけに使う（権限の判断には使わない）
 */
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.(\d+))?$/

export function sessionOwnerId(cookie: string): string | null {
    const parts = cookie.split(";").flatMap((c) => {
        const at = c.indexOf("=")
        const m = SESSION_COOKIE.exec(c.slice(0, at).trim())
        return m ? [{ n: Number(m[1] ?? 0), value: c.slice(at + 1).trim() }] : []
    }).sort((a, b) => a.n - b.n)
    try {
        const raw = decodeURIComponent(parts.map((p) => p.value).join(""))
        const json = raw.startsWith("base64-")
            ? new TextDecoder().decode(Uint8Array.from(atob(raw.slice(7).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))
            : raw
        const id: unknown = (JSON.parse(json) as { user?: { id?: unknown } } | null)?.user?.id
        return typeof id === "string" ? id : null
    } catch {
        return null
    }
}
