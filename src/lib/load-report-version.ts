import type { AppSupabaseClient } from "@/lib/supabase/server"
import type { BekkiSavedAt } from "@/lib/bekki-payloads"
import { selectedSteps } from "@/lib/itiran-input-flow"
import { PDF_MERGE_CONFIG } from "@/lib/pdf-merge-config"
import { reportVersion, type ReportVersion } from "@/lib/report-version"
import { equipmentNames } from "@/lib/soukatsu-equipment"

type Reply<T> = PromiseLike<{ data: T | null; error: unknown }>

/** ★1 つでも読めなければ投げる。「直されていない」と取り違えると、古い中身で納品してしまう */
async function read<T>(reply: Reply<T>): Promise<T | null> {
    const { data, error } = await reply
    if (error) throw error
    return data
}

/**
 * 報告書の、いまの保存の時刻と、納品・確定の記録を読む（押したときの確かめ・/api/report-version）。
 * ★itiranId が無いとき（総括表の確認の画面）は、点検者一覧表・点検票・納品は見ない
 */
export async function loadReportVersion(supabase: AppSupabaseClient, soukatsuId: string, itiranId: string | null): Promise<ReportVersion> {
    const [soukatsu, itiran, finalized] = await Promise.all([
        read<{ updated_at: string; property_id: string | null; equipment_results: unknown }>(
            supabase.from("inspection_soukatsu").select("updated_at, property_id, equipment_results").eq("id", soukatsuId).maybeSingle(),
        ),
        itiranId
            ? read<{ updated_at: string }>(supabase.from("inspection_itiran").select("updated_at").eq("id", itiranId).maybeSingle())
            : null,
        // ★読めなくても、納品と PDF は止めない（画面と同じ。確定のボタンだけが、読めなかったことを見て止まる）
        supabase.rpc("active_finalizations", { p_soukatsu_id: soukatsuId }),
    ])
    if (finalized.error) console.error("[loadReportVersion] active_finalizations failed:", finalized.error)

    const property = soukatsu?.property_id
        ? await read<{ fire_manager_name: string | null; source_match_id: string | null; withdrawn_at: string | null }>(
              supabase.from("properties").select("fire_manager_name, source_match_id, withdrawn_at").eq("id", soukatsu.property_id).maybeSingle(),
          )
        : null

    const [forms, status] = await Promise.all([
        Promise.all(
            (itiranId ? selectedSteps(equipmentNames(soukatsu?.equipment_results)) : []).map(async ({ id }) => {
                const row = await read<{ updated_at: string }>(
                    supabase.from(PDF_MERGE_CONFIG[id].dbTable).select("updated_at").eq("itiran_id", itiranId).maybeSingle(),
                )
                return [id, row?.updated_at ?? null] as const
            }),
        ),
        itiranId && property?.source_match_id && !property.withdrawn_at
            ? read<{ deliveries?: { id: string; inspection_type: string }[] }>(
                  supabase.rpc("get_match_deliveries", { p_match_id: property.source_match_id }),
              )
            : null,
    ])

    return reportVersion({
        soukatsu,
        itiran,
        property,
        forms: Object.fromEntries(forms) as BekkiSavedAt,
        deliveries: status?.deliveries,
        finalized: finalized.error ? null : ((finalized.data ?? []) as { id: string }[]),
    })
}
