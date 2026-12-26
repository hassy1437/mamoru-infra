import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import ItiranPdfButton from "@/components/itiran-pdf-button"
import { canDownloadPdf, loadFinalizationState, pdfGateMessage } from "@/lib/finalization"
import ItiranPdfPreviewCollapsible from "@/components/itiran-pdf-preview-collapsible"
import StepIndicator from "@/components/step-indicator"
import { INSPECTION_STEPS } from "@/lib/inspection-steps"
import Breadcrumb from "@/components/breadcrumb"
import { ArrowRight, CheckCircle2, Circle, CircleDot, FileDown, LayoutGrid, Pencil } from "lucide-react"
import { getEquipmentProgress } from "@/lib/inspection-progress"
import UnsentForms from "@/components/unsent-forms"
import WithdrawnMatchNotice from "@/components/withdrawn-match-notice"
import { withdrawnAtOf } from "@/lib/match-withdrawn"

export default async function ItiranDetailPage({
    params,
}: {
    params: Promise<{ id: string; itiranId: string }>
}) {
    const supabase = await createClient()
    const { id, itiranId } = await params

    // ★PDFゲート。確定の仕組みが使えないとき（未適用・判定失敗）は素通りさせる
    //   ＝ canDownloadPdf が fail-open。ここで止めると本番のPDF出力が止まる。
    const finalization = await loadFinalizationState(supabase, id)

    const { data: record } = await supabase.from("inspection_itiran").select("*").eq("id", itiranId).single()
    if (!record) return notFound()

    const { data: soukatsu } = await supabase
        .from("inspection_soukatsu")
        .select("building_name, property_id, cloned_at")
        .eq("id", id)
        .single()

    const { data: property } = soukatsu?.property_id
        ? await supabase.from("properties").select("equipment_types, source_match_id, withdrawn_at").eq("id", soukatsu.property_id).single()
        : { data: null as { equipment_types: unknown; source_match_id: string | null; withdrawn_at: string | null } | null }
    // ★成約が取り消された物件（納品できない）。別記を入力し終える前に分かるように出す（総点検 B3）
    const withdrawnAt = withdrawnAtOf(property)

    const { steps: progressSteps, completedCount, totalCount } = await getEquipmentProgress(
        supabase, itiranId, id, property?.equipment_types,
        (soukatsu?.cloned_at as string | null) ?? null
    )
    const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
    // 複製由来の判定は cloned_at に統一（ゲート/未確認判定と同列。cloned_from は FK が
    // ON DELETE SET NULL で複製元削除時に NULL 化するため由来記録専用にし、判定には使わない）。
    const isClone = !!soukatsu?.cloned_at
    const unconfirmedCount = progressSteps.filter((s) => s.unconfirmed).length

    // ★主CTAの状態機械: 次の作業＝「未入力 or 未確認」の最初の様式（通常=未入力/複製=未確認を1式で拾う。
    //   要確認バッジと同じ first-unconfirmed を指すので整合）。無ければ完了→結果出力を主に。
    //   getNextItiranInputStep(null,…) は進捗を見ず常に先頭を返すので主CTAには使わない。
    const outputHref = `/inspection/${id}/itiran/${itiranId}/output`
    //   ★判定が初期値の「良」のまま（開いただけ）も「次の作業」に数える（2026-10-21）。以前は開いて閉じただけの様式が
    //     ✓ になり、主CTA が飛ばしていた（確定前の確認で「判定が初期値のまま」と言われて初めて気づく）
    const nextAction = progressSteps.find((s) => !s.ready || s.unconfirmed || s.defaulted)
    const isComplete = !nextAction
    const primaryCta = nextAction
        ? {
            href: nextAction.href,
            label: nextAction.ready
                ? `次の様式を確認: ${nextAction.title}`   // ready かつ未確認（複製）・判定が初期値のまま
                : `次の様式を入力: ${nextAction.title}`,  // 未入力（通常）
        }
        : { href: outputHref, label: "結果出力へ" }

    return (
        <div className="min-h-screen bg-canvas p-4 md:p-8">
            <div className="max-w-[210mm] mx-auto mb-6">
                <Breadcrumb items={[
                    { label: "点検", href: "/inspection" },
                    { label: "総括表", href: `/inspection/${id}` },
                    { label: "点検者一覧表", href: `/inspection/${id}/itiran/${itiranId}/edit` },
                    { label: "点検票の入力" },
                ]} />
                <StepIndicator steps={[...INSPECTION_STEPS]} currentStep={3} />
                <WithdrawnMatchNotice withdrawnAt={withdrawnAt} className="mt-4" />
                {/* ★この画面の名前と、ここでやること（2026-10-21）。以前は見出しが無く、ほかの画面からは
                     「別記ハブ」「点検者」「別記」と別々の名前で呼ばれていた */}
                <h1 className="mt-4 text-2xl font-bold text-slate-900">点検票（別記様式）の入力</h1>
                <p className="lead-note mt-0.5">
                    {soukatsu?.building_name ? `${soukatsu.building_name}・` : ""}設備ごとの点検票を入れます。全部入れたら「結果出力」で確定・PDF 出力・納品をします。
                </p>
            </div>
            <div className="max-w-[210mm] mx-auto mb-6 flex justify-between items-center gap-3 flex-wrap">
                <Link href={`/inspection/${id}`} className="text-brand-600 hover:underline inline-flex min-h-11 items-center">
                    &larr; 総括表に戻る
                </Link>
                {/* 補助アクション（小・弱く）。主動作は下の進捗カード上の主CTA1つに集約。 */}
                <div className="flex gap-2 flex-wrap">
                    <Link
                        href={`/inspection/${id}/itiran/${itiranId}/edit`}
                        className="inline-flex items-center gap-2 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-600 text-sm font-medium rounded-lg transition-colors"
                    >
                        <Pencil className="w-4 h-4" />
                        点検者を編集
                    </Link>
                    {/* ★見取り図（地図などの改善 6）。点検しながら設備の場所を見る */}
                    {soukatsu?.property_id ? (
                        <Link
                            href={`/properties/${soukatsu.property_id}/floor-plans`}
                            className="inline-flex min-h-11 items-center gap-2 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-600 text-sm font-medium rounded-lg transition-colors"
                        >
                            <LayoutGrid className="w-4 h-4" />
                            プロット図
                        </Link>
                    ) : null}
                    <ItiranPdfButton data={record} buildingName={soukatsu?.building_name} canDownload={canDownloadPdf(finalization)} gateMessage={pdfGateMessage(finalization)} />
                </div>
            </div>

            {/* 複製バナー: 各様式を開いて確認するよう促す */}
            {isClone && (
                <div className="max-w-[210mm] mx-auto mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-amber-800">前回の報告書から複製された報告書です。</p>
                    <p className="text-sm text-amber-700 mt-1">
                        {unconfirmedCount > 0
                            ? `各様式を開いて内容を確認・更新してください（未確認 ${unconfirmedCount} 件）。全て確認すると納品できます。`
                            : "全ての様式を確認しました。結果出力から最終確認のうえ納品できます。"}
                    </p>
                </div>
            )}

            {/* ★主CTA（大・1つだけ）: 未入力/未確認があれば次の様式へ、無ければ結果出力へ。 */}
            <div className="max-w-[210mm] mx-auto mb-6">
                <Link
                    href={primaryCta.href}
                    className={`flex items-center justify-center gap-2 w-full px-6 py-4 rounded-xl text-white font-bold text-base shadow-sm transition-colors ${
                        isComplete ? "bg-brand-600 hover:bg-brand-700" : "bg-cta-600 hover:bg-cta-700"
                    }`}
                >
                    {isComplete && <FileDown className="w-5 h-5" />}
                    {primaryCta.label}
                    <ArrowRight className="w-5 h-5" />
                </Link>
                {!isComplete && (
                    <div className="mt-2 text-center">
                        <Link href={outputHref} className="inline-flex min-h-11 items-center text-sm text-slate-500 hover:text-slate-700 hover:underline">
                            先に結果出力を確認する →
                        </Link>
                    </div>
                )}
            </div>

            {/* 圏外で書いて、まだ送れていない点検票（★あとから出るので、押す大きいボタンより下に置く） */}
            <UnsentForms soukatsuId={id} itiranId={itiranId} />

            {/* 設備入力の進捗ダッシュボード */}
            {totalCount > 0 && (
                <div className="max-w-[210mm] mx-auto mb-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-slate-800">点検票の進み具合</h2>
                        <span className="text-sm font-medium text-slate-600">
                            {completedCount} / {totalCount} 完了
                        </span>
                    </div>

                    {/* プログレスバー */}
                    <div className="w-full bg-slate-100 rounded-full h-2.5">
                        <div
                            className="bg-brand-500 h-2.5 rounded-full transition-all duration-300"
                            style={{ width: `${progressPercent}%` }}
                        />
                    </div>

                    <p className="text-xs leading-relaxed text-slate-500">
                        ✓ 入れ終えた・<span className="text-amber-700">◉ 開いたが判定が初期値の「良」のまま（開いて確かめ、「確かめました」を押す）</span>・○ 未入力
                    </p>

                    {/* 設備一覧 */}
                    <div className="space-y-1">
                        {progressSteps.map((step) => (
                            <Link
                                key={step.stepId}
                                href={step.href}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-slate-50 transition-colors group"
                            >
                                {step.ready && !step.defaulted && !step.unconfirmed ? (
                                    <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                                ) : step.ready ? (
                                    <CircleDot className="w-5 h-5 text-amber-500 shrink-0" />
                                ) : (
                                    <Circle className="w-5 h-5 text-slate-300 shrink-0" />
                                )}
                                <span className={`text-sm flex-1 ${step.ready ? "text-slate-700" : "text-slate-500"}`}>
                                    {step.title}
                                </span>
                                {step.unconfirmed ? (
                                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                                        要確認
                                    </span>
                                ) : step.defaulted ? (
                                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                                        初期値のまま
                                    </span>
                                ) : !step.ready ? (
                                    <span className="shrink-0 text-xs text-slate-400">未入力</span>
                                ) : null}
                                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-slate-500 shrink-0" />
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            {/* ★点検票の対象が 0 件（物件の設備が未登録・別記の無い設備だけ）。以前は何も出ず「結果出力へ」だけが見えた */}
            {totalCount === 0 && (
                <div className="max-w-[210mm] mx-auto mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-semibold">この報告書には、入れる点検票（別記様式）がありません。</p>
                    <p className="mt-1 text-amber-800">
                        物件の「設置設備」が登録されていないか、別記様式の無い設備だけです。
                        {soukatsu?.property_id ? (
                            <>
                                {" "}設備を足すときは{" "}
                                <Link href={`/properties/${soukatsu.property_id}/edit`} className="font-medium underline">物件の編集</Link>
                                {" "}から。点検票が要らなければ、このまま「結果出力へ」進めます。
                            </>
                        ) : " 点検票が要らなければ、このまま「結果出力へ」進めます。"}
                    </p>
                </div>
            )}

            <div className="max-w-[210mm] mx-auto">
                <ItiranPdfPreviewCollapsible data={record} />
            </div>

            {/* ★いちばん下にも主の CTA と点検者一覧の PDF（録音 102。上にしか無く、スマホでは一覧を見たあと上へ戻っていた） */}
            <div className="max-w-[210mm] mx-auto mt-6 flex flex-col gap-3">
                <Link
                    href={primaryCta.href}
                    className={`flex items-center justify-center gap-2 w-full px-6 py-4 rounded-xl text-white font-bold text-base shadow-sm transition-colors ${
                        isComplete ? "bg-brand-600 hover:bg-brand-700" : "bg-cta-600 hover:bg-cta-700"
                    }`}
                >
                    {isComplete && <FileDown className="w-5 h-5" />}
                    {primaryCta.label}
                    <ArrowRight className="w-5 h-5" />
                </Link>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/inspection/${id}`} className="text-brand-600 hover:underline inline-flex min-h-11 items-center">
                        &larr; 総括表に戻る
                    </Link>
                    {/* ★見取り図（地図などの改善 6）。点検しながら設備の場所を見る */}
                    {soukatsu?.property_id ? (
                        <Link
                            href={`/properties/${soukatsu.property_id}/floor-plans`}
                            className="inline-flex min-h-11 items-center gap-2 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-slate-600 text-sm font-medium rounded-lg transition-colors"
                        >
                            <LayoutGrid className="w-4 h-4" />
                            プロット図
                        </Link>
                    ) : null}
                    <ItiranPdfButton data={record} buildingName={soukatsu?.building_name} canDownload={canDownloadPdf(finalization)} gateMessage={pdfGateMessage(finalization)} />
                </div>
            </div>
        </div>
    )
}
