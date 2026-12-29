import { cutOff } from "@/lib/cut-off"
import type { ReportVersion } from "@/lib/report-version"

/** うまくいかなかったわけ（すること が違うので分ける） */
export type Why = "network" | "server" | "auth"

/** 押したときの確かめを待つ長さ */
export const CHECK_MS = 20_000
/** 納品・確定の記録の返事を待つ長さ */
export const RECORD_MS = 30_000

const isReportVersion = (v: unknown): v is ReportVersion =>
    !!v && typeof v === "object" && "soukatsu" in v && "forms" in v && Array.isArray((v as ReportVersion).delivered)

/**
 * 同じ番号のファイルが、もう送り終わっているか（返事だけが切れて、ブラウザが送り直した）。
 * ★番号で見分ける。文で見分けると、「〜 does not exist」（無い）も「もうある」と読んで、ファイルの無い納品を記録してしまう
 */
export const alreadyUploaded = (error: { message: string; status?: number; statusCode?: string }) =>
    error.statusCode === "409" || error.status === 409

/** いまの中身を聞く。聞けなかったときは、そのわけ */
export async function fetchReportVersion(soukatsuId: string, itiranId: string | null): Promise<ReportVersion | Why> {
    const query = new URLSearchParams(itiranId ? { soukatsuId, itiranId } : { soukatsuId })
    try {
        return await cutOff(CHECK_MS, async (signal) => {
            const response = await fetch(`/api/report-version?${query}`, { cache: "no-store", signal }) // fetch-ok: PDF ではない（保存の時刻を聞く）
            if (response.status === 401) return "auth"
            if (!response.ok) return "server"
            const body: unknown = await response.json()
            return isReportVersion(body) ? body : "server"
        })
    } catch {
        return "network"
    }
}

/** 記録の口（deliver_report・finalize_soukatsu）を呼んだ結果 */
export type Recorded =
    | { kind: "ok" }
    /** DB が決まりで断った。記録していない */
    | { kind: "refused"; message: string }
    /** ログインが切れていた。記録していない */
    | { kind: "auth" }
    /** ★記録できたか分からない（返事が切れた・来ない・サーバーの不具合・同じ番号がもうある） */
    | { kind: "unknown"; why: "network" | "server" }

type RpcReply = { error: { code?: string; message: string } | null; status: number }

export async function record(call: (signal: AbortSignal) => PromiseLike<RpcReply>): Promise<Recorded> {
    try {
        const { error, status } = await cutOff(RECORD_MS, call)
        if (!error) return { kind: "ok" }
        if (status === 401) return { kind: "auth" }
        // ★断ったと分かるのは、DB の番号が付いた 4xx だけ。23505（同じ番号がもうある）は、前の分が届いている
        if (status >= 400 && status < 500 && error.code && error.code !== "23505") return { kind: "refused", message: error.message }
        return { kind: "unknown", why: status > 0 ? "server" : "network" }
    } catch {
        return { kind: "unknown", why: "network" }
    }
}
