import { getAuthenticatedClient } from "@/lib/supabase/auth-server"
import { notFound } from "next/navigation"
import Link from "next/link"
import {
    AlertTriangle,
    ArrowRight,
    Building2,
    Calendar,
    CheckCircle2,
    ClipboardCheck,
    Copy,
    FireExtinguisher,
    LayoutGrid,
    MapPin,
    Pencil,
    Plus,
    User,
} from "lucide-react"
import type { Property } from "@/types/database"
import Breadcrumb from "@/components/breadcrumb"
import DeleteProperty from "@/components/delete-property"
import MapLink from "@/components/map-link"
import WithdrawnMatchNotice from "@/components/withdrawn-match-notice"
import { isFromActiveMatch, withdrawnAtOf, type MatchLink } from "@/lib/match-withdrawn"
import { loadItiranIds, resumeTarget } from "@/lib/report-resume"
import NextInspectionBand from "@/components/next-inspection-band"
import PropertyLocationCard from "@/components/property-location-card"
import { locationOf } from "@/lib/property-location"
import { manualRecordOf, nextInspection, type InspectionRecord } from "@/lib/next-inspection"
import LastInspectionPicker from "@/components/last-inspection-picker"
import {
    FLOOR_AREA_MISSING_NOTE,
    FLOOR_AREA_MISSING_TITLE,
    NOTIFIER_MISSING_NOTE,
    NOTIFIER_MISSING_TITLE,
    hasNotifierName,
    needsFloorAreaNotice,
    needsNotifierNotice,
} from "@/lib/property-notices"

