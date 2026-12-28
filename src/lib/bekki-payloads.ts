import { PDF_MERGE_CONFIG } from "./pdf-merge-config"
import type { ItiranInputStepId } from "./itiran-input-flow"
// 型のみの import なので、next/headers への実行時依存は持ち込まない
import type { AppSupabaseClient } from "./supabase/server"

/** 点検票の保存の時刻（stepId → updated_at。まだ入れていない・読めなかった様式は null） */
export type BekkiSavedAt = Partial<Record<ItiranInputStepId, string | null>>

/**
 * 点検票（別記）の保存内容を、様式ごとに読む（payloads … stepId → payload）。
 * ★まだ入れていない様式・読めなかった様式は入れない（呼ぶ側は「無い」を未入力として扱う）。
 *   読めなかったものは unread で返す。「入れていない」と同じに扱うと、保存してあるのに、抜けたまま PDF・納品へ進む（2026-12-28）
 * ★結果出力の画面と総括表の確認の画面（判定の食い違いを見るため・2026-11-08 定期テスト 21）で同じ読み方にする。
 */
export async function loadBekkiForms(
    supabase: AppSupabaseClient,
    itiranId: string,
    stepIds: readonly ItiranInputStepId[],
): Promise<{ payloads: Record<string, Record<string, unknown>>; savedAt: BekkiSavedAt; unread: ItiranInputStepId[] }> {
    const results = await Promise.allSettled(
        stepIds.map(async (stepId) => {
            const { data, error } = await supabase
                .from(PDF_MERGE_CONFIG[stepId].dbTable)
                .select("payload, updated_at")
                .eq("itiran_id", itiranId)
                .maybeSingle()
            if (error) throw error
            const row = data as { payload?: unknown; updated_at?: string } | null
            return { stepId, payload: row?.payload, updatedAt: row?.updated_at ?? null }
        }),
    )
    const payloads: Record<string, Record<string, unknown>> = {}
    const savedAt: BekkiSavedAt = Object.fromEntries(stepIds.map((stepId) => [stepId, null]))
    for (const r of results) {
        if (r.status !== "fulfilled") continue
        savedAt[r.value.stepId] = r.value.updatedAt
        if (r.value.payload && typeof r.value.payload === "object") payloads[r.value.stepId] = r.value.payload as Record<string, unknown>
    }
    return { payloads, savedAt, unread: stepIds.filter((_, i) => results[i].status === "rejected") }
}

export const loadBekkiPayloads = async (...args: Parameters<typeof loadBekkiForms>) => (await loadBekkiForms(...args)).payloads
