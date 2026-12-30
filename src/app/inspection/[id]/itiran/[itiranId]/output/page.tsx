import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import { AlertCircle, AlertTriangle, CheckCircle2, Copy, Lock, MinusCircle } from "lucide-react"
import CombinedPdfButton from "@/components/combined-pdf-button"
import {
    addedAfterFinalize,
    canDownloadPdf,
    FINALIZE_ON_OUTPUT_NOTE,
    finalizeBlockedGateMessage,
    finalizedNoticeText,
    loadFinalizationState,
    needsFinalizeOnOutput,
    pdfGateMessage,
} from "@/lib/finalization"
import FinalizeSoukatsuButton from "@/components/finalize-soukatsu-button"
import DeliverReportButton, { type DeliveryStatus } from "@/components/deliver-report-button"
import StepIndicator from "@/components/step-indicator"
import { INSPECTION_STEPS } from "@/lib/inspection-steps"
import Breadcrumb from "@/components/breadcrumb"
import { PDF_MERGE_CONFIG, formTableToStep } from "@/lib/pdf-merge-config"
import { selectedSteps, buildItiranInputHref, getItiranInputPageTitle } from "@/lib/itiran-input-flow"
import type { ItiranInputStepId } from "@/lib/itiran-input-flow"
import { findBlankJudgmentSections } from "@/lib/blank-judgment-sections"
import { findInspectionTypeMismatches } from "@/lib/inspection-type-consistency"
import WithdrawnMatchNotice from "@/components/withdrawn-match-notice"
import { withdrawnAtOf } from "@/lib/match-withdrawn"
import { checkReportReadiness, readinessBoxTitle } from "@/lib/report-readiness"
import { formatJstDateTime } from "@/lib/date-utils"
import { loadBekkiForms } from "@/lib/bekki-payloads"
import { reportVersion } from "@/lib/report-version"
import { equipmentNames } from "@/lib/soukatsu-equipment"
import OutputFreshness from "@/components/output-freshness"
import ReportReadinessBox from "@/components/report-readiness-box"

const NotFinalizedYet = () => (
    <div role="note" className="space-y-3 text-sm text-teal-900">
        <p className="flex items-center gap-2 font-semibold">
            <Lock className="w-4 h-4 shrink-0" />
            まだ確定していません
        </p>
        <p>{FINALIZE_ON_OUTPUT_NOTE}</p>
    </div>
)

