import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import ItiranPdfButton from "@/components/itiran-pdf-button"
import { canDownloadPdf, loadFinalizationState, pdfGateMessage } from "@/lib/finalization"
import ItiranPdfPreviewCollapsible from "@/components/itiran-pdf-preview-collapsible"
import StepIndicator from "@/components/step-indicator"
import { INSPECTION_STEPS } from "@/lib/inspection-steps"
import Breadcrumb from "@/components/breadcrumb"
import { LayoutGrid, Pencil } from "lucide-react"
import { getEquipmentProgress } from "@/lib/inspection-progress"
import ItiranProgress from "@/components/itiran-progress"
import WithdrawnMatchNotice from "@/components/withdrawn-match-notice"
import { withdrawnAtOf } from "@/lib/match-withdrawn"
import { DETAIL_FIELDS, equipmentNames, type SoukatsuEquipmentItem } from "@/lib/soukatsu-equipment"
import type { ReportEquipment } from "@/components/equipment-changer"
import { equipmentCode } from "@/lib/equipment-config"

export default async function ItiranDetailPage({
    params,
}: {
    params: Promise<{ id: string; itiranId: string }>
}) {
    const supabase = await createClient()
    const { id, itiranId } = await params

    const [{ data: record }, { data: soukatsu }] = await Promise.all([
        supabase.from("inspection_itiran").select("*").eq("id", itiranId).single(),
        supabase
            .from("inspection_soukatsu")
            .select("building_name, property_id, cloned_at, updated_at, equipment_results")
            .eq("id", id)
            .single(),
    ])
    if (!record) return notFound()

    // ★PDFゲート。確定の仕組みが使えないとき（未適用・判定失敗）は素通りさせる
    //   ＝ canDownloadPdf が fail-open。ここで止めると本番のPDF出力が止まる。
    // ★総括表のあとに読む。先に読むと、その間に足された設備が「確定済み」に見える
    const finalization = await loadFinalizationState(supabase, id)

    const { data: property } = soukatsu?.property_id
        ? await supabase.from("properties").select("equipment_types, source_match_id, withdrawn_at, updated_at").eq("id", soukatsu.property_id).single()
        : { data: null as { equipment_types: unknown; source_match_id: string | null; withdrawn_at: string | null; updated_at: string } | null }
    // ★成約が取り消された物件（納品できない）。別記を入力し終える前に分かるように出す（総点検 B3）
    const withdrawnAt = withdrawnAtOf(property)

    // 複製由来の判定は cloned_at に統一（ゲート/未確認判定と同列。cloned_from は FK が
    // ON DELETE SET NULL で複製元削除時に NULL 化するため由来記録専用にし、判定には使わない）。
    const clonedAt = (soukatsu?.cloned_at as string | null) ?? null
    const progressSteps = await getEquipmentProgress(supabase, itiranId, id, equipmentNames(soukatsu?.equipment_results), clonedAt, [
        record.updated_at, soukatsu?.updated_at, property?.updated_at, process.env.VERCEL_GIT_COMMIT_SHA,
    ])

    // ★確定の状態を読めないときは、足す・外すを出さない（確定した設備に「外す」が出てしまう）
    //   総括表を読めないときも出さない（設備があるのに、1 つも無いように見えてしまう）
    let equipment: ReportEquipment | null = null
    if (soukatsu && finalization.available && finalization.equipment) {
        const { unfinalized, addable } = finalization.equipment
        const finalized = finalization.finalized.length > 0
        // ★納品したかは、確定した報告書だけ見る（納品には確定が要る）。総括表の画面と同じ読み方
        const { data: summary } = finalized
            ? await supabase.rpc("get_report_summaries").eq("id", id).maybeSingle()
            : { data: null }
        equipment = {
            rows: ((soukatsu.equipment_results ?? []) as SoukatsuEquipmentItem[]).filter((row) => equipmentNames([row]).length > 0).map((row) => ({
                name: row.name,
                written: row.result === "要改善" || DETAIL_FIELDS.some((field) => !!row[field]),
                settled: finalized && !unfinalized.includes(equipmentCode(row.name)),
            })),
            registered: Array.isArray(property?.equipment_types) ? property.equipment_types.map(String) : [],
            finalized,
            delivered: !!(summary as { delivered_at?: string | null } | null)?.delivered_at,
            addable,
        }
    }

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

            {/* 進み具合・次に押すボタン（上と、いちばん下） */}
            <ItiranProgress soukatsuId={id} itiranId={itiranId} steps={progressSteps} equipment={equipment} clonedAt={clonedAt}>
                <div className="max-w-[210mm] mx-auto">
                    <ItiranPdfPreviewCollapsible data={record} />
                </div>
            </ItiranProgress>

            {/* 下にも、総括表へ戻る・プロット図・点検者一覧の PDF */}
            <div className="max-w-[210mm] mx-auto mt-3 flex flex-wrap items-center justify-between gap-2">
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
    )
}
