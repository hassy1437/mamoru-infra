import { NextResponse, type NextRequest } from "next/server"
import { loadReportVersion } from "@/lib/load-report-version"
import { createClient } from "@/lib/supabase/server"

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })

/**
 * 報告書の、いまの保存の時刻と、納品・確定の記録（PDF・納品・確定を押したときに、画面の中身が古くないかを見る）。
 * ★点検票ごとにスマホから聞くと 20 回を超えるので、ここで 1 回にまとめる。読めるものは、本人の権限（RLS）のまま
 * ★ログインが切れていたら 401。空の答えを返すと「直された」と取り違える
 */
export async function GET(request: NextRequest) {
    const soukatsuId = request.nextUrl.searchParams.get("soukatsuId") ?? ""
    const itiranId = request.nextUrl.searchParams.get("itiranId")
    if (!UUID.test(soukatsuId) || (itiranId !== null && !UUID.test(itiranId))) return reply({ error: "bad_request" }, 400)
    try {
        const supabase = await createClient()
        const { data: { user }, error } = await supabase.auth.getUser()
        // ★認証のサーバーにつながらないだけなら、ログインし直しても直らない
        const down = error?.name === "AuthRetryableFetchError" || (error?.status ?? 0) >= 500
        if (!user) return down ? reply({ error: "unavailable" }, 503) : reply({ error: "unauthorized" }, 401)
        return reply(await loadReportVersion(supabase, soukatsuId, itiranId))
    } catch (e) {
        console.error("[report-version] failed:", e)
        return reply({ error: "unavailable" }, 503)
    }
}