export default async function OutputPage({
    params,
}: {
    params: Promise<{ id: string; itiranId: string }>
}) {
    const supabase = await createClient()
    const { id, itiranId } = await params

    const { data: soukatsu } = await supabase
        .from("inspection_soukatsu")
        .select("*")
        .eq("id", id)
        .single()
    if (!soukatsu) return notFound()

    // ★PDFゲート。確定の仕組みが使えないとき（未適用・判定失敗）は素通りさせる
    //   ＝ canDownloadPdf が fail-open。ここで止めると本番のPDF出力が止まる。
    // ★総括表のあとに読む。先に読むと、その間に直された分が、金額にだけ入らない
    const finalization = await loadFinalizationState(supabase, id)
    const finalizedNotice = finalizedNoticeText(finalization, formatJstDateTime)

    const { data: itiran } = await supabase
        .from("inspection_itiran")
        .select("*")
        .eq("id", itiranId)
        .single()
    if (!itiran) return notFound()

    const { data: property } = soukatsu.property_id
        ? await supabase.from("properties").select("fire_manager_name, source_match_id, withdrawn_at").eq("id", soukatsu.property_id).single()
        : { data: null as { fire_manager_name: string | null; source_match_id: string | null; withdrawn_at: string | null } | null }

    // マッチング由来（納品先オーナーが居る）物件のみ納品可能。source_match_id で判定する。
    // 納品状態は inspection.get_match_deliveries RPC で取得する（点検クライアントは
    // schema=inspection 固定で public.report_deliveries を直接 select できないため）。
    const sourceMatchId =
        (property as { source_match_id?: string | null } | null)?.source_match_id ?? null
    // ★成約が取り消された物件は納品できない（deliver_report が INT3b で止める）。押せば落ちるボタンは出さず、知らせに替える（総点検 B3）
    const withdrawnAt = withdrawnAtOf(property)
    let deliveryStatus: DeliveryStatus | null = null
    if (sourceMatchId && !withdrawnAt) {
        const { data: ds } = await supabase.rpc("get_match_deliveries", { p_match_id: sourceMatchId })
        deliveryStatus = (ds as DeliveryStatus | null) ?? null
    }

    // 複製由来か・未確認様式（★判定は unconfirmed_cloned_forms RPC 1箇所に集約＝ハブ/ゲートと一致）。
    // 複製由来の判定は cloned_at に統一（deliver_report ゲートと同列）。cloned_from_soukatsu_id は
    // FK が ON DELETE SET NULL で複製元削除時に NULL 化する＝由来の記録専用にし、判定には使わない。
    const isCloneReport = !!(soukatsu as { cloned_at?: string | null }).cloned_at
    const clonedAt = (soukatsu as { cloned_at?: string | null }).cloned_at ?? null
    const cloneConfirmedAt = (soukatsu as { clone_confirmed_at?: string | null }).clone_confirmed_at ?? null
    const clonePropertyId = (soukatsu as { property_id?: string | null }).property_id ?? null
    let unconfirmedForms: { table: string; title: string; href: string }[] = []
    if (clonedAt) {
        const { data: uc } = await supabase.rpc("unconfirmed_cloned_forms", {
            p_itiran_id: itiranId,
            p_cloned_at: clonedAt,
        })
        unconfirmedForms = ((uc as string[] | null) ?? [])
            .map((table) => {
                const step = formTableToStep(table)
                return step
                    ? { table, title: getItiranInputPageTitle(step), href: buildItiranInputHref(step, id, itiranId) }
                    : null
            })
            .filter((x): x is { table: string; title: string; href: string } => x !== null)
    }

    const equipmentTypes = equipmentNames(soukatsu.equipment_results)
    const applicableSteps = selectedSteps(equipmentTypes)
    const applicableStepIds = applicableSteps.map((s) => s.id)

    // 点検票（別記）の保存内容を様式ごとに読む（総括表の確認の画面と同じ読み方・src/lib/bekki-payloads.ts）
    const { payloads: bekkiPayloads, savedAt, unread } = await loadBekkiForms(supabase, itiranId, applicableStepIds)

    // ★PDF・納品・確定を押したときに、この画面の中身が古くなっていないかを見る
    const version = reportVersion({
        soukatsu,
        itiran,
        property,
        forms: savedAt,
        deliveries: deliveryStatus?.deliveries,
        finalized: finalization.available ? finalization.finalized : null,
    })

    // ★出力前の不備チェック（src/lib/report-readiness.ts・2026-10-19 打合せ #101）。
    //   総括表の必須・点検者1の氏名と資格・別記の「否」の不良内容・未入力の様式・総括表の判定と別記の「否」。★止めない（PDF・納品はそのまま）
    const readiness = checkReportReadiness({ soukatsu, itiran, bekkiPayloads, stepIds: applicableStepIds })
    const flagged = new Set([...readiness.missing, ...readiness.warnings].map((r) => r.id))
    // ★確定のボタンをこの画面に置くとき（未確定）は「確定前の確認」。一覧の注記も箱の見出しと同じ言葉にする（定期テスト 25）
    const readinessMode = needsFinalizeOnOutput(finalization) ? "finalize" : "review"
    const readinessTitle = readinessBoxTitle(readinessMode)

    // ★attention … 出せるが、出力前の確認に指摘がある（以前は報告書（様式第１）が中身に関係なくいつも準備済みに見えた）
    const pdfList = [
        { label: "報告書（様式第１）", ready: true, attention: readiness.missing.length > 0 || flagged.has("report_date"), urgent: flagged.has("report_date") },
        { label: "総括表", ready: true, attention: readiness.missing.length > 0 || flagged.has("soukatsu_bad_detail") || flagged.has("soukatsu_judgment") || flagged.has("soukatsu_judgment_reverse") },
        // ★電話番号（2026-10-20・録音 102）も。点検者 1 の氏名・資格・電話番号は赤で目立たせる
        { label: "点検者一覧表", ready: true, attention: flagged.has("inspector1_name") || flagged.has("inspector1_license") || flagged.has("inspector1_phone"), urgent: flagged.has("inspector1_name") || flagged.has("inspector1_license") || flagged.has("inspector1_phone") },
        // ★綴じる順（様式番号の順・src/lib/build-merged-report.ts と同じ）に並べる。
        //   以前は入力の順（1→12〜22→2〜11）のままで、一覧と実際の PDF の順が違っていた（2026-10-20 の本番の通しチェック）。
        //   ★入力の順も様式番号の順にした（2026-11-08）が、綴じる順に合わせる並べ替えはここに残す（入力の順に頼らない）
        ...[...applicableSteps].sort((a, b) => PDF_MERGE_CONFIG[a.id].formNo - PDF_MERGE_CONFIG[b.id].formNo).map((step) => ({
            label: step.title,
            ready: !!bekkiPayloads[step.id],
            attention: flagged.has(`bekki_bad_content:${step.id}`) || flagged.has(`bekki_good_with_bad:${step.id}`),
        })),
    ]
    // ★判定が 1 つも無い表（その1 だけ入れて続きが空など・src/lib/blank-judgment-sections.ts）。止めずに知らせる
    const blankSections = findBlankJudgmentSections(bekkiPayloads, applicableStepIds).map((b) => ({
        ...b,
        href: applicableStepIds.includes(b.stepId as ItiranInputStepId)
            ? buildItiranInputHref(b.stepId as ItiranInputStepId, id, itiranId)
            : null,
    }))

    // ★総括表と別記で点検種別の○が違う別記（別記を開いたあとで総括表の種別を変えた・複製した）。止めずに知らせる
    const typeMismatches = findInspectionTypeMismatches(soukatsu.inspection_type, bekkiPayloads, applicableStepIds).map((m) => ({
        ...m,
        href: applicableStepIds.includes(m.stepId as ItiranInputStepId)
            ? buildItiranInputHref(m.stepId as ItiranInputStepId, id, itiranId)
            : null,
    }))

    // ★確定したあとに足して、まだ確定していない設備
    const added = addedAfterFinalize(finalization)
    const deliveredThis = !!deliveryStatus?.deliveries?.some((d) => !d.superseded_at && d.inspection_type === soukatsu.inspection_type)

    // Sanitize data to avoid structured clone issues with server→client serialization
    const sanitizedSoukatsu = JSON.parse(JSON.stringify(soukatsu))
    const sanitizedItiran = JSON.parse(JSON.stringify(itiran))
    // 総括表(別記様式第2)の右ヘッダ: 防火管理者欄=物件の防火管理者名、点検実施責任者欄=点検者1の氏名。
    sanitizedSoukatsu.fire_manager = property?.fire_manager_name ?? ""
    sanitizedSoukatsu.inspector_responsible = (itiran.inspector1 as { name?: string } | null)?.name ?? ""
    const sanitizedBekkiPayloads = JSON.parse(JSON.stringify(bekkiPayloads))

    return (
        <div data-report-page className="min-h-screen bg-canvas p-4 md:p-8">
            <OutputFreshness itiranId={itiranId} savedAt={savedAt} unread={unread.length > 0} list={`/inspection/${id}/itiran/${itiranId}`} />
            <div className="max-w-3xl mx-auto space-y-6">
                <Breadcrumb items={[
                    { label: "点検", href: "/inspection" },
                    { label: "総括表", href: `/inspection/${id}` },
                    { label: "点検票の入力", href: `/inspection/${id}/itiran/${itiranId}` },
                    { label: "結果出力" },
                ]} />
                <StepIndicator steps={[...INSPECTION_STEPS]} currentStep={4} />
                {/* ★戻る先を見える所に（2026-10-21）。以前はパンくずの「別記」だけだった */}
                <Link href={`/inspection/${id}/itiran/${itiranId}`} className="inline-flex min-h-11 items-center text-sm text-brand-600 hover:underline">
                    &larr; 点検票の一覧に戻る
                </Link>

                <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
                    <h1 className="text-xl font-bold">結果出力</h1>
                    <p className="lead-note">
                        ここで、確定・PDF の一括出力・納品をします。下の PDF を 1 つに綴じて出力します。
                    </p>

                    {/* 複製バッジ＋未確認様式一覧（納品ゲートの案内。最終確認チェックは納品セクション内） */}
                    {isCloneReport && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2">
                            <p className="text-sm font-semibold text-amber-800">この報告書は前回から複製されています</p>
                            {unconfirmedForms.length > 0 ? (
                                <div className="text-sm text-amber-700">
                                    <p>未確認の様式（開いて保存すると確認済みになります）:</p>
                                    <ul className="mt-1 list-disc pl-5 space-y-1">
                                        {unconfirmedForms.map((u) => (
                                            <li key={u.table}>
                                                <Link href={u.href} className="text-amber-800 underline hover:text-amber-900">
                                                    {u.title}
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : (
                                <p className="text-sm text-amber-700">全ての様式を確認しました。納品セクションで最終確認のうえ納品してください。</p>
                            )}
                        </div>
                    )}

                    <div className="space-y-2">
                        {pdfList.map((item, idx) => (
                            <div key={idx} className="flex items-start gap-2 text-sm">
                                {!item.ready ? (
                                    <MinusCircle className="mt-0.5 w-4 h-4 text-slate-400 shrink-0" />
                                ) : "urgent" in item && item.urgent ? (
                                    // ★足りない項目（点検者 1 の氏名・資格・電話番号／報告年月日）は赤い印を点滅させる（2026-10-20・録音 102）
                                    <AlertCircle className="mt-0.5 w-4 h-4 text-red-600 shrink-0 motion-safe:animate-pulse" />
                                ) : item.attention ? (
                                    <AlertTriangle className="mt-0.5 w-4 h-4 text-amber-600 shrink-0" />
                                ) : (
                                    <CheckCircle2 className="mt-0.5 w-4 h-4 text-emerald-600 shrink-0" />
                                )}
                                {/* ★名前は途中で折らない（375px 幅で「総括／表」と折れていた・定期テスト 25）。
                                    注記は名前のあとに続け、入らなければ次の行へ回す。長い様式名は「（別記様式…）」の前で折れる */}
                                <span className="min-w-0">
                                    <span className={`break-keep wrap-anywhere ${item.ready ? "" : "text-slate-400"}`}>{item.label}</span>
                                    {item.ready && item.attention && (
                                        <span className={`ml-1 inline-block ${"urgent" in item && item.urgent ? "text-xs font-semibold text-red-700" : "text-xs text-amber-700"}`}>
                                            {"urgent" in item && item.urgent ? `（足りない項目があります。下の「${readinessTitle}」を見てください）` : `（下の「${readinessTitle}」を見てください）`}
                                        </span>
                                    )}
                                </span>
                            </div>
                        ))}
                    </div>

                    {/* ★未入力の様式の知らせ（以前の「※ 未入力の様式があります」）もこの中に入れた。様式ごとに開くリンクが付く */}
                    {/* ★確定のボタンをこの画面に置くとき（未確定）は、総括表の画面と同じ「確定前の確認」の言い方にする */}
                    <ReportReadinessBox
                        readiness={readiness}
                        ctx={{ soukatsuId: id, itiranId }}
                        mode={needsFinalizeOnOutput(finalization) ? "finalize" : "review"}
                    />

                    {blankSections.length > 0 && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2 text-sm text-amber-800">
                            <p className="font-semibold">判定が 1 つも入っていない表があります（入れ忘れではありませんか）</p>
                            <ul className="list-disc pl-5 space-y-1">
                                {blankSections.map((b) => (
                                    <li key={b.stepId}>
                                        {b.href ? (
                                            <Link href={b.href} className="underline hover:text-amber-900">{b.form}</Link>
                                        ) : (
                                            b.form
                                        )}
                                        ：{b.sections.join("・")}
                                    </li>
                                ))}
                            </ul>
                            <p className="text-xs text-amber-700">
                                「この表の空欄を良にする」は、その表だけに効きます。設備が無いなどで空欄が正しい場合は、このままで構いません。
                            </p>
                        </div>
                    )}

                    {typeMismatches.length > 0 && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2 text-sm text-amber-800">
                            <p className="font-semibold">点検種別が総括表と違う別記があります</p>
                            <ul className="list-disc pl-5 space-y-1">
                                {typeMismatches.map((m) => (
                                    <li key={m.stepId}>
                                        {m.href ? (
                                            <Link href={m.href} className="underline hover:text-amber-900">{m.form}</Link>
                                        ) : (
                                            m.form
                                        )}
                                        ：別記は「{m.bekki}」、総括表は「{m.soukatsu}」に○
                                    </li>
                                ))}
                            </ul>
                            <p className="text-xs text-amber-700">
                                別記を開いたあとで総括表の種別を変えたときや、前回の報告書を複製したときに起きます。別記の入力画面の「点検種別」を直して保存してください。
                            </p>
                        </div>
                    )}

                    {/* ★確定していないときは、ここで確定できる（2026-10-19 の通しチェック D・src/lib/finalization.ts）。
                        ★総括表の画面と同じ部品（押すと金額の確認 → 確定 → 画面を読み直すと PDF・納品が押せる）。
                        ★いま見てほしい所なので角のある四角で囲む（録音 101） */}
                    {/* ★確定したあとに足した設備の分（added）は、部品のほうの箱で出す（2026-12-30）。済むまで PDF と納品は待ってもらう */}
                    {needsFinalizeOnOutput(finalization) && (
                        <div className={added.length > 0 ? undefined : "rounded-none border-[3px] border-teal-600 bg-teal-50 p-4 space-y-3"}>
                            {added.length === 0 && <NotFinalizedYet />}
                            <FinalizeSoukatsuButton
                                soukatsuId={id}
                                preview={finalization.preview}
                                finalized={finalization.finalized}
                                added={added}
                                delivered={deliveredThis}
                                blockedSince={finalization.blockedSince}
                                notContracted={finalization.notContracted}
                                identityChanged={finalization.identityChanged}
                                missingRequired={readiness.missing.map((m) => m.label)}
                                itiranId={itiranId}
                                version={version}
                            />
                        </div>
                    )}

                    {/* ★確定したあとは「確定済み」と最終確定の日時を出す（定期テスト第11回の 80）。
                        以前は「まだ確定していません」の箱が消えるだけで、確定できたかが分からなかった */}
                    {finalizedNotice && (
                        <p role="status" className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm leading-relaxed text-emerald-900">
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{finalizedNotice}</span>
                        </p>
                    )}

                    {/* ★確定できない（業者登録の承認前・解約日を迎えた など）ときは、押す前に理由を出す。
                        以前は押せるように見えて、理由は押したあとにしか出なかった（2026-10-20 の本番の通しチェック） */}
                    {!canDownloadPdf(finalization) && !needsFinalizeOnOutput(finalization) && (
                        <p id="pdf-gate-note" role="note" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{pdfGateMessage(finalization)}</span>
                        </p>
                    )}

                    <div className="pt-2">
                        <CombinedPdfButton
                            canDownload={canDownloadPdf(finalization)}
                            gateMessage={pdfGateMessage(finalization)}
                            gateNoteId={!canDownloadPdf(finalization) && !needsFinalizeOnOutput(finalization) ? "pdf-gate-note" : undefined}
                            soukatsuData={sanitizedSoukatsu}
                            itiranData={sanitizedItiran}
                            bekkiPayloads={sanitizedBekkiPayloads}
                            applicableStepIds={applicableStepIds}
                            buildingName={soukatsu.building_name}
                            equipmentTypes={equipmentTypes}
                            soukatsuId={id}
                            itiranId={itiranId}
                            version={version}
                        />
                    </div>

                    <WithdrawnMatchNotice withdrawnAt={withdrawnAt} />
                    {sourceMatchId && !withdrawnAt && (
                        <DeliverReportButton
                            canDeliver={canDownloadPdf(finalization)}
                            gateMessage={finalizeBlockedGateMessage(finalization)}
                            soukatsuData={sanitizedSoukatsu}
                            itiranData={sanitizedItiran}
                            bekkiPayloads={sanitizedBekkiPayloads}
                            applicableStepIds={applicableStepIds}
                            buildingName={soukatsu.building_name}
                            equipmentTypes={equipmentTypes}
                            matchId={sourceMatchId}
                            soukatsuId={id}
                            itiranId={itiranId}
                            version={version}
                            inspectionType={soukatsu.inspection_type as string}
                            inspectionDate={soukatsu.inspection_date as string}
                            status={deliveryStatus}
                            cloneMeta={
                                clonedAt
                                    ? {
                                          soukatsuId: id,
                                          clonedAt,
                                          cloneConfirmedAt,
                                          unconfirmedCount: unconfirmedForms.length,
                                      }
                                    : null
                            }
                        />
                    )}

                    {/* この報告書を複製（itiran を明示的に渡す＝事故の2本目でなくこの報告書を確実に複製）。
                        property_id が null（物件未紐付け）の報告書では新規作成に propertyId が要るため出さない。 */}
                    {clonePropertyId && (
                        <div className="pt-2 border-t border-slate-100">
                            <Link
                                href={`/inspection/new?propertyId=${clonePropertyId}&copyFrom=${id}&sourceItiran=${itiranId}`}
                                className="inline-flex min-h-11 items-center gap-2 text-sm text-teal-700 hover:text-teal-900 hover:underline"
                            >
                                <Copy className="w-4 h-4" />
                                この報告書を複製して次回点検を作成
                            </Link>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