export default async function PropertyDetailPage({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    const { supabase } = await getAuthenticatedClient()
    const { id } = await params

    const { data: property } = await supabase
        .from("properties")
        .select("*")
        .eq("id", id)
        .single()

    if (!property) return notFound()

    const p = property as Property
    // ★成約が取り消された物件（納品できない・総点検 B3）。select("*") なので列は来ている（型に無いだけ）
    const withdrawnAt = withdrawnAtOf(property as MatchLink)

    // 点検履歴を取得
    const { data: inspections } = await supabase
        .from("inspection_soukatsu")
        .select("id, inspection_date, inspection_type, overall_judgment, total_floor_area, created_at")
        .eq("property_id", id)
        .order("inspection_date", { ascending: false })

    const history = inspections ?? []
    // ★知らせ（src/lib/property-notices.ts）。延べ面積は、いちばん新しい総括表に入っていれば出さない
    const latestArea = history.length > 0 ? { total_floor_area: history[0].total_floor_area as number | string | null } : null
    const showFloorAreaNotice = needsFloorAreaNotice(p, latestArea)
    const showNotifierNotice = needsNotifierNotice(p)

    // ★次の点検（総括表＋月だけ選んだ前回の点検）
    const manual = manualRecordOf(p)
    const next = nextInspection([...(history as InspectionRecord[]), ...(manual ? [manual] : [])])

    // ★見取り図（地図などの改善 6）。表がまだ無い（DB を当てる前）ときは 0 として出す
    const { data: planRows } = await supabase.from("floor_plans").select("id").eq("property_id", id)
    const planIds = ((planRows ?? []) as { id: string }[]).map((r) => r.id)
    const { count: pinCount } = planIds.length
        ? await supabase.from("floor_plan_pins").select("id", { count: "exact", head: true }).in("floor_plan_id", planIds)
        : { count: 0 }
    const latestInspectionId = history.length > 0 ? history[0].id : null
    // ★点検履歴は、総括表の確認画面ではなく「続き」へ（点検者一覧表があれば点検票の一覧・src/lib/report-resume.ts）
    const itiranIds = await loadItiranIds(supabase, history.map((h) => h.id as string))
    // ★消火器の台帳（2026-10-30）は消火器のある物件だけ（設置設備が空の物件は分からないので出す）
    const equipment = p.equipment_types ?? []
    const showExtinguishers = equipment.length === 0 || equipment.includes("消火器")
    // ★入口に本数を出す（見取り図の入口と同じ形・2026-11-11）。表がまだ無い（DB を当てる前）ときは 0
    const { data: extRows } = showExtinguishers
        ? await supabase.from("extinguisher_groups").select("quantity").eq("property_id", id)
        : { data: [] }
    const extTotal = ((extRows ?? []) as { quantity: number }[]).reduce((s, r) => s + (r.quantity ?? 0), 0)

    return (
        <main className="min-h-screen bg-canvas py-4 md:py-10">
            <div className="max-w-4xl mx-auto px-4 space-y-6">
                <Breadcrumb items={[
                    { label: "物件一覧", href: "/properties" },
                    { label: p.building_name },
                ]} />
                <WithdrawnMatchNotice withdrawnAt={withdrawnAt} />
                {/* ヘッダー */}
                <div>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                        <div className="min-w-0">
                            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
                                <Building2 className="w-6 h-6 sm:w-7 sm:h-7 text-brand-600 shrink-0" />
                                <span className="truncate">{p.building_name}</span>
                            </h1>
                            <div className="mt-2 space-y-1 text-sm text-slate-500">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">{p.building_address}</span>
                                    {/* ★Google マップ（2026-09-22）。住所は本人の物件のもの */}
                                    <MapLink prefecture={null} municipality={null} address={p.building_address} lat={p.location_lat} lng={p.location_lng} className="shrink-0" />
                                </div>
                                {/* ★届出者が空なら行ごと出さない（以前はアイコンだけの空の行・下の知らせで入れてもらう） */}
                                {hasNotifierName(p) && (
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <User className="w-3.5 h-3.5 shrink-0" />
                                        <span className="truncate">{p.notifier_name}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="flex gap-2 shrink-0 w-full sm:w-auto">
                            <Link
                                href={`/properties/${id}/edit`}
                                className="flex-1 sm:flex-none inline-flex min-h-11 items-center justify-center gap-1.5 px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
                            >
                                <Pencil className="w-4 h-4" />
                                編集
                            </Link>
                            <Link
                                href={`/properties/new?copyFrom=${id}`}
                                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
                            >
                                <Copy className="w-4 h-4" />
                                複製
                            </Link>
                        </div>
                    </div>
                </div>

                {/* ★次の点検まであと○日（地図などの改善 7）。総括表の点検日から。
                     総括表がまだ無い・月だけ選んだ記録が前回のときは「前回の点検を選ぶ／直す」をボタンで */}
                <div id="next-inspection" className="scroll-mt-4 space-y-2">
                    <NextInspectionBand next={next} size="lg" />
                    {(history.length === 0 || next?.approx) && (
                        <LastInspectionPicker
                            propertyId={id}
                            current={p.last_inspection_month && p.last_inspection_kind ? { month: p.last_inspection_month, kind: p.last_inspection_kind } : null}
                        />
                    )}
                </div>

                {/* ★次にやること（点検を始める・作りかけの続き）を物件情報より上に（2026-10-21・次に進む方法の洗い出し）。
                     以前は物件情報の下（iPhone で 2 画面目）にあり、上には「編集」「複製」しか見えなかった */}
                <div className="space-y-3">
                    {history.length > 0 && (() => {
                        const t = resumeTarget(history[0].id as string, itiranIds.get(history[0].id as string))
                        return (
                            <Link
                                href={t.href}
                                className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800 transition-colors hover:bg-brand-100"
                            >
                                <span className="min-w-0">
                                    <span className="block font-semibold">いちばん新しい報告書（点検日 {history[0].inspection_date ?? "未入力"}）</span>
                                    <span className="block text-xs text-brand-700">{t.stage}</span>
                                </span>
                                <span className="inline-flex shrink-0 items-center gap-1 font-medium">
                                    {t.action}
                                    <ArrowRight className="h-4 w-4" />
                                </span>
                            </Link>
                        )
                    })()}
                    {/* ★延べ面積が空のまま報告書を作ると、最後の「確定」で初めて止まっていた（2026-11-11 の打ち合わせ）。
                          マッチングで延床面積を「範囲」で選んだ物件は空で入るので、点検を始める前に知らせる。
                          ★物件にも、いちばん新しい総括表にも無いときだけ（2026-11-12: 総括表に入れても消えなかった） */}
                    {showFloorAreaNotice && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <p>
                                <span className="font-bold">{FLOOR_AREA_MISSING_TITLE}</span>
                                {FLOOR_AREA_MISSING_NOTE}
                                <Link href={`/properties/${id}/edit`} className="ml-1 inline-flex min-h-11 items-center font-bold underline underline-offset-2">
                                    物件を直す
                                </Link>
                            </p>
                        </div>
                    )}
                    {/* ★届出者（2026-11-12 の 3 つの立場のデモ）。成約から作った物件は空で入り、総括表を作るたびに手で入れていた。
                          物件に入れておけば次の総括表から自動で入る（src/components/soukatsu-form.tsx） */}
                    {showNotifierNotice && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <p>
                                <span className="font-bold">{NOTIFIER_MISSING_TITLE}</span>
                                {NOTIFIER_MISSING_NOTE}
                                <Link href={`/properties/${id}/edit`} className="ml-1 inline-flex min-h-11 items-center font-bold underline underline-offset-2">
                                    物件を直す
                                </Link>
                            </p>
                        </div>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        <Link
                            href={`/inspection/new?propertyId=${id}`}
                            className="inline-flex min-h-11 items-center justify-center gap-2 px-5 py-2.5 bg-cta-600 hover:bg-cta-700 text-white font-bold rounded-lg transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            新しい点検を始める
                        </Link>
                        {latestInspectionId && (
                            <Link
                                href={`/inspection/new?propertyId=${id}&copyFrom=${latestInspectionId}`}
                                className="inline-flex min-h-11 items-center justify-center gap-2 px-5 py-2.5 border border-brand-300 bg-white hover:bg-brand-50 text-brand-700 font-medium rounded-lg transition-colors"
                            >
                                <Copy className="w-4 h-4" />
                                前回の点検からコピーして始める
                            </Link>
                        )}
                    </div>
                </div>

                {/* ★現場の位置（地図などの改善 3）。いまここ・地図で選ぶ・ナビ */}
                <PropertyLocationCard propertyId={id} address={p.building_address ?? ""} location={locationOf(p)} />

                {/* ★見取り図（地図などの改善 6）。階ごとの図に設備の印 */}
                <Link
                    href={`/properties/${id}/floor-plans`}
                    className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 transition-colors hover:bg-slate-50 sm:px-6"
                >
                    <span className="flex min-w-0 items-center gap-3">
                        <LayoutGrid className="h-6 w-6 shrink-0 text-brand-600" aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block text-lg font-bold text-slate-800">消防設備プロット図</span>
                            <span className="block text-sm text-slate-500">
                                {planIds.length > 0 ? `${planIds.length} 階・印 ${pinCount ?? 0} 個` : "まだありません（図を撮って設備を置く）"}
                            </span>
                        </span>
                    </span>
                    <ArrowRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>

                {/* ★消火器の台帳（2026-10-30・入口は見取り図と並べて同じ大きさに 2026-11-11） */}
                {showExtinguishers && (
                    <Link
                        href={`/properties/${id}/extinguishers`}
                        className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 transition-colors hover:bg-slate-50 sm:px-6"
                    >
                        <span className="flex min-w-0 items-center gap-3">
                            <FireExtinguisher className="h-6 w-6 shrink-0 text-brand-600" aria-hidden="true" />
                            <span className="min-w-0">
                                <span className="block text-lg font-bold text-slate-800">消火器の台帳</span>
                                <span className="block text-sm text-slate-500">
                                    {extTotal > 0 ? `${extTotal} 本・耐圧と交換の年を出す` : "まだありません（製造年と本数を入れる）"}
                                </span>
                            </span>
                        </span>
                        <ArrowRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                    </Link>
                )}

                {/* 物件情報 */}
                <div className="bg-white rounded-xl border border-slate-200 p-6">
                    <h2 className="text-lg font-bold text-slate-800 mb-4">物件情報</h2>
                    <div className="grid md:grid-cols-2 gap-4 text-sm">
                        <div>
                            <span className="text-slate-500">用途</span>
                            <p className="font-medium text-slate-900">{p.building_usage || "—"}</p>
                        </div>
                        <div>
                            <span className="text-slate-500">構造</span>
                            <p className="font-medium text-slate-900">{p.building_structure || "—"}</p>
                        </div>
                        <div>
                            <span className="text-slate-500">階数</span>
                            <p className="font-medium text-slate-900">
                                {p.floor_above ? `地上${p.floor_above}階` : ""}
                                {p.floor_above && p.floor_below ? "・" : ""}
                                {p.floor_below ? `地下${p.floor_below}階` : ""}
                                {!p.floor_above && !p.floor_below ? "—" : ""}
                            </p>
                        </div>
                        <div>
                            <span className="text-slate-500">延べ面積</span>
                            <p className="font-medium text-slate-900">
                                {p.total_floor_area ? `${p.total_floor_area} m²` : "—"}
                            </p>
                        </div>
                    </div>
                    <div className="mt-4">
                        <span className="text-sm text-slate-500">設置設備</span>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                            {(p.equipment_types ?? []).map((eq) => (
                                <span
                                    key={eq}
                                    className="inline-block px-2 py-0.5 bg-brand-50 text-brand-700 text-xs rounded-full font-medium"
                                >
                                    {eq}
                                </span>
                            ))}
                        </div>
                    </div>
                </div>

                {/* 点検履歴 */}
                <div className="bg-white rounded-xl border border-slate-200 p-6">
                    <h2 className="text-lg font-bold text-slate-800 mb-4">
                        点検履歴
                        {history.length > 0 && (
                            <span className="text-sm font-normal text-slate-400 ml-2">
                                {history.length}件
                            </span>
                        )}
                    </h2>

                    {history.length === 0 ? (
                        <div className="text-center py-8">
                            <ClipboardCheck className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                            <p className="text-slate-400 text-sm">まだ点検記録がありません。</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {history.map((inspection) => (
                                <Link
                                    key={inspection.id}
                                    href={resumeTarget(inspection.id as string, itiranIds.get(inspection.id as string)).href}
                                    className="flex items-center justify-between gap-4 p-4 rounded-lg border border-slate-100 hover:bg-slate-50 transition-colors"
                                >
                                    <div className="flex items-center gap-3">
                                        <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                                        <div>
                                            <p className="text-sm font-medium text-slate-800">
                                                {inspection.inspection_date}
                                            </p>
                                            <p className="text-xs text-slate-500">
                                                {inspection.inspection_type}
                                            </p>
                                        </div>
                                    </div>
                                    {inspection.overall_judgment && (
                                        <span
                                            className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full ${
                                                inspection.overall_judgment === "適合"
                                                    ? "bg-green-50 text-green-700"
                                                    : "bg-red-50 text-red-700"
                                            }`}
                                        >
                                            {inspection.overall_judgment === "適合"
                                                ? <CheckCircle2 className="w-3.5 h-3.5" />
                                                : <AlertTriangle className="w-3.5 h-3.5" />
                                            }
                                            {inspection.overall_judgment}
                                        </span>
                                    )}
                                </Link>
                            ))}
                        </div>
                    )}
                </div>

                {/* ★消す枠はいちばん下（点検を始める・編集と取り違えない） */}
                <DeleteProperty propertyId={id} propertyName={p.building_name} fromActiveMatch={isFromActiveMatch(property as MatchLink)} />
            </div>
        </main>
    )
}
