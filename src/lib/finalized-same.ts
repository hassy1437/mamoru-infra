import type { AppSupabaseClient } from "@/lib/supabase/server"
import { cutOff } from "@/lib/cut-off"
import { CHECK_MS, type Why } from "@/lib/report-check"

/** 同じ条件で確定済みの総括表（「別の点検ですか」と聞くときに、何と比べているかを見せる） */
export type FinalizedSame = {
    soukatsu_id: string
    building_name: string | null
    inspection_date: string | null
    inspection_type: string | null
    finalized_at: string
    equipment_codes: string[]
}

type Reply<T> = { data: T | null; error: { message: string } | null; status: number }

/**
 * 同じ条件で確定済みの総括表を読む。読めなかったときは、そのわけ。
 * ★確認が要ると言われたときに読む。画面を開いたときに読むと、そのあとの確定が抜けて、窓に何も出ない
 * ★1 件も無いときも「読めなかった」にする（何と比べているかを見せずに、別の点検かを聞かない）
 */
export async function fetchFinalizedSame(supabase: AppSupabaseClient, soukatsuId: string): Promise<FinalizedSame[] | Why> {
    let why: Why | null = null
    const take = <T,>({ data, error, status }: Reply<T>): T | null => {
        if (!error) return data
        console.error("[fetchFinalizedSame]", error)
        why = status === 401 ? "auth" : status > 0 ? "server" : "network"
        return null
    }
    try {
        const list = await cutOff(CHECK_MS, async (signal) => {
            const preview = take<{ duplicate_of: string[] | null }[]>(
                await supabase.rpc("preview_finalization", { p_soukatsu_id: soukatsuId }).abortSignal(signal))
            const ids = preview?.[0]?.duplicate_of ?? []
            if (ids.length === 0) return []
            const rows = take<{ soukatsu_id: string; acted_at: string; equipment_codes: string[] | null }[]>(
                await supabase.from("soukatsu_finalizations").select("soukatsu_id, acted_at, equipment_codes")
                    .in("id", ids).order("acted_at").abortSignal(signal)) ?? []
            // ★1 枚の総括表を 2 回確定していても、1 つだけ見せる（新しいほう）
            const latest = new Map(rows.map((row) => [row.soukatsu_id, row]))
            if (latest.size === 0) return []
            const reports = take<{ id: string; building_name: string | null; inspection_date: string | null; inspection_type: string | null }[]>(
                await supabase.from("inspection_soukatsu").select("id, building_name, inspection_date, inspection_type")
                    .in("id", [...latest.keys()]).abortSignal(signal)) ?? []
            return reports.map(({ id, ...report }) => ({
                ...report,
                soukatsu_id: id,
                finalized_at: latest.get(id)!.acted_at,
                equipment_codes: latest.get(id)!.equipment_codes ?? [],
            })).sort((a, b) => Date.parse(b.finalized_at) - Date.parse(a.finalized_at))
        })
        return why ?? (list.length > 0 ? list : "server")
    } catch {
        return "network"
    }
}
