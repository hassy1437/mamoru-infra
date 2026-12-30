import { draftKey, draftPayload, isUnsentWithBase, parseDraftKey, toTime, versionOf, type DraftRecord, type StoredDraft } from "@/lib/draft-rules"
import type { EquipmentProgress } from "@/lib/inspection-progress"
import { getItiranInputPageTitle, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import type { SavedState } from "@/lib/last-saved"
import { formTableToStep, PDF_MERGE_CONFIG } from "@/lib/pdf-merge-config"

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

/**
 * 画面が出している保存の時刻（shown）より、このタブで保存した分のほうが新しいか。
 * @returns 画面に入っていない保存のうち、いちばん新しい時刻（値）。無ければ 0。画面に無い設備の点検票は数えない
 */
export function notShownYet(
    saved: readonly [key: string, state: SavedState][],
    owner: string | null,
    itiranId: string,
    shown: Partial<Record<ItiranInputStepId, string | null>>,
): number {
    return Math.max(0, ...saved.map(([key, { updatedAt }]) => {
        const k = parseDraftKey(key)
        const step = k?.itiranId === itiranId && owner && k.owner === owner ? formTableToStep(k.table) : null
        return step && step in shown && toTime(updatedAt) > toTime(shown[step]) ? toTime(updatedAt) : 0
    }))
}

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

/**
 * 端末にだけある点検票（結果出力の画面が読んだ保存の時刻 shown に照らす）。★残っている間は、結果出力の中身が古い（2026-12-28）
 * @returns waiting … まだ送れていない枚数／sending … いま送っているものがある。画面に無い設備のものは数えない（PDF に入らない）
 */
export function leftOnDevice(
    drafts: readonly StoredDraft[],
    owner: string | null,
    itiranId: string,
    shown: Partial<Record<ItiranInputStepId, string | null>>,
    isSending: (key: string) => boolean,
): { waiting: number; sending: boolean } {
    const left = [...formsHere(drafts, [], owner, itiranId, () => false)].filter(([id, h]) => id in shown && comesBack(h, shown[id] ?? null))
    const waiting = left.filter(([id]) => !isSending(draftKey(PDF_MERGE_CONFIG[id].dbTable, itiranId, owner))).length
    return { waiting, sending: left.length > waiting }
}

/**
 * まだ送れていない点検票を、どうすれば送れるか。wait … 電波の届く所で自動で送る／choose … 残すほうを選ぶ／open … 開くと送る（版の記録が無い、前の版の控え）
 * out … 開かないと送れないのに、この点検から外した設備なので開けない。★PDF に入らないので、次へ進むのは止めない（2026-12-30）
 */
export type UnsentForm = { id: ItiranInputStepId; how: "wait" | "choose" | "open" | "out" }
export const howToSend = (here: ReadonlyMap<ItiranInputStepId, FormHere>, unsent: readonly ItiranInputStepId[], steps: readonly Pick<EquipmentProgress, "stepId">[]): UnsentForm[] =>
    unsent.map((id) => {
        const how = here.get(id)?.clash ? "choose" : here.get(id)?.kept ? "wait" : "open"
        return { id, how: how === "wait" || steps.some((s) => s.stepId === id) ? how : "out" }
    })

/**
 * 確かめ終えていて、送るのを待つだけのもの（開いても、することが無い）。
 * ★一覧の印を「◉ 確かめましたを押す」と分ける。同じ印だと、もう一度押すのかと迷う（2026-12-29・iPhone の確かめで見つけた）
 */
export const onlyNeedsSending = (s: FormStatus, unsent: readonly UnsentForm[]): boolean =>
    !s.defaulted && unsent.some((f) => f.id === s.stepId && f.how === "wait")

export type NextStep = { href: string; label: string; complete: boolean } | { send: number; complete: false }

/**
 * 次に押す大きいボタン。★送るだけのものより、まだ書いていない・確かめていないものを先に。
 *   端末にだけあるものも、「確かめました」がまだなら先に開いてもらう（「ぜんぶ書けました」と出すと、確かめないまま現場を出てしまう）
 * ★書き終えて、送るのを待つだけになったら、点検票は開かせない（開いても何も終わらず、点検票をぐるぐる回る）
 */
export function nextStep(steps: readonly FormStatus[], unsent: readonly UnsentForm[], links: { form: (id: ItiranInputStepId) => string; output: string }): NextStep {
    const next = steps.find((s) => !s.ready || (s.defaulted && !s.clash) || (s.unconfirmed && !s.unsent))
    if (next) return { href: next.href, label: `次の様式を${next.ready ? "確認" : "入力"}: ${next.title}`, complete: false }
    const byHand = unsent.find((f) => f.how === "choose" || f.how === "open")
    if (byHand) return { href: links.form(byHand.id), label: `${byHand.how === "choose" ? "残すほうを選ぶ" : "まだ送れていない点検票を開く"}: ${getItiranInputPageTitle(byHand.id)}`, complete: false }
    const waiting = unsent.filter((f) => f.how === "wait").length
    if (waiting > 0) return { send: waiting, complete: false }
    return { href: links.output, label: "結果出力へ", complete: true }
}
