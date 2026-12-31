"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/components/auth-provider"
import { Button } from "@/components/ui/button"
import { ACTION_BUTTON } from "@/lib/action-button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card"
import { UsageSelect } from "@/components/usage-select"
import { FloorSelect } from "@/components/floor-select"
import { Loader2, Eye } from "lucide-react"
import { toast } from "sonner"
import { friendlyError } from "@/lib/error-messages"
import type { Property } from "@/types/database"
import { ALL_EQUIPMENT_TYPES, getEnabledEquipmentTypes } from "@/lib/equipment-config"
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes"
import FormProgress from "@/components/form-progress"
import { mergeEquipmentTypes, writeOnLatest } from "@/lib/write-on-latest"
import { fetchPdf } from "@/lib/pdf-client"
import { pdfErrorText } from "@/lib/pdf-request-error"
import { PDF_FIT_FRAGMENT, openInAppPdfPreview, prefersInAppPdfViewer } from "@/lib/pdf-preview-mode"

const FORM_SECTIONS = ["届出者情報", "防火対象物", "設備選択"]

const EQUIPMENT_CATEGORIES: { label: string; items: string[] }[] = [
    {
        label: "消火設備",
        items: [
            "消火器", "屋内消火栓設備", "スプリンクラー設備", "水噴霧消火設備",
            "泡消火設備", "不活性ガス消火設備", "ハロゲン化物消火設備", "粉末消火設備",
            "屋外消火栓設備", "動力消防ポンプ設備",
        ],
    },
    {
        label: "警報設備",
        items: [
            "自動火災報知設備", "ガス漏れ火災警報設備", "漏電火災警報器",
            "消防機関へ通報する火災報知設備", "非常警報器具・設備",
        ],
    },
    {
        label: "避難・誘導設備",
        items: ["避難器具", "誘導灯及び誘導標識"],
    },
    {
        label: "消防活動用設備等",
        items: [
            "消防用水", "排煙設備", "連結散水設備", "連結送水管",
            "非常コンセント設備", "無線通信補助設備",
        ],
    },
]

interface PropertyFormProps {
    property?: Property
}

