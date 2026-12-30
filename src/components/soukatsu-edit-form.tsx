"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { supabase } from "@/lib/supabase"
import { Button } from "@/components/ui/button"
import { ACTION_BUTTON } from "@/lib/action-button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import MoreInfo from "@/components/more-info"
import { SOUKATSU_NOT_PRINTED_DETAIL, SOUKATSU_NOT_PRINTED_NOTE } from "@/lib/soukatsu-not-printed"
import { UsageSelect } from "@/components/usage-select"
import { FloorSelect } from "@/components/floor-select"
import { Textarea } from "@/components/ui/textarea"
import { Loader2, AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import { friendlyError } from "@/lib/error-messages"
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes"
import { toDateInputValue } from "@/lib/date-utils"
import {
    EDITABLE_EQUIPMENT_RESULTS,
    isEditableEquipmentResult,
    mergeEquipmentDetails,
    type DetailField,
    type SoukatsuEquipmentItem,
    type SoukatsuEquipmentResult,
} from "@/lib/soukatsu-equipment"
import { EquipmentDetailInputs, EquipmentResultButtons, WitnessFillAll } from "@/components/soukatsu-equipment-details"
import { SoukatsuCoverInputs } from "@/components/soukatsu-cover-inputs"
import { coverFieldsForSave } from "@/lib/soukatsu-cover"
import { EDIT_AFTER_FINALIZE_NOTICE } from "@/lib/finalization"
import { writeOnLatest } from "@/lib/write-on-latest"

// 編集対象の soukatsu 行（必要な列を緩く受ける）。プリフィル元＝この soukatsu 自身。
type SoukatsuRow = Record<string, unknown> & { id: string }

interface SoukatsuEditFormProps {
    soukatsu: SoukatsuRow
    isDelivered?: boolean
    /** 確定済みか（K2: 建物名・点検日・点検種別を変えると確定し直しになる） */
    isFinalized?: boolean
}

const str = (v: unknown) => (v == null ? "" : String(v))

// ★作成フォーム(soukatsu-form)と「同一の制約」で幹を編集する目的特化フォーム。
//   - 制約(必須/選択肢/型)は作成フォームと揃える（片方だけ緩いと編集経由でしか作れない状態を生む）。
//   - equipment_results は「判定（指摘なし⇄要改善）・不良内容・措置内容・立会者」を直せる（#28・判定は 2026-11-09 から）。
//     設備名は触らない。「該当なし」・古い値の行の判定も触らない（lib/soukatsu-equipment.ts の EDITABLE_EQUIPMENT_RESULTS）。
//     ★保存の直前に DB の最新を読み、設備名で突き合わせて判定とこの3つだけを重ねる（mergeEquipmentDetails）
//     ＝既存の点検結果（設備名・行の数・順番）を絶対に消さない。
//     ★判定を変えたときの不良内容・措置内容の出し方・消し方は作成の画面と同じ（同じ部品・cleanEquipmentItem）
//   - update は編集項目「だけ」の部分更新。updated_at は BEFORE UPDATE トリガが自動で立てる。
export default function SoukatsuEditForm({ soukatsu, isDelivered, isFinalized }: SoukatsuEditFormProps) {
    const router = useRouter()
    const { markDirty, markClean } = useUnsavedChanges()
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const [inspectionDate, setInspectionDate] = useState(str(soukatsu.inspection_date))
    const [inspectionType, setInspectionType] = useState(str(soukatsu.inspection_type) || "機器点検")
    const [periodStart, setPeriodStart] = useState(str(soukatsu.inspection_period_start))
    const [periodEnd, setPeriodEnd] = useState(str(soukatsu.inspection_period_end))
    // ★表紙（lib/soukatsu-cover.ts）。確定の元（建物名・点検日・点検種別）ではないので、直しても確定し直しにならない
    const [reportDate, setReportDate] = useState(str(soukatsu.report_date))
    const [fireDepartmentName, setFireDepartmentName] = useState(str(soukatsu.fire_department_name))
    const [notifierAddress, setNotifierAddress] = useState(str(soukatsu.notifier_address))
    const [notifierName, setNotifierName] = useState(str(soukatsu.notifier_name))
    const [notifierPhone, setNotifierPhone] = useState(str(soukatsu.notifier_phone))
    const [buildingAddress, setBuildingAddress] = useState(str(soukatsu.building_address))
    const [buildingName, setBuildingName] = useState(str(soukatsu.building_name))
    const [buildingUsage, setBuildingUsage] = useState(str(soukatsu.building_usage))
    const [buildingStructure, setBuildingStructure] = useState(str(soukatsu.building_structure))
    const [floorAbove, setFloorAbove] = useState(soukatsu.floor_above != null ? String(soukatsu.floor_above) : "")
    const [floorBelow, setFloorBelow] = useState(soukatsu.floor_below != null ? String(soukatsu.floor_below) : "")
    const [totalFloorArea, setTotalFloorArea] = useState(soukatsu.total_floor_area != null ? String(soukatsu.total_floor_area) : "")
    const [overallJudgment, setOverallJudgment] = useState(str(soukatsu.overall_judgment))
    const [notes, setNotes] = useState(str(soukatsu.notes))
    // ★点検結果の行（判定（指摘なし⇄要改善）・不良内容・措置内容・立会者を直す。設備名は表示だけ）
    const [details, setDetails] = useState<SoukatsuEquipmentItem[]>(() =>
        Array.isArray(soukatsu.equipment_results) ? (soukatsu.equipment_results as SoukatsuEquipmentItem[]) : [],
    )
    const updateDetail = (index: number, field: DetailField, value: string) => {
        markDirty()
        setDetails((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)))
    }
    // ★判定を変える（作成画面の updateEquipmentResult と同じ。不良内容・措置内容は消さずに持ち、保存のときに整える）
    const updateResult = (index: number, result: SoukatsuEquipmentResult) => {
        markDirty()
        setDetails((prev) => prev.map((item, i) => (i === index ? { ...item, result } : item)))
    }
    const fillWitness = (name: string) => {
        markDirty()
        setDetails((prev) => prev.map((item) => (item.result === "該当なし" ? item : { ...item, witness: name })))
    }

    useEffect(() => {
        const form = document.querySelector("form")
        if (!form) return
        const handler = () => markDirty()
        form.addEventListener("input", handler)
        return () => form.removeEventListener("input", handler)
    }, [markDirty])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        setError(null)
        try {
            // ★部分更新: 編集項目「だけ」を送る。cloned_* / id / created_at / user_id は
            //   含めない＝複製由来を絶対に上書きしない。updated_at はトリガ任せ。
            const fields = {
                inspection_date: inspectionDate,
                inspection_type: inspectionType,
                inspection_period_start: periodStart || null,
                inspection_period_end: periodEnd || null,
                notifier_address: notifierAddress,
                notifier_name: notifierName,
                notifier_phone: notifierPhone || null,
                building_address: buildingAddress,
                building_name: buildingName,
                building_usage: buildingUsage,
                building_structure: buildingStructure || null,
                floor_above: floorAbove ? parseInt(floorAbove) : null,
                floor_below: floorBelow ? parseInt(floorBelow) : null,
                total_floor_area: totalFloorArea ? parseFloat(totalFloorArea) : null,
                overall_judgment: overallJudgment || null,
                notes: notes || null,
                ...coverFieldsForSave(reportDate, fireDepartmentName),
            }
            // ★点検結果は DB の最新に「判定（指摘なし⇄要改善）・不良内容・措置内容・立会者」だけを重ねる（設備名は DB のまま）。
            //   読めなければ何も書かない。★設備の足し外しは、点検票の一覧の「設備を足す・外す」
            await writeOnLatest(
                async () => {
                    const { data, error: readError } = await supabase
                        .from("inspection_soukatsu")
                        .select("equipment_results, updated_at")
                        .eq("id", soukatsu.id)
                        .single()
                    if (readError) throw readError
                    return data
                },
                async (current) => {
                    const { data, error: updateError } = await supabase
                        .from("inspection_soukatsu")
                        .update({
                            ...fields,
                            ...(details.length > 0 ? { equipment_results: mergeEquipmentDetails(current.equipment_results, details) } : {}),
                        })
                        .eq("id", soukatsu.id)
                        .eq("updated_at", current.updated_at)
                        .select("id")
                    if (updateError) throw updateError
                    return data.length
                },
            )

            markClean()
            toast.success("総括表を更新しました")
            router.push(`/inspection/${soukatsu.id}`)
        } catch (err: unknown) {
            console.error(err)
            const msg = friendlyError(err)
            setError(msg)
            toast.error(msg)
        } finally {
            setLoading(false)
        }
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-8 max-w-4xl mx-auto p-4">
            {error && (
                <div className="bg-red-50 text-red-600 p-4 rounded-md border border-red-200">
                    エラー: {error}
                </div>
            )}

            {/* 納品済み注意（納品済みのときだけ・修正の反映には再納品が要る） */}
            {/* ★確定済みの総括表で建物名などを変えると、別の点検として確定し直し（K2・業務提携規約 第12条3項） */}
            {isFinalized && (
                <div role="note" className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-sm text-amber-800">{EDIT_AFTER_FINALIZE_NOTICE}</div>
                </div>
            )}
            {isDelivered && (
                <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-sm text-amber-800">
                        この報告書はオーナーへ<strong>納品済み</strong>です。修正内容をオーナーに反映するには、保存後に
                        <strong>結果出力から再納品</strong>してください（新しい版として差し替わります）。
                    </div>
                </div>
            )}

            {/* 基本情報 */}
            <Card>
                <CardHeader><CardTitle>点検基本情報</CardTitle></CardHeader>
                <CardContent className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-2 min-w-0">
                        <Label htmlFor="inspectionDate" required>点検年月日</Label>
                        <Input id="inspectionDate" type="date" className="min-w-0" required
                            value={toDateInputValue(inspectionDate)}
                            onChange={(e) => setInspectionDate(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="inspectionType">点検の種別</Label>
                        <div className="flex gap-4 pt-2">
                            {["機器点検", "総合点検"].map((t) => (
                                <label key={t} className="flex items-center gap-2 cursor-pointer">
                                    <input type="radio" name="inspectionType" value={t}
                                        checked={inspectionType === t}
                                        onChange={(e) => setInspectionType(e.target.value)}
                                        className="w-4 h-4 text-brand-600" />
                                    <span>{t}</span>
                                </label>
                            ))}
                        </div>
                    </div>
                    <div className="space-y-2 min-w-0">
                        <Label htmlFor="periodStart">点検期間（開始）</Label>
                        <Input id="periodStart" type="date" className="min-w-0"
                            value={toDateInputValue(periodStart)}
                            onChange={(e) => setPeriodStart(e.target.value)} />
                    </div>
                    <div className="space-y-2 min-w-0">
                        <Label htmlFor="periodEnd">点検期間（終了）</Label>
                        <Input id="periodEnd" type="date" className="min-w-0"
                            value={toDateInputValue(periodEnd)}
                            onChange={(e) => setPeriodEnd(e.target.value)} />
                    </div>
                    <SoukatsuCoverInputs
                        reportDate={reportDate}
                        onReportDateChange={setReportDate}
                        fireDepartmentName={fireDepartmentName}
                        onFireDepartmentNameChange={setFireDepartmentName}
                    />
                </CardContent>
            </Card>

            {/* 届出者情報 */}
            <Card>
                <CardHeader><CardTitle>届出者情報</CardTitle></CardHeader>
                <CardContent className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                        <Label htmlFor="notifierName" required>氏名（名称）</Label>
                        <Input id="notifierName" required value={notifierName}
                            onChange={(e) => setNotifierName(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notifierAddress" required>住所</Label>
                        <Input id="notifierAddress" required value={notifierAddress}
                            onChange={(e) => setNotifierAddress(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notifierPhone">電話番号</Label>
                        <Input id="notifierPhone" type="tel" value={notifierPhone}
                            onChange={(e) => setNotifierPhone(e.target.value)} />
                    </div>
                </CardContent>
            </Card>

            {/* 防火対象物 */}
            <Card>
                <CardHeader><CardTitle>防火対象物</CardTitle></CardHeader>
                <CardContent className="space-y-6">
                    <div className="grid gap-6 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="buildingName" required>名称</Label>
                            <Input id="buildingName" required value={buildingName}
                                onChange={(e) => setBuildingName(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="buildingUsage" required>用途</Label>
                            <UsageSelect id="buildingUsage" required value={buildingUsage} onChange={setBuildingUsage} />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                            <Label htmlFor="buildingAddress" required>所在地</Label>
                            <Input id="buildingAddress" required value={buildingAddress}
                                onChange={(e) => setBuildingAddress(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="buildingStructure">構造</Label>
                            <Input id="buildingStructure" value={buildingStructure}
                                onChange={(e) => setBuildingStructure(e.target.value)} />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="floorAbove">地上階数</Label>
                            <FloorSelect id="floorAbove" min={1} max={80} value={floorAbove} onChange={setFloorAbove} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="floorBelow">地下階数</Label>
                            <FloorSelect id="floorBelow" min={0} max={10} value={floorBelow} onChange={setFloorBelow} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="totalFloorArea">延べ面積 (㎡)</Label>
                            <Input id="totalFloorArea" type="number" inputMode="decimal" min="0" step="0.01"
                                value={totalFloorArea} onChange={(e) => setTotalFloorArea(e.target.value)} />
                            {/* ★空のままだと最後の「確定」で止まる（2026-11-11）。入れる前から知らせる */}
                            {!totalFloorArea && (
                                <p className="text-sm font-medium text-amber-700">確定に必要です。現地で確かめて入れてください。</p>
                            )}
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* 点検結果の判定・不良内容・措置内容・立会者（#28・判定は 2026-11-09 から）。設備名は作成画面で決めたまま */}
            {details.length > 0 && (
                // ★id は確定前の確認（report-readiness・「要改善」の不良内容・総括表の判定）からのリンク先
                <Card id="equipment-results" className="scroll-mt-4">
                    <CardHeader><CardTitle>消防用設備等の点検結果</CardTitle></CardHeader>
                    <CardContent className="space-y-3">
                        <p className="text-xs text-slate-500">
                            点検結果（指摘なし／要改善）を変えられます。設備名は変えられません。不良内容・措置内容は「要改善」の設備だけ入れられます。
                        </p>
                        <WitnessFillAll onFill={fillWitness} />
                        {details.map((item, index) => (
                            <div key={`${item.name}-${index}`} className="space-y-2 border-b border-slate-100 py-2 last:border-0">
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                                    <span className="text-sm font-medium text-slate-700">{item.name}</span>
                                    {/* ★作成画面と同じボタン。「該当なし」・古い値の行は変えない（表示だけ） */}
                                    {isEditableEquipmentResult(item.result) ? (
                                        <EquipmentResultButtons
                                            name={item.name}
                                            value={item.result}
                                            options={EDITABLE_EQUIPMENT_RESULTS}
                                            onChange={(result) => updateResult(index, result)}
                                        />
                                    ) : (
                                        <span className="self-start rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 sm:self-auto">
                                            {item.result}
                                        </span>
                                    )}
                                </div>
                                <EquipmentDetailInputs item={item} onChange={(field, value) => updateDetail(index, field, value)} />
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}

            {/* 総合判定・備考 */}
            <Card>
                <CardHeader>
                    <CardTitle>総合判定・備考</CardTitle>
                    {/* ★知らせは目立つ枠で出す。カードの説明（小さな灰色の字）では読み飛ばされ、
                        本番の通しチェックで「印字されないのに画面に何も無い」と誤認された（2026-10-20） */}
                    <p role="note" className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <span>{SOUKATSU_NOT_PRINTED_NOTE}</span>
                    </p>
                    <MoreInfo className="px-1 text-amber-900">
                        <p>{SOUKATSU_NOT_PRINTED_DETAIL}</p>
                    </MoreInfo>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="space-y-2">
                        <Label htmlFor="overallJudgment">総合判定</Label>
                        <div className="flex gap-4 pt-1">
                            {["適合", "不適合", ""].map((value) => (
                                <label key={value || "none"} className="flex items-center gap-2 cursor-pointer">
                                    <input type="radio" name="overallJudgment" value={value}
                                        checked={overallJudgment === value}
                                        onChange={(e) => setOverallJudgment(e.target.value)}
                                        className="w-4 h-4 text-brand-600" />
                                    <span>{value || "未選択"}</span>
                                </label>
                            ))}
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notes">備考</Label>
                        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} />
                    </div>
                </CardContent>
            </Card>

            <div className="flex justify-end pt-4">
                <Button type="submit" size="lg" disabled={loading} className={ACTION_BUTTON}>
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {loading ? "保存中..." : "変更を保存する"}
                </Button>
            </div>
        </form>
    )
}
