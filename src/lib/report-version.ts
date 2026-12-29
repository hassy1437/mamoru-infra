import type { BekkiSavedAt } from "@/lib/bekki-payloads"
import { getItiranInputPageTitle, type ItiranInputStepId } from "@/lib/itiran-input-flow"

/**
 * 結果出力の画面が、どの中身でできているか（2026-12-29）。
 * ★PDF・納品・確定は、画面を開いたときの中身で進む。開いたあとに、ほかの人や別の画面が保存すると、気づかずに古い中身で納品していた。
 *   画面を作るとき（page.tsx）と、押したとき（/api/report-version）で、同じ形にして比べる。
 */
export type ReportVersion = {
    soukatsu: string | null
    itiran: string | null
    /** 報告書に使う物件の値。★保存の時刻では比べない（地図の位置など、報告書に出ない直しで止めない） */
    property: string
    forms: BekkiSavedAt
    delivered: { id: string; type: string }[]
    /** いま効いている確定。null は読めなかった・仕組みが無い */
    finalized: string[] | null
}

type Row = { updated_at?: string | null } | null | undefined

export function reportVersion(from: {
    soukatsu: Row
    itiran: Row
    property: { equipment_types?: unknown; fire_manager_name?: string | null; withdrawn_at?: string | null } | null | undefined
    forms: BekkiSavedAt
    deliveries: readonly { id: string; inspection_type: string }[] | null | undefined
    finalized: readonly { id: string }[] | null
}): ReportVersion {
    const { property } = from
    return {
        soukatsu: from.soukatsu?.updated_at ?? null,
        itiran: from.itiran?.updated_at ?? null,
        property: JSON.stringify([property?.equipment_types ?? null, property?.fire_manager_name ?? null, property?.withdrawn_at ?? null]),
        forms: from.forms,
        delivered: (from.deliveries ?? []).map((d) => ({ id: d.id, type: d.inspection_type })),
        finalized: from.finalized?.map((f) => f.id) ?? null,
    }
}

/** 点検票の名前（「（別記様式1）」は落とす） */
export const formName = (stepId: ItiranInputStepId): string => getItiranInputPageTitle(stepId).replace(/（別記様式[^）]*）$/, "")

/** 画面を開いたあとに直されたものの名前（無ければ空） */
export function changedNames(shown: ReportVersion, now: ReportVersion): string[] {
    const names: string[] = []
    if (shown.soukatsu !== now.soukatsu) names.push("総括表")
    if (shown.itiran !== now.itiran) names.push("点検者一覧表")
    if (shown.property !== now.property) names.push("物件の登録内容")
    // ★片方にしか無い点検票は、設備を足した・外した分（物件の登録内容として出る）
    for (const id of Object.keys(shown.forms) as ItiranInputStepId[]) {
        if (id in now.forms && shown.forms[id] !== now.forms[id]) names.push(formName(id))
    }
    return names
}

/** 画面を開いたあとに、同じ点検種別が納品されたか */
export const deliveredSince = (shown: ReportVersion, now: ReportVersion, type: string): boolean =>
    now.delivered.some((d) => d.type === type && !shown.delivered.some((s) => s.id === d.id))

/** 画面を開いたあとに、確定されたか */
export const finalizedSince = (shown: ReportVersion, now: ReportVersion): boolean =>
    (now.finalized ?? []).some((id) => !(shown.finalized ?? []).includes(id))
