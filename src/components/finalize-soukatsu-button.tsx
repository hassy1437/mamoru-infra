"use client"

import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { MATCHING_VENDOR_HOME_URL } from "@/lib/matching-site"
import { useRouter } from "next/navigation"
import { AlertTriangle, CheckCircle2, Ban, Loader2, Lock, RotateCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ACTION_BUTTON, ACTION_ROW, ACTION_ROW_SECONDARY } from "@/lib/action-button"
import { createClient } from "@/lib/supabase/client"
import {
    addedFeeNote,
    addedGateMessage,
    finalizeBlockNotice,
    formatAmount,
    IDENTITY_CHANGED_MESSAGE,
    type FinalizationPreview,
    type FinalizationRow,
} from "@/lib/finalization"
import { formatJstDateTime } from "@/lib/date-utils"
import { fetchFinalizedSame, type FinalizedSame } from "@/lib/finalized-same"
import { ReportChanged, ReportProblem } from "@/components/report-notice"
import { lookForFinalization, readyToFinalize, recordFinalization, type FinalizeOutcome } from "@/lib/record-finalization"
import { fetchReportVersion, record } from "@/lib/report-check"
import type { ReportVersion } from "@/lib/report-version"
import { AGAIN, CHECK_AGAIN } from "@/lib/report-words"

/**
 * 総括表の「確定」。
 *
 * ■ ★押す前に金額を見せる
 *   規約 第12条5項が「業者都合の確定後の取消しは返金対象外」と定めている。
 *   金額を知らないまま押した結果を業者は取り消せないので、
 *   何を何項目と数えたか・そのうち課金対象・金額を、押す前に全部出す。
 *   ★0円のときも必ず出す（出さないと「課金されたのか分からない」になる）。
 *
 * ■ ★重複は自動で弾かない
 *   同じ物件・同じ日・同じ種別に確定済みがあっても、正当な2回がありうる
 *   （同一敷地の別棟を午前・午後に点検した場合、総括表は2枚になる）。
 *   確認のダイアログを出し、★何と重複しているかを示したうえで業者に選ばせる。
 *   ★相手は、確認が要ると言われたときに読む（2026-12-30・src/lib/finalized-same.ts）。読めなければ、窓を開かずにそう言う。
 *
 * ■ ★解約日を迎えた業者（業務提携規約 第26条・blockedSince）と、第1編の契約が無い口座（業者登録が無い・審査中・
 *   第4条2項・第12条1項・notContracted・K1）は確定できない
 *   ボタンの代わりに理由を出す。止めるのは DB（'VENDOR_CANCELLED '）なので、
 *   画面を開いたまま解約日をまたいで押した場合も、エラーの文を出して画面を読み直す。
 *
 * ■ ★必須の項目が空のあいだは押せない（missingRequired・src/lib/report-readiness.ts・2026-10-19 打合せ #101）
 *   届出者・名称・所在地・用途・延べ面積・地上階数・点検年月日・設備。★止めるのは画面だけで、DB は止めない
 *   （判定できないときは止めない・src/lib/finalization.ts）。何が空か・どこで直すかは上の「確定前の確認」が出す。
 *
 * ■ ★金額を見せる前と、確定する前に、いちばん新しい中身かを確かめる（2026-12-29・src/lib/record-finalization.ts）
 *   ★確定するときも、見せた設備を一緒に送る。押すまでの間に変わっていれば DB が止める（finalize_as_shown）。
 *   返事が切れたら「失敗」と言わず、確定の記録を見る。以前は英語のエラーが出て、もう一度押すと 2 回目の確定になっていた。
 *
 * ■ ★確定したあとに設備を足したら、増えた分を確定する（added・2026-12-30）
 *   窓も記録のしかたも、はじめの確定と同じ。かかるのは増えた分だけ（計算は DB）。済むまで PDF と納品は待ってもらう
 */
