import { draftKey, draftPayload, isUnsentWithBase, parseDraftKey, toTime, versionOf, type DraftRecord, type StoredDraft } from "@/lib/draft-rules"
import type { EquipmentProgress } from "@/lib/inspection-progress"
import { getItiranInputPageTitle, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import type { SavedState } from "@/lib/last-saved"
import { formTableToStep } from "@/lib/pdf-merge-config"

/**
 * 点検票の一覧（未入力・初期値のまま・進み具合・次に押すボタン）に、このブラウザで保存した分・書いた分を重ねる。
 * ★ブラウザの「戻る」や圏外では、保存する前に作った一覧がそのまま出る。「未入力」のままだと、消えたのかと思う（2026-12-27）
 */

/** このブラウザにある、1 つの点検票の状態 */
export type FormHere = {
    /** 保存の版（値）。unsent なら、書いた時刻 */
    at: number
    defaulted: boolean
    /** まだサーバーに送れていない */
    unsent: boolean
    /** unsent で、ほかの人のあとの保存があっても戻る控えか（版の記録がある控え） */
    kept: boolean
    /** ほかの人の保存とぶつかって、どちらを残すか選んでいない（電波があっても、開いただけでは送らない） */
    clash: boolean
}

const defaultedOf = (payload: unknown) => (payload as { judgments_defaulted?: unknown } | null)?.judgments_defaulted === true

/** この点検の点検票のうち、いまの利用者がこのブラウザで書いた・保存したもの */
export function formsHere(
    drafts: readonly StoredDraft[],
    saved: readonly [key: string, state: SavedState][],
    owner: string | null,
    itiranId: string,
    /** いま送っているところか。★「戻る」のすぐあとは送っている途中なので、「まだ送れていない」と一瞬出さない */
    isSending: (key: string) => boolean,
): Map<ItiranInputStepId, FormHere> {
    const found = new Map<ItiranInputStepId, FormHere>()
    if (!owner) return found
    const add = (key: string, here: FormHere) => {
        const k = parseDraftKey(key)
        const step = k?.itiranId === itiranId && key === draftKey(k.table, itiranId, owner) ? formTableToStep(k.table) : null
        if (!step) return
        const before = found.get(step)
        // ★まだ送れていないものを先に
        if (!before || (here.unsent && !before.unsent) || (here.unsent === before.unsent && here.at > before.at)) found.set(step, here)
    }
    const ofRecord = (record: DraftRecord, sending: boolean): FormHere => ({
        at: versionOf(record.syncedAt ? record : { ...record, base: undefined }),
        defaulted: defaultedOf(draftPayload(record)),
        unsent: !record.syncedAt && !sending,
        kept: isUnsentWithBase(record) && !sending,
        clash: !record.syncedAt && record.base?.clash === true,
    })
    for (const d of drafts) if (draftPayload(d.record)) add(d.key, ofRecord(d.record, isSending(d.key)))
    for (const [key, state] of saved) add(key, { at: toTime(state.updatedAt), defaulted: defaultedOf(state.payload), unsent: false, kept: false, clash: false })
    return found
}

export type FormStatus = EquipmentProgress & { unsent: boolean; clash: boolean }

/** 開くと、書いたものが戻るか（版の記録が無い前の版の控えは、サーバーのほうが新しいと戻らない） */
const comesBack = (here: FormHere, serverAt: string | null) => here.unsent && (here.kept || here.at > toTime(serverAt))

export function overlayStatus(step: EquipmentProgress, here: FormHere | undefined, clonedAt: string | null): FormStatus {
    if (here && comesBack(here, step.updatedAt)) return { ...step, ready: true, defaulted: here.defaulted, unsent: true, clash: here.clash }
    if (here && !here.unsent && here.at > toTime(step.updatedAt)) {
        // ★複製の「未確認」は、複製した時刻より後に保存していなければ残る（unconfirmed_cloned_forms と同じ決まり）
        return { ...step, ready: true, defaulted: here.defaulted, unconfirmed: step.unconfirmed && here.at <= toTime(clonedAt), unsent: false, clash: false }
    }
    return { ...step, unsent: false, clash: false }
}

/** 入れ終えたもの（行があり・初期値のままでなく・複製の未確認でなく・送れている） */
export const isDone = (s: FormStatus): boolean => s.ready && !s.defaulted && !s.unconfirmed && !s.unsent

/** 端末で書いて、まだ送れていない点検票（いまの一覧に無い設備のものも） */
export const unsentForms = (here: ReadonlyMap<ItiranInputStepId, FormHere>, steps: readonly EquipmentProgress[]): ItiranInputStepId[] =>
    [...here].filter(([id, h]) => comesBack(h, steps.find((s) => s.stepId === id)?.updatedAt ?? null)).map(([id]) => id)

/** 次に押す大きいボタン。★送るだけのものより、まだ書いていない・確かめていないものを先に */
export function nextStep(steps: readonly FormStatus[], unsent: readonly ItiranInputStepId[], links: { form: (id: ItiranInputStepId) => string; output: string }) {
    const next = steps.find((s) => !s.unsent && (!s.ready || s.unconfirmed || s.defaulted))
    if (next) return { href: next.href, label: `次の様式を${next.ready ? "確認" : "入力"}: ${next.title}`, complete: false }
    if (unsent[0]) return { href: links.form(unsent[0]), label: `まだ送れていない点検票を開く: ${getItiranInputPageTitle(unsent[0])}`, complete: false }
    return { href: links.output, label: "結果出力へ", complete: true }
}
