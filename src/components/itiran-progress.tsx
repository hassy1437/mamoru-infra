"use client"

import Link from "next/link"
import { useCallback, useMemo, type ReactNode } from "react"
import { ArrowRight, CheckCircle2, Circle, CircleDot, FileDown, Loader2, Smartphone } from "lucide-react"
import { useAuth } from "@/components/auth-provider"
import EquipmentChanger, { type ReportEquipment } from "@/components/equipment-changer"
import OfflineReadyLine, { useOfflineReady } from "@/components/offline-ready-line"
import UnsentForms, { SendWaiting } from "@/components/unsent-forms"
import { useDraftsHere } from "@/hooks/use-drafts-here"
import { useOnline } from "@/hooks/use-online"
import { useScreenRefresh } from "@/hooks/use-screen-refresh"
import { useAfterSending, useSendDrafts, useSending } from "@/hooks/use-send-drafts"
import type { StoredDraft } from "@/lib/draft-rules"
import { formsHere, howToSend, isDone, nextStep, onlyNeedsSending, overlayStatus, unsentForms, type FormHere } from "@/lib/form-status"
import type { EquipmentProgress } from "@/lib/inspection-progress"
import { buildItiranInputHref, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import { allLastSaved } from "@/lib/last-saved"
import { canWriteOffline, cannotOpenOffline } from "@/lib/offline-ready"
import { isSending } from "@/lib/send-lane"

type Here = ReadonlyMap<ItiranInputStepId, FormHere>
const NOTHING: Here = new Map()
const anyUnsent = (here: Here) => [...here.values()].some((form) => form.unsent)

/** このブラウザで書いた・保存した点検票 */
function useFormsHere(itiranId: string): Here {
    const { ownerId } = useAuth()
    const read = useCallback((drafts: readonly StoredDraft[]): Here => formsHere(drafts, allLastSaved(), ownerId, itiranId, isSending), [ownerId, itiranId])
    return useDraftsHere(read, anyUnsent, NOTHING)
}

const WIDTH = "mx-auto max-w-[210mm]"
const CHIP = "shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700"

/**
 * 点検票の一覧の、進み具合と「次にすること」（2026-12-27 に page.tsx から分けた）。
 * ★サーバーの中身に、このブラウザで書いた・保存した分を重ねて出す。
 *   ブラウザの「戻る」や圏外では、保存する前の一覧がそのまま出て、保存したのに「未入力」と見えていた（決まりは src/lib/form-status.ts）
 */
export default function ItiranProgress({ soukatsuId, itiranId, steps, equipment, clonedAt, children }: {
    soukatsuId: string
    itiranId: string
    /** サーバーの中身から見た進み具合 */
    steps: readonly EquipmentProgress[]
    /** この点検の設備（足す・外す）。総括表か確定の状態を読めなければ null */
    equipment: ReportEquipment | null
    /** 複製した報告書なら、その時刻 */
    clonedAt: string | null
    /** 進み具合と、いちばん下のボタンの間に出すもの */
    children: ReactNode
}) {
    const here = useFormsHere(itiranId)
    const offlineReady = useOfflineReady(steps)
    const online = useOnline()
    const send = useSendDrafts()
    const sending = useSending() === "shown"
    const { refreshing, refresh, refreshUnlessLeaving } = useScreenRefresh()
    useAfterSending(refreshUnlessLeaving)
    const { shown, unsent, next } = useMemo(() => {
        const shown = steps.map((step) => overlayStatus(step, here.get(step.stepId), clonedAt))
        const unsent = howToSend(here, unsentForms(here, steps), steps)
        const next = nextStep(shown, unsent, {
            form: (id) => buildItiranInputHref(id, soukatsuId, itiranId),
            output: `/inspection/${soukatsuId}/itiran/${itiranId}/output`,
        })
        return { shown, unsent, next }
    }, [steps, here, clonedAt, soukatsuId, itiranId])

    const total = shown.length
    // ★点検票が 1 枚も無く、送るものも無いとき（2026-12-31）。「結果出力へ」は出さない（押しても確定できない）。
    //   することは設備を足すことだけなので、足すボタンを主のボタンにする
    const nothingToWrite = total === 0 && next.complete

    const changer = equipment && (
        <EquipmentChanger
            primary={nothingToWrite}
            soukatsuId={soukatsuId}
            equipment={equipment}
            writtenForms={new Set([...here.keys(), ...steps.filter((s) => s.ready).map((s) => s.stepId)])}
            refreshing={refreshing}
            onChanged={refresh}
        />
    )

    const done = shown.filter(isDone).length
    const toSend = shown.filter((s) => onlyNeedsSending(s, unsent)).length
    // ★圏外で書き終えたものは、送れば確認済みになる。「未確認」と数えると、「ぜんぶ書けました」と食い違う
    const unconfirmed = shown.filter((s) => s.unconfirmed && !s.unsent).length
    const confirmsOnSend = shown.some((s) => s.unconfirmed && s.unsent)

    // ★主CTA（大・1つだけ）。上といちばん下で同じもの
    const cta = "send" in next ? (
        <SendWaiting count={next.send} online={online} sending={sending} onSend={() => void send("asked")} />
    ) : (
        <Link
            href={next.href}
            className={`flex items-center justify-center gap-2 w-full px-6 py-4 rounded-xl text-white font-bold text-base shadow-sm transition-colors ${
                next.complete ? "bg-brand-600 hover:bg-brand-700" : "bg-cta-600 hover:bg-cta-700"
            }`}
        >
            {next.complete && <FileDown className="w-5 h-5" />}
            {next.label}
            <ArrowRight className="w-5 h-5" />
        </Link>
    )

    return (
        <>
            {/* 複製バナー: 各様式を開いて確認するよう促す */}
            {clonedAt && total > 0 && (
                <div className={`${WIDTH} mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4`}>
                    <p className="text-sm font-semibold text-amber-800">前回の報告書から複製された報告書です。</p>
                    <p className="text-sm text-amber-700 mt-1">
                        {unconfirmed > 0
                            ? `各様式を開いて内容を確認・更新してください（未確認 ${unconfirmed} 件）。全て確認すると納品できます。`
                            : confirmsOnSend ? "書き終えた分は、送ると確認済みになります。"
                            : "全ての様式を確認しました。結果出力から最終確認のうえ納品できます。"}
                    </p>
                </div>
            )}

            {!nothingToWrite && <div className={`${WIDTH} ${total > 0 ? "mb-4" : "mb-6"}`}>
                {cta}
                {/* ★押す大きいボタンのすぐ下に置く（地下へ降りる前に、目に入るように） */}
                {total > 0 && !("send" in next) && <OfflineReadyLine className="mt-3" readiness={offlineReady} />}
                {!next.complete && (
                    <div className={`${total > 0 ? "mt-1" : "mt-2"} text-center`}>
                        <Link href={`/inspection/${soukatsuId}/itiran/${itiranId}/output`} className="inline-flex min-h-11 items-center text-sm text-slate-500 hover:text-slate-700 hover:underline">
                            先に結果出力を確認する →
                        </Link>
                    </div>
                )}
            </div>}

            {/* 圏外で書いて、まだ送れていない点検票（★あとから出るので、押す大きいボタンより下に置く） */}
            <UnsentForms forms={unsent} sending={sending} told={"send" in next} soukatsuId={soukatsuId} itiranId={itiranId} />

            {/* 設備入力の進捗ダッシュボード */}
            {total > 0 && (
                <div className={`${WIDTH} mb-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4`}>
                    <div className="flex flex-wrap items-center justify-between gap-x-3">
                        <h2 className="text-lg font-bold text-slate-800">点検票の進み具合</h2>
                        <span className="text-sm font-medium text-slate-600">
                            {done} / {total} 完了
                            {/* ★「あと」は、残りが全部送るだけのときに限る（まだ書いていないものがあるのに「あと 1 枚」と読ませない） */}
                            {toSend > 0 && <span className="inline-block">・{done + toSend === total && "あと "}{toSend} 枚は送るだけ</span>}
                        </span>
                    </div>

                    {/* プログレスバー */}
                    <div className="w-full bg-slate-100 rounded-full h-2.5">
                        <div
                            className="bg-brand-500 h-2.5 rounded-full transition-all duration-300"
                            style={{ width: `${Math.round((done / total) * 100)}%` }}
                        />
                    </div>

                    <p className="text-xs leading-relaxed text-slate-500">
                        ✓ 入れ終えた・<span className="text-amber-700">◉ 開いたが判定が初期値の「良」のまま（開いて確かめ、「確かめました」を押す）</span>・<span className="inline-block">○ 未入力</span>
                        {toSend > 0 && <>・<span className="inline-block text-brand-700"><Smartphone className="inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" /> 書き終えて、送るのを待っている</span></>}
                    </p>

                    {/* 設備一覧 */}
                    <div className="space-y-1">
                        {shown.map((step) => (
                            <Link
                                key={step.stepId}
                                href={step.href}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-slate-50 transition-colors group"
                            >
                                {isDone(step) ? (
                                    <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                                ) : onlyNeedsSending(step, unsent) ? (
                                    <Smartphone className="w-5 h-5 text-brand-700 shrink-0" />
                                ) : step.ready ? (
                                    <CircleDot className="w-5 h-5 text-amber-500 shrink-0" />
                                ) : (
                                    <Circle className="w-5 h-5 text-slate-300 shrink-0" />
                                )}
                                {/* ★幅が足りなければ、札を名前の下に置く（横のままだと、名前が 1 文字ずつの縦書きになる） */}
                                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className={`text-sm grow basis-24 ${step.ready ? "text-slate-700" : "text-slate-500"}`}>
                                        {step.title}
                                    </span>
                                    {/* ★本人がすることを、送るのを待つだけのことより先に（送れていないことは、上の枠にも名前で出ている） */}
                                    {step.unsent ? (
                                        <span className={CHIP}>{step.clash ? "残すほうを選ぶ" : step.defaulted ? "初期値のまま" : "まだ送れていません"}</span>
                                    ) : cannotOpenOffline(offlineReady, step.href) ? (
                                        <span className={CHIP}>圏外では開けません</span>
                                    ) : step.unconfirmed ? (
                                        <span className={CHIP}>要確認</span>
                                    ) : step.defaulted ? (
                                        <span className={CHIP}>初期値のまま</span>
                                    ) : canWriteOffline(offlineReady, step.href) ? (
                                        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">圏外でも書けます</span>
                                    ) : !step.ready ? (
                                        <span className="shrink-0 text-xs text-slate-400">未入力</span>
                                    ) : null}
                                </span>
                                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-slate-500 shrink-0" />
                            </Link>
                        ))}
                    </div>
                    {changer}
                </div>
            )}

            {/* ★点検票が 1 枚も無いとき。以前は何も出ず「結果出力へ」だけが見えた。足す所もここに出す（前は「物件の編集」へ案内していた） */}
            {total === 0 && (
                <div className={`${WIDTH} mb-6 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950`}>
                    {changer ? (
                        <>
                            <p className="font-semibold">点検票がまだありません。</p>
                            <p>点検する設備を足すと、<span className="inline-block">点検票が出ます。</span></p>
                            {changer}
                        </>
                    ) : (
                        // ★読めなかったことと「まだ無い」を分ける（設備があるのに、足させてしまわない）
                        <>
                            <p className="font-semibold">設備を読み込めませんでした。</p>
                            <p>{online ? "もう一度、読み直してください。" : "電波の届く所で、開き直してください。"}</p>
                            {online && (
                                <button
                                    type="button"
                                    onClick={refresh}
                                    disabled={refreshing}
                                    aria-busy={refreshing}
                                    className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-cta-600 px-4 text-base font-bold text-white shadow-sm enabled:hover:bg-cta-700"
                                >
                                    {refreshing ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />読み直しています…</> : "読み直す"}
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}

            {children}

            {/* ★いちばん下にも主の CTA（録音 102。上にしか無く、スマホでは一覧を見たあと上へ戻っていた） */}
            {/* 圏外の知らせは、上の 1 か所だけ（押すものではないので、繰り返さない） */}
            {!nothingToWrite && (!("send" in next) || online || sending) && <div className={`${WIDTH} mt-6`}>{cta}</div>}
        </>
    )
}
