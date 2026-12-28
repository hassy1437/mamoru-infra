"use client"

import Link from "next/link"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { ArrowRight, CheckCircle2, Circle, CircleDot, FileDown } from "lucide-react"
import { useAuth } from "@/components/auth-provider"
import OfflineReadyLine, { useOfflineReady } from "@/components/offline-ready-line"
import UnsentForms from "@/components/unsent-forms"
import { reconcileDrafts } from "@/lib/device-copies"
import { formsHere, isDone, nextStep, overlayStatus, unsentForms, type FormHere } from "@/lib/form-status"
import type { EquipmentProgress } from "@/lib/inspection-progress"
import { buildItiranInputHref, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import { allLastSaved, onFormsChanged } from "@/lib/last-saved"
import { listDrafts } from "@/lib/local-draft"
import { canWriteOffline, cannotOpenOffline } from "@/lib/offline-ready"
import { isSending } from "@/lib/send-lane"
import { createClient } from "@/lib/supabase/client"

type Here = ReadonlyMap<ItiranInputStepId, FormHere>
const NOTHING: Here = new Map()

/** このブラウザで書いた・保存した点検票（一覧を開いたときと、保存が終わるたびに見る） */
function useFormsHere(itiranId: string): Here {
    const { ownerId } = useAuth()
    const [here, setHere] = useState(NOTHING)

    useEffect(() => {
        let left = false
        const look = async () => {
            const drafts = await listDrafts().catch(() => [])
            const found = formsHere(drafts, allLastSaved(), ownerId, itiranId, isSending)
            if (!left) setHere(found)
            return found
        }
        const stop = onFormsChanged(look)
        void look().then(async (found) => {
            // ★サーバーには届いていて、返事だけ来なかったものを「まだ送れていません」と出し続けない
            if (left || !navigator.onLine || ![...found.values()].some((f) => f.unsent)) return
            await reconcileDrafts(createClient(), ownerId).catch(() => {})
            await look()
        })
        return () => { left = true; stop() }
    }, [ownerId, itiranId])

    return here
}

const WIDTH = "mx-auto max-w-[210mm]"
const CHIP = "shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700"

/**
 * 点検票の一覧の、進み具合と「次にすること」（2026-12-27 に page.tsx から分けた）。
 * ★サーバーの中身に、このブラウザで書いた・保存した分を重ねて出す。
 *   ブラウザの「戻る」や圏外では、保存する前の一覧がそのまま出て、保存したのに「未入力」と見えていた（決まりは src/lib/form-status.ts）
 */
export default function ItiranProgress({ soukatsuId, itiranId, steps, clonedAt, children }: {
    soukatsuId: string
    itiranId: string
    /** サーバーの中身から見た進み具合 */
    steps: readonly EquipmentProgress[]
    /** 複製した報告書なら、その時刻 */
    clonedAt: string | null
    /** 進み具合と、いちばん下のボタンの間に出すもの */
    children: ReactNode
}) {
    const here = useFormsHere(itiranId)
    const offlineReady = useOfflineReady(steps)
    const { shown, unsent, next, clashed } = useMemo(() => {
        const shown = steps.map((step) => overlayStatus(step, here.get(step.stepId), clonedAt))
        const unsent = unsentForms(here, steps)
        const next = nextStep(shown, unsent, {
            form: (id) => buildItiranInputHref(id, soukatsuId, itiranId),
            output: `/inspection/${soukatsuId}/itiran/${itiranId}/output`,
        })
        return { shown, unsent, next, clashed: new Set(unsent.filter((id) => here.get(id)?.clash)) }
    }, [steps, here, clonedAt, soukatsuId, itiranId])

    const total = shown.length
    const done = shown.filter(isDone).length
    const unconfirmed = shown.filter((s) => s.unconfirmed).length

    // ★主CTA（大・1つだけ）。上といちばん下で同じもの
    const cta = (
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
            {clonedAt && (
                <div className={`${WIDTH} mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4`}>
                    <p className="text-sm font-semibold text-amber-800">前回の報告書から複製された報告書です。</p>
                    <p className="text-sm text-amber-700 mt-1">
                        {unconfirmed > 0
                            ? `各様式を開いて内容を確認・更新してください（未確認 ${unconfirmed} 件）。全て確認すると納品できます。`
                            : "全ての様式を確認しました。結果出力から最終確認のうえ納品できます。"}
                    </p>
                </div>
            )}

            <div className={`${WIDTH} ${total > 0 ? "mb-4" : "mb-6"}`}>
                {cta}
                {/* ★押す大きいボタンのすぐ下に置く（地下へ降りる前に、目に入るように） */}
                {total > 0 && <OfflineReadyLine className="mt-3" readiness={offlineReady} />}
                {!next.complete && (
                    <div className={`${total > 0 ? "mt-1" : "mt-2"} text-center`}>
                        <Link href={`/inspection/${soukatsuId}/itiran/${itiranId}/output`} className="inline-flex min-h-11 items-center text-sm text-slate-500 hover:text-slate-700 hover:underline">
                            先に結果出力を確認する →
                        </Link>
                    </div>
                )}
            </div>

            {/* 圏外で書いて、まだ送れていない点検票（★あとから出るので、押す大きいボタンより下に置く） */}
            <UnsentForms forms={unsent} clashed={clashed} soukatsuId={soukatsuId} itiranId={itiranId} />

            {/* 設備入力の進捗ダッシュボード */}
            {total > 0 && (
                <div className={`${WIDTH} mb-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4`}>
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-slate-800">点検票の進み具合</h2>
                        <span className="text-sm font-medium text-slate-600">
                            {done} / {total} 完了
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
                        ✓ 入れ終えた・<span className="text-amber-700">◉ 開いたが判定が初期値の「良」のまま（開いて確かめ、「確かめました」を押す）</span>・○ 未入力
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
                                    {step.unsent ? (
                                        <span className={CHIP}>{step.clash ? "残すほうを選ぶ" : "まだ送れていません"}</span>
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
                </div>
            )}

            {children}

            {/* ★いちばん下にも主の CTA（録音 102。上にしか無く、スマホでは一覧を見たあと上へ戻っていた） */}
            <div className={`${WIDTH} mt-6`}>{cta}</div>
        </>
    )
}