export default function PropertyForm({ property }: PropertyFormProps) {
    const router = useRouter()
    const { user } = useAuth()
    const { markDirty, markClean } = useUnsavedChanges()
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // 届出者情報
    const [notifierName, setNotifierName] = useState(property?.notifier_name ?? "")
    const [notifierAddress, setNotifierAddress] = useState(property?.notifier_address ?? "")
    const [notifierPhone, setNotifierPhone] = useState(property?.notifier_phone ?? "")

    // 防火管理者（氏名のみ・任意）。各点検様式(bekki)の fire_manager 初期値に使う（PR-2）。
    const [fireManagerName, setFireManagerName] = useState(property?.fire_manager_name ?? "")

    // 防火対象物情報
    const [buildingName, setBuildingName] = useState(property?.building_name ?? "")
    const [buildingAddress, setBuildingAddress] = useState(property?.building_address ?? "")
    const [buildingUsage, setBuildingUsage] = useState(property?.building_usage ?? "")
    const [buildingStructure, setBuildingStructure] = useState(property?.building_structure ?? "")
    const [floorAbove, setFloorAbove] = useState(property?.floor_above?.toString() ?? "")
    const [floorBelow, setFloorBelow] = useState(property?.floor_below?.toString() ?? "")
    const [totalFloorArea, setTotalFloorArea] = useState(property?.total_floor_area?.toString() ?? "")

    // 設置設備
    const [selectedEquipment, setSelectedEquipment] = useState<string[]>(property?.equipment_types ?? [])
    const [enabledTypes, setEnabledTypes] = useState<string[]>([...ALL_EQUIPMENT_TYPES])
    const [equipmentSearch, setEquipmentSearch] = useState("")
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 使う設備の設定は localStorage にあるので、マウント後に読む（サーバの描画とずらさない）
    useEffect(() => { setEnabledTypes(getEnabledEquipmentTypes()) }, [])

    const toggleEquipment = (name: string) => {
        setSelectedEquipment(prev =>
            prev.includes(name) ? prev.filter(e => e !== name) : [...prev, name]
        )
    }

    // Mark form as dirty on any input change (via capturing event)
    useEffect(() => {
        const form = document.querySelector("form")
        if (!form) return
        const handler = () => markDirty()
        form.addEventListener("input", handler)
        return () => form.removeEventListener("input", handler)
    }, [markDirty])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (selectedEquipment.length === 0) {
            setError("設置されている消防用設備等を1つ以上選択してください。")
            return
        }
        setLoading(true)
        setError(null)

        try {
            const payload = {
                name: buildingName,
                address: buildingAddress,
                usage_type: buildingUsage,
                floor_area: totalFloorArea ? parseFloat(totalFloorArea) : null,
                notifier_name: notifierName,
                notifier_address: notifierAddress,
                notifier_phone: notifierPhone || null,
                fire_manager_name: fireManagerName || null,
                building_name: buildingName,
                building_address: buildingAddress,
                building_usage: buildingUsage,
                building_structure: buildingStructure || null,
                floor_above: floorAbove ? parseInt(floorAbove) : null,
                floor_below: floorBelow ? parseInt(floorBelow) : null,
                total_floor_area: totalFloorArea ? parseFloat(totalFloorArea) : null,
                equipment_types: selectedEquipment,
                updated_at: new Date().toISOString(),
            }

            // ★保存したあとは、その物件の画面へ（2026-10-21・次に進む方法の洗い出し）。以前は物件一覧に戻り、
            //   登録したばかりの物件を一覧から探して「点検開始」を押す必要があった（次にやることが見えない）
            let savedId = property?.id ?? null
            if (property?.id) {
                const id = property.id
                // ★設備は、この画面で足した・外した分だけを重ねる（開いている間に、点検票の一覧で足した分を消さない）
                await writeOnLatest(
                    async () => {
                        const { data, error: readError } = await supabase.from("properties").select("equipment_types, updated_at").eq("id", id).single()
                        if (readError) throw readError
                        return data as { equipment_types: string[] | null; updated_at: string }
                    },
                    async (latest) => {
                        const { data, error: updateError } = await supabase
                            .from("properties")
                            .update({ ...payload, equipment_types: mergeEquipmentTypes(property.equipment_types ?? [], selectedEquipment, latest.equipment_types ?? []) })
                            .eq("id", id)
                            .eq("updated_at", latest.updated_at)
                            .select("id")
                        if (updateError) throw updateError
                        return data.length
                    },
                )
            } else {
                const { data: inserted, error: insertError } = await supabase
                    .from("properties")
                    .insert({ ...payload, user_id: user?.id })
                    .select("id")
                    .single()
                if (insertError) throw insertError
                savedId = (inserted as { id: string } | null)?.id ?? null
            }

            markClean()
            // ★複製（property はあるが id が無い）は新しい登録（2026-10-21）。以前は「更新しました」と出ていた
            toast.success(property?.id ? "物件情報を更新しました" : "物件情報を登録しました。次は「点検を始める」です")
            router.push(savedId ? `/properties/${savedId}` : "/properties")
        } catch (err: unknown) {
            console.error(err)
            const msg = friendlyError(err)
            setError(msg)
            toast.error(msg)
        } finally {
            setLoading(false)
        }
    }

    // 報告書表紙(houkoku)プレビュー: 現在の入力値から generate-pdf の body を組み立て、
    // 別タブで PDF を表示する。保存はしない（DB 非依存・未保存物件でも動く）。
    // route は無変更。点検年月日(report_date)・消防署名(fire_department_name)は
    // 物件段階で未定のため空（houkoku 側で空はスキップ＝該当欄が空欄になるだけ）。
    const [previewing, setPreviewing] = useState(false)
    /** 報告書表紙の PDF を作る（現在の入力値から。保存はしない） */
    const buildHoukokuBlob = async () => {
        const houkokuBody = {
            report_date: "",
            fire_department_name: "",
            notifier_address: notifierAddress,
            notifier_name: notifierName,
            notifier_phone: notifierPhone || null,
            building_address: buildingAddress,
            building_name: buildingName,
            building_usage: buildingUsage,
            floor_above: floorAbove ? parseInt(floorAbove) : null,
            floor_below: floorBelow ? parseInt(floorBelow) : null,
            total_floor_area: totalFloorArea ? parseFloat(totalFloorArea) : null,
            equipment_types: selectedEquipment,
        }
        const { blob } = await fetchPdf("/api/generate-pdf", houkokuBody)
        return blob
    }
    const handleHoukokuPreview = async () => {
        // ★スマホ・タブレットはアプリの中で、ページ全体が見える形で出す（src/lib/pdf-preview-mode.ts）
        if (prefersInAppPdfViewer() && openInAppPdfPreview({ title: "報告書表紙のプレビュー", load: buildHoukokuBlob })) return
        setPreviewing(true)
        // ポップアップブロック対策: クリック同期で先に空タブを開く（fetch 後の window.open はブロックされうる、特に iOS Safari）
        const previewWindow = window.open("", "_blank")
        if (previewWindow) {
            // 空タブにローディング表示を書き込む（真っ白→「生成中」に。生成後 location.href で差し替え）
            previewWindow.document.write(`<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PDFプレビュー</title>
<style>
  body { margin:0; height:100vh; display:flex; flex-direction:column;
    align-items:center; justify-content:center; font-family:
    -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif;
    color:#334155; background:#f8fafc; }
  .spinner { width:40px; height:40px; border:4px solid #cbd5e1;
    border-top-color:#1f4d3a; border-radius:50%;
    animation:spin 0.8s linear infinite; margin-bottom:16px; }
  @keyframes spin { to { transform:rotate(360deg); } }
  .msg { font-size:15px; }
</style></head>
<body><div class="spinner"></div>
<div class="msg">PDFを生成しています…</div></body></html>`)
            previewWindow.document.close()
        }
        try {
            const blob = await buildHoukokuBlob()
            const url = window.URL.createObjectURL(blob)
            if (previewWindow) {
                // 開いておいたタブに生成PDFを流し込む（パソコンはページ全体で開く）
                previewWindow.location.href = url + PDF_FIT_FRAGMENT
            } else {
                // ポップアップが完全に無効な場合のフォールバック
                window.open(url + PDF_FIT_FRAGMENT, "_blank")
            }
            window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
        } catch (err) {
            if (previewWindow) previewWindow.close()
            // ★失敗の種類（ログイン切れ・枠に収まらない・サーバ）を伝える。決まった一言にしない
            alert(pdfErrorText(err, "報告書表紙プレビューの生成に失敗しました。"))
        } finally {
            setPreviewing(false)
        }
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-8 max-w-4xl mx-auto p-4">
            <FormProgress sections={FORM_SECTIONS} />
            {error && (
                <div className="bg-red-50 text-red-600 p-4 rounded-md border border-red-200">
                    {error}
                </div>
            )}

            {/* 届出者情報 */}
            <Card>
                <CardHeader>
                    <CardTitle>届出者情報（所有者情報）</CardTitle>
                    <CardDescription>点検報告の届出者情報を入力してください。</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                        <Label htmlFor="notifierName" required>氏名（法人名及び役職等）</Label>
                        <Input
                            id="notifierName"
                            placeholder="氏名を入力"
                            required
                            value={notifierName}
                            onChange={(e) => setNotifierName(e.target.value)}
                        />
                    </div>
                    <div className="space-y-2 md:col-span-2">
                        <Label htmlFor="fireManagerName">防火管理者（氏名）</Label>
                        <Input
                            id="fireManagerName"
                            placeholder="例：山田太郎（選任していない場合は空欄）"
                            value={fireManagerName}
                            onChange={(e) => setFireManagerName(e.target.value)}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notifierAddress" required>住所</Label>
                        <Input
                            id="notifierAddress"
                            placeholder="届出者の住所"
                            required
                            value={notifierAddress}
                            onChange={(e) => setNotifierAddress(e.target.value)}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="notifierPhone">電話番号</Label>
                        <Input
                            id="notifierPhone"
                            placeholder="090-1234-5678"
                            type="tel"
                            value={notifierPhone}
                            onChange={(e) => setNotifierPhone(e.target.value)}
                        />
                    </div>
                </CardContent>
            </Card>

            {/* 防火対象物情報 */}
            <Card>
                <CardHeader>
                    <CardTitle>防火対象物</CardTitle>
                    <CardDescription>点検対象の建物情報を入力してください。</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="grid gap-6 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="buildingName" required>名称</Label>
                            <Input
                                id="buildingName"
                                placeholder="建物名"
                                required
                                value={buildingName}
                                onChange={(e) => setBuildingName(e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="buildingUsage" required>用途</Label>
                            <UsageSelect
                                id="buildingUsage"
                                required
                                value={buildingUsage}
                                onChange={setBuildingUsage}
                            />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                            <Label htmlFor="buildingAddress" required>所在地</Label>
                            <Input
                                id="buildingAddress"
                                placeholder="防火対象物の所在地"
                                required
                                value={buildingAddress}
                                onChange={(e) => setBuildingAddress(e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="buildingStructure">構造</Label>
                            <Input
                                id="buildingStructure"
                                placeholder="例：鉄筋コンクリート造"
                                value={buildingStructure}
                                onChange={(e) => setBuildingStructure(e.target.value)}
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="floorAbove">地上階数</Label>
                            <FloorSelect
                                id="floorAbove"
                                min={1}
                                max={80}
                                value={floorAbove}
                                onChange={setFloorAbove}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="floorBelow">地下階数</Label>
                            <FloorSelect
                                id="floorBelow"
                                min={0}
                                max={10}
                                value={floorBelow}
                                onChange={setFloorBelow}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="totalFloorArea">延べ面積 (㎡)</Label>
                            <Input
                                id="totalFloorArea"
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                value={totalFloorArea}
                                onChange={(e) => setTotalFloorArea(e.target.value)}
                            />
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* 設置されている消防用設備等 */}
            <Card>
                <CardHeader>
                    <CardTitle>設置されている消防用設備等</CardTitle>
                    <CardDescription>
                        この物件に設置されている消防用設備等をすべて選択してください。
                        ここで選んだ設備が、次に作る点検に入ります。
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {/* 検索 + 選択状況 */}
                    <div className="flex items-center gap-3">
                        <Input
                            placeholder="設備名で検索..."
                            value={equipmentSearch}
                            onChange={(e) => setEquipmentSearch(e.target.value)}
                            className="max-w-xs"
                        />
                        {selectedEquipment.length > 0 && (
                            <span className="text-sm text-brand-600 font-medium whitespace-nowrap">
                                {selectedEquipment.length}種類選択中
                            </span>
                        )}
                    </div>

                    {/* カテゴリ別表示 */}
                    {EQUIPMENT_CATEGORIES.map((cat) => {
                        // ★設定で絞っていても、この物件に既に付いている設備は必ず描く。
                        //   成約から自動で作られた物件（crosswalk 由来）の設備が、端末の絞り込みに
                        //   無いせいで見えなくなる／外せなくなるのを防ぐ（2026-09-23・総点検 A1）。
                        //   保存は selectedEquipment をそのまま書くので「消える」ことは元々無いが、
                        //   見えないものは業者が確かめられない。
                        const visibleItems = cat.items.filter(
                            (name) =>
                                (enabledTypes.includes(name) || selectedEquipment.includes(name)) &&
                                (!equipmentSearch || name.includes(equipmentSearch))
                        )
                        if (visibleItems.length === 0) return null
                        return (
                            <div key={cat.label}>
                                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                                    {cat.label}
                                </p>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                                    {visibleItems.map((name) => (
                                        <label
                                            key={name}
                                            className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all text-sm ${
                                                selectedEquipment.includes(name)
                                                    ? "bg-brand-50 border-brand-400 text-brand-800"
                                                    : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={selectedEquipment.includes(name)}
                                                onChange={() => toggleEquipment(name)}
                                                className="w-4 h-4 text-brand-600 rounded shrink-0"
                                            />
                                            <span className="font-medium leading-tight">{name}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        )
                    })}
                    {/* ★物件で足しても、もう始めた点検には入らない（点検の設備は総括表の 1 か所） */}
                    {property?.id && selectedEquipment.some((name) => !(property.equipment_types ?? []).includes(name)) && (
                        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-base leading-relaxed text-amber-950">
                            途中の点検には入りません。点検票の一覧の「設備を足す・外す」で足してください。
                        </p>
                    )}
                </CardContent>
            </Card>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-4">
                <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={handleHoukokuPreview}
                    disabled={previewing}
                    className="w-full md:w-auto"
                >
                    {previewing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
                    報告書表紙プレビュー
                </Button>
                <Button type="submit" size="lg" disabled={loading} className={ACTION_BUTTON}>
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {loading ? "保存中..." : property?.id ? "物件情報を更新する" : "物件情報を登録する"}
                </Button>
            </div>
        </form>
    )
}