export default function FinalizeSoukatsuButton({
    soukatsuId,
    preview,
    finalized,
    added = [],
    delivered = false,
    blockedSince,
    notContracted = false,
    identityChanged = false,
    missingRequired = [],
    itiranId = null,
    version,
}: {
    soukatsuId: string
    /** 結果出力の画面だけ渡す（点検者一覧表と点検票も、直されていないかを見る） */
    itiranId?: string | null
    /** この画面の中身の版（src/lib/report-version.ts） */
    version: ReportVersion
    preview: FinalizationPreview | null
    finalized: FinalizationRow[]
    /** 確定したあとに足して、まだ確定していない設備（addedAfterFinalize） */
    added?: readonly string[]
    /** この報告書を納品してある（増えた分を確定したあと、納品し直してもらう） */
    delivered?: boolean
    blockedSince: string | null
    notContracted?: boolean
    /** 確定のあとに建物名などを変えて、今の確定が無い（K2） */
    identityChanged?: boolean
    /** 空の必須の項目の名前（report-readiness の missing）。1 つでもあれば確定のボタンを押せない */
    missingRequired?: readonly string[]
}) {
    const [open, setOpen] = useState(false)
    /** 同じ条件で確定済みの総括表（あれば、別の点検かを聞く窓を出す） */
    const [same, setSame] = useState<FinalizedSame[] | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    /** 確定できなかった・できたか分からない・先に確定された（ボタンの下に出す） */
    const [halted, setHalted] = useState<Exclude<FinalizeOutcome, { kind: "finalized" | "refused" }> | null>(null)
    const [looking, setLooking] = useState(false)
    const router = useRouter()

    // ★画面が新しくなったら、前の中身についての知らせをやめる
    const versionKey = JSON.stringify(version)
    const [seenKey, setSeenKey] = useState(versionKey)
    if (seenKey !== versionKey) {
        setSeenKey(versionKey)
        setHalted(null)
    }

    const alreadyFinalized = finalized.length > 0

    // ★解約日を迎えたときの案内（確定済みでも出す＝「確定し直す」こともできないため）
    const noticeText = finalizeBlockNotice(blockedSince, notContracted)
    const blockedNotice = noticeText ? (
        <p
            role="note"
            className="flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700"
        >
            <Ban className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <span>
                {noticeText}
                {/* ★承認・契約の状況はマッチングサイトで見る（2026-10-21）。以前はサイトの名前だけでリンクが無かった */}
                {notContracted && (
                    <>
                        {" "}
                        <a href={MATCHING_VENDOR_HOME_URL} className="font-medium text-brand-600 underline">マモルマッチの業者ホームを開く</a>
                    </>
                )}
            </span>
        </p>
    ) : null

    const check = () => fetchReportVersion(soukatsuId, itiranId)
    const halt = (outcome: NonNullable<typeof halted>) => {
        setOpen(false)
        setSame(null)
        setHalted(outcome)
    }

    /** 金額を見せる。★その前に確かめる（古い画面の金額を見せない） */
    async function show() {
        setBusy(true)
        setError(null)
        setHalted(null)
        const ready = await readyToFinalize(version, check)
        setBusy(false)
        if (Array.isArray(ready)) setOpen(true)
        else halt(ready)
    }

    /** 確定の記録があるかを、もう一度見る */
    async function lookAgain(before: string[]) {
        setBusy(true)
        const outcome = await lookForFinalization(before, { check })
        setBusy(false)
        if (outcome.kind === "finalized") finish()
        else if (outcome.kind !== "refused") halt(outcome)
    }

    async function run(duplicateConfirmed: boolean) {
        setBusy(true)
        setError(null)
        const supabase = createClient()
        const outcome = await recordFinalization(version, {
            check,
            send: () => record((signal) => supabase.rpc("finalize_as_shown", {
                p_soukatsu_id: soukatsuId,
                p_shown_codes: preview?.billable_codes ?? [],
                p_duplicate_confirmed: duplicateConfirmed,
            }).abortSignal(signal)),
            onUnsure: () => setLooking(true),
        })
        // ★確認が要るときは弾かれるのではなく、確認を求められている
        const needsConfirm = outcome.kind === "refused" && /DUPLICATE_CONFIRM_REQUIRED/.test(outcome.message)
        const found = needsConfirm ? await fetchFinalizedSame(supabase, soukatsuId) : null
        setBusy(false)
        setLooking(false)
        if (typeof found === "string") return halt({ kind: "stopped", why: found })
        if (found) {
            setOpen(false)
            setSame(found)
            return
        }
        if (outcome.kind === "finalized") return finish()
        if (outcome.kind !== "refused") return halt(outcome)
        const e = outcome
        // ★押すまでの間に設備が変わった（確かめたあとの、わずかな間）。見せた金額と違うので、確かめで見つけたときと同じ知らせを出す
        if (/^EQUIPMENT_CHANGED/.test(e.message)) return halt({ kind: "changed", names: ["総括表"], taken: false })
        // ★解約日を迎えた・契約が無い（画面を開いたあとで変わった等）。文を出し、画面を読み直して案内に替える
        if (/^(VENDOR_CANCELLED|VENDOR_NOT_CONTRACTED)/.test(e.message)) {
            setError(e.message.replace(/^(VENDOR_CANCELLED|VENDOR_NOT_CONTRACTED)\s*/, ""))
            router.refresh()
            return
        }
        setError(e.message)
    }

    function finish() {
        setOpen(false)
        setSame(null)
        setHalted(null)
        // ★確定したことと次にやることを知らせる（2026-10-21）。以前は画面を読み直すだけで、確定のボタンが消えたことしか分からなかった
        toast.success("確定しました。PDF の出力と納品ができるようになりました")
        router.refresh()
    }

    // ---- 確定済みの表示 ----
    let card: ReactNode = null
    if (alreadyFinalized) {
        const total = finalized.reduce(
            (a, f) => a + (f.billable_codes?.length ?? 0) * (f.unit_price_yen ?? 0),
            0,
        )
        const items = finalized.reduce((a, f) => a + (f.billable_codes?.length ?? 0), 0)
        const last = finalized[finalized.length - 1]
        card = (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                <p className="flex items-center gap-2 font-bold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    確定済み
                </p>
                <dl className="mt-2 space-y-1 text-sm text-emerald-900">
                    <div className="flex gap-2">
                        <dt className="w-24 shrink-0 text-emerald-700">最終確定</dt>
                        <dd>{formatJstDateTime(last.acted_at)}</dd>
                    </div>
                    <div className="flex gap-2">
                        <dt className="w-24 shrink-0 text-emerald-700">確定した回数</dt>
                        <dd>{finalized.length} 回</dd>
                    </div>
                    <div className="flex gap-2">
                        <dt className="w-24 shrink-0 text-emerald-700">課金対象</dt>
                        <dd>
                            合計 {items} 項目 ／ {formatAmount(total)}（税抜）
                        </dd>
                    </div>
                </dl>
                {/* ★取り消せないことを示す。規約 第12条5項（業者都合の取消しは返金対象外）。 */}
                <p className="mt-3 flex items-start gap-2 rounded border border-emerald-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-700">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <span>
                        確定はご自身では取り消せません。誤って確定した場合は運営までご連絡ください。<span className="block">設備を足したときは、増えた分だけ利用料がかかります。</span>
                    </span>
                </p>
            </div>
        )
    }

    if (blockedNotice || (alreadyFinalized && added.length === 0)) {
        return (
            <div className="space-y-3">
                {card}
                {blockedNotice && added.length > 0 && (
                    <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">{addedGateMessage(added, true)}</p>
                )}
                {blockedNotice}
            </div>
        )
    }

    if (!preview) return null

    const billable = preview.billable_codes?.length ?? 0
    const codes = preview.equipment_codes ?? []
    // ★必須の項目が空なら押せない（画面だけ。DB は止めない）
    const blockedByReadiness = missingRequired.length > 0
    const busyLabel = (
        <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />{looking ? "確定できたか確かめています" : "確定中…"}</>
    )

    const main = (
        <>
            {/* ★確定のあとに建物名などを変えた（K2）。ボタンは出す＝別の点検として確定し直せる */}
            {identityChanged && (
                <p role="note" className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{IDENTITY_CHANGED_MESSAGE}</span>
                </p>
            )}
            {halted?.kind === "unknown" ? (
                // ★できたか分からない間は、確定のボタンを出さない（押すと 2 回目の確定になりうる）
                <div className="space-y-3">
                    <ReportProblem title="確定できたか、まだ分かりません。" why={halted.why} calm>{CHECK_AGAIN[halted.why]}</ReportProblem>
                    <Button
                        onClick={() => lookAgain(halted.before)}
                        disabled={busy}
                        aria-busy={busy}
                        className={`${ACTION_BUTTON} bg-brand-600 hover:bg-brand-700 text-white`}
                    >
                        {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <RotateCw className="h-5 w-5" aria-hidden="true" />}
                        {busy ? "少しお待ちください" : "もう一度確かめる"}
                    </Button>
                </div>
            ) : (
                <Button
                    onClick={show}
                    disabled={blockedByReadiness || busy}
                    aria-busy={busy}
                    aria-describedby={blockedByReadiness ? "finalize-readiness-note" : undefined}
                    className={`${ACTION_BUTTON} ${added.length > 0 ? "bg-cta-600 hover:bg-cta-700" : "bg-brand-600 hover:bg-brand-700"} text-white`}
                >
                    {busy && !open && !same ? (
                        <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />確かめています…</>
                    ) : added.length > 0 ? "増えた分を確定する" : "この点検を確定する"}
                </Button>
            )}
            {halted?.kind === "stopped" && (
                <div className="mt-3"><ReportProblem title="まだ確定していません。" why={halted.why}>{AGAIN[halted.why]}</ReportProblem></div>
            )}
            {halted?.kind === "missing" && (
                <div className="mt-3"><ReportProblem title="確定の記録が見つかりません。" why="network">もう一度押してください。</ReportProblem></div>
            )}
            {halted?.kind === "changed" && (
                <ReportChanged taken={halted.taken ? "すでに確定されています。" : null} names={halted.names} onRefreshed={() => setHalted(null)}>
                    {!halted.taken && "まだ確定していません。"}
                </ReportChanged>
            )}
            {blockedByReadiness && (
                <p id="finalize-readiness-note" role="note" className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-slate-700">
                    <Ban className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                    <span>
                        必須の項目（{missingRequired.join("・")}）が空のため、まだ確定できません。上の「確定前の確認」のリンクから直してください。
                    </span>
                </p>
            )}

            {/* ---- 確定の確認（★押す前に金額を全部見せる） ---- */}
            {open && !blockedByReadiness && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    onClick={() => !busy && setOpen(false)}
                >
                    {/* ★高さは画面まで・中身はスクロール（#24）。設備が多いと「確定する」が画面の外に出て、
                         スクロールもできず押せなかった（2026-10-05・高さ 417px の画面で 23 項目・17 項目とも） */}
                    <div
                        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="text-lg font-bold text-slate-900">{added.length > 0 ? "増えた分を確定します" : "点検を確定します"}</h3>

                        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                            <p className="text-sm font-bold text-slate-800">
                                対象の設備（{codes.length} 項目）
                            </p>
                            <ul className="mt-1.5 flex flex-wrap gap-1.5">
                                {codes.map((c) => {
                                    const isBillable = preview.billable_codes?.includes(c)
                                    return (
                                        <li
                                            key={c}
                                            className={
                                                isBillable
                                                    ? "rounded bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-800"
                                                    : "rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-600"
                                            }
                                        >
                                            {c}
                                            {!isBillable && "（課金済み）"}
                                        </li>
                                    )
                                })}
                            </ul>

                            <p className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-800">
                                今回の課金対象：
                                <strong className="ml-1 text-slate-900">{billable} 項目</strong>
                                <span className="mx-1 text-slate-400">×</span>
                                {formatAmount(preview.unit_price_yen)}
                                <span className="mx-1 text-slate-400">＝</span>
                                {/* ★0円も必ず出す */}
                                <strong className="text-base text-brand-700">
                                    {formatAmount(preview.amount_yen)}
                                </strong>
                                <span className="ml-1 text-xs text-slate-500">（税抜）</span>
                            </p>
                            {billable === 0 && (
                                <p className="mt-1 text-xs text-slate-600">
                                    設備が増えていないため、今回の追加料金はありません。
                                </p>
                            )}
                        </div>

                        {/* ★確定すると何が起きるか */}
                        <ul className="mt-4 space-y-1.5 text-sm text-slate-700">
                            <li>・報告書の PDF を出力できるようになります</li>
                            <li>
                                ・<strong className="text-slate-900">ご自身では取り消せません</strong>
                                （誤確定は運営までご連絡ください）
                            </li>
                            <li>・上記の金額が請求の対象になります</li>
                        </ul>

                        {error && (
                            <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                                {error}
                            </p>
                        )}

                        {/* ★ボタンは下端に貼り付けて常に見せる（スクロールしても押せる） */}
                        <div className={`sticky -bottom-6 -mx-6 -mb-6 mt-5 border-t border-slate-100 bg-white px-6 py-4 ${ACTION_ROW}`}>
                            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)} className={ACTION_ROW_SECONDARY}>
                                キャンセル
                            </Button>
                            <Button
                                disabled={busy}
                                aria-busy={busy}
                                onClick={() => run(false)}
                                className={`${ACTION_BUTTON} bg-brand-600 hover:bg-brand-700 text-white`}
                            >
                                {busy ? busyLabel : "確定する"}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* ---- 重複の確認（★自動で弾かない。何と重複しているかを示す） ---- */}
            {same && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    onClick={() => !busy && setSame(null)}
                >
                    {/* ★高さは画面まで・中身はスクロール（#24）。設備が多いと「確定する」が画面の外に出て、
                         スクロールもできず押せなかった（2026-10-05・高さ 417px の画面で 23 項目・17 項目とも） */}
                    <div
                        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="flex items-center gap-2 text-lg font-bold text-amber-800">
                            <AlertTriangle className="h-5 w-5" />
                            同じ条件の確定済みがあります
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-slate-700">
                            同じ物件・同じ点検日・同じ種別で、すでに確定した総括表があります。
                            <strong className="text-slate-900">別の点検であれば、そのまま確定できます</strong>
                            （別棟を分けて点検した場合など）。同じ点検を二重に確定していないか、
                            下の内容をご確認ください。
                        </p>

                        {/* ★何と重複しているかを示す */}
                        <ul className="mt-3 space-y-2">
                            {same.map((d) => (
                                <li
                                    key={d.soukatsu_id}
                                    className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm"
                                >
                                    <p className="font-medium text-slate-800">
                                        {d.building_name ?? "(建物名なし)"} ／ {d.inspection_date} ／{" "}
                                        {d.inspection_type}
                                    </p>
                                    <p className="mt-0.5 text-xs text-slate-600">
                                        確定日時 {formatJstDateTime(d.finalized_at)}
                                    </p>
                                    <p className="mt-0.5 text-xs text-slate-600">
                                        設備：{d.equipment_codes.join("、") || "(なし)"}
                                    </p>
                                </li>
                            ))}
                        </ul>

                        {error && (
                            <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                                {error}
                            </p>
                        )}

                        {/* ★ボタンは下端に貼り付けて常に見せる（スクロールしても押せる） */}
                        <div className={`sticky -bottom-6 -mx-6 -mb-6 mt-5 border-t border-slate-100 bg-white px-6 py-4 ${ACTION_ROW}`}>
                            <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => setSame(null)}
                                className={ACTION_ROW_SECONDARY}
                            >
                                やめておく
                            </Button>
                            <Button
                                disabled={busy}
                                aria-busy={busy}
                                onClick={() => run(true)}
                                className={`${ACTION_BUTTON} bg-amber-600 hover:bg-amber-700 text-white`}
                            >
                                {busy ? busyLabel : "別の点検として確定する"}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
    if (added.length === 0) return main

    // ---- 増えた分の確定 ----
    return (
        <div className="space-y-3">
            {/* ★結果出力では、増えた分だけを出す（確定済みの欄は総括表の画面） */}
            {itiranId === null && card}
            <div role="note" className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
                <p className="text-lg font-bold leading-snug">{added.join("・")}の分は、<span className="inline-block">まだ確定していません</span></p>
                <p className="text-base leading-relaxed">
                    {addedFeeNote(billable, preview.amount_yen)}
                    {delivered && <span className="block">納品してある報告書は、変わりません。確定したあとに、納品し直してください。</span>}
                </p>
                {main}
            </div>
        </div>
    )
}
