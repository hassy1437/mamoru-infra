"use client"

import { isBekkiHeadingLabel } from "@/lib/bekki-heading-row"
import { BekkiHeadingCard, BekkiHeadingTableRow } from "@/components/bekki-heading-row"
import { bekkiPeriodDefault } from "@/lib/bekki-period"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useFormDraft } from "@/hooks/use-form-draft"
import { NOT_SAVED_ANYWHERE, RESTORED_FROM_DEVICE, SAVED_ON_DEVICE_SHORT } from "@/lib/draft-messages"
import { WRAP_CLS, bindLabelBreaks } from "@/components/row-label"
import { Button } from "@/components/ui/button"
import { DOWNLOAD_BUTTON, PREVIEW_BUTTON, SAVE_BUTTON } from "@/lib/action-button"
import { applyBulkGood, countJudgments } from "@/lib/bekki-bulk-good"
import { BekkiBulkGoodButton, fillBlanksWithGood } from "@/components/bekki-bulk-good-button"
import { BekkiConfirmBox, CONFIRM_BOX_ID, type BadRow } from "@/components/bekki-confirm-box"
import { confirmState, isJudgmentsDefaulted, judgmentsConfirmedFor } from "@/lib/bekki-default-good"
import { defectPhraseListId } from "@/lib/defect-phrases"
import { useReturnToRow } from "@/hooks/use-return-to-row"
import { CountStepper, DefectPhraseButtons, KindFoldButton, KindGrid, KindName, OptionalField, useOpenKindRows } from "@/components/field-touch-inputs"
import { DefectPhraseDatalists } from "@/components/defect-phrase-datalists"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { AlertTriangle, CheckCheck, ChevronDown, Eye, FileDown, Loader2, Plus, Save } from "lucide-react"
import { toDateInputValue, formatJstShort, formatJstTime } from "@/lib/date-utils"
import {
    normalizeBekkiInspectorNameForPayload,
    normalizeBekkiInspectorNameForState,
    normalizeBekkiWitnessForPayload,
    normalizeBekkiWitnessForState,
} from "@/lib/bekki-form-normalization"
import { bekkiWitnessInitial } from "@/lib/bekki-witness"
import CameraInput from "@/components/camera-input"
import JudgmentButtons from "@/components/judgment-buttons"
import DeviceTableInputs from "@/components/device-table-inputs"
import { resolveDeviceTable, type DeviceTableRow } from "@/lib/bekki-device-table"
import { pdfErrorText } from "@/lib/pdf-request-error"
import { fetchPdf } from "@/lib/pdf-client"
import { PDF_FIT_FRAGMENT, openInAppPdfPreview, prefersInAppPdfViewer } from "@/lib/pdf-preview-mode"
import { soukatsuPdfGate } from "@/lib/pdf-gate-client"
import { useAutoSave } from "@/hooks/use-auto-save"
import FormActionBar from "@/components/form-action-bar"
import { jumpTo, type FinderGroup } from "@/components/row-finder"
import { SaveNotice, type SaveNoticeInfo } from "@/components/save-notice"
import InspectorSyncNotice from "@/components/inspector-sync-notice"
import { changeRowField } from "@/lib/judgment-change"

type MarkKey = "A" | "B" | "C" | "D" | "E" | "F"

type RowState = {
    marks: Record<MarkKey, boolean>
    judgment: string
    bad_count: string // 備考3: 消火器具は不良時に不良個数を判定欄に記入（判定は"良"/"否"のまま）
    bad_content: string
    action_content: string
}

type DeviceState = {
    name: string
    model: string
    calibrated_at: string
    maker: string
}

type SummaryRowState = {
    kind: string
    installed: string
    inspected: string
    passed: string
    repair_needed: string
    removed: string
}

type ShokakiBekki1Payload = {
    /** ★判定が初期値（良）のままか（2026-10-20・録音 102・src/lib/bekki-default-good.ts） */
    judgments_defaulted?: boolean
    /** 「確かめました」を押した点検の ID（同じファイル。前回の複製では違う ID のまま写る） */
    judgments_confirmed_for?: string | null
    form_name: string
    fire_manager: string
    witness: string
    location: string
    period_start: string
    period_end: string
    inspector_name: string
    inspector_company: string
    inspector_address: string
    inspector_tel: string
    page1_rows: RowState[]
    page2_rows: RowState[]
    notes: string
    device1: DeviceState
    device2: DeviceState
    /** 測定機器の 3 行 × 左右（6 台・lib/bekki-device-table.ts）。device1/device2 は古い保存の形（いまは空で保存する） */
    device_table: DeviceTableRow[]
    summary_rows: SummaryRowState[]
}

interface Props {
    initial: {
        building_name?: string | null
        building_address?: string | null
        notifier_name?: string | null
        fire_manager_name?: string | null
        inspector_name?: string | null
        inspector_company?: string | null
        inspector_address?: string | null
        inspector_tel?: string | null
        inspection_date?: string | null
        /** 総括表の点検期間。別記の期間の初期値にする（src/lib/bekki-period.ts） */
        inspection_period_start?: string | null
        inspection_period_end?: string | null
        /** 総括表の設備の行から引き継いだ立会者（点検票に保存が無いときの初期値・src/lib/bekki-witness.ts） */
        witness?: string | null
    }
    soukatsuId: string
    itiranId: string
    propertyId?: string | null
    savedPayload?: Partial<ShokakiBekki1Payload> | null
    savedUpdatedAt?: string | null
    /** 次の点検票（無ければ結果出力）。保存したあとの「次へ」に使う */
    next: { href: string; label: string }
}

const MARKS: MarkKey[] = ["A", "B", "C", "D", "E", "F"]
/** その2 で種別（A〜F）の欄があるのはこの行の手前まで（簡易消火用具の 2 行＝外形・水量等には無い） */
const P2_MARK_ROWS = 19

// A〜F の器種名（テンプレ s50_kokuji14_bekki1.pdf 備考第2項に準拠）。
// ★アルファベット順ではない（A=粉末 … F=水）。marks のキーは "A"〜"F" のまま、表示ラベルのみ。
const MARK_TYPES: { key: MarkKey; label: string }[] = [
    { key: "A", label: "粉末" },
    { key: "B", label: "泡" },
    { key: "C", label: "強化液" },
    { key: "D", label: "二酸化炭素" },
    { key: "E", label: "ハロゲン化物" },
    { key: "F", label: "水" },
]

const PAGE1_ITEMS = [
    "設置場所",
    "設置間隔",
    "適応性",
    "耐震措置",
    "表示・標識",
    "本体容器",
    "安全栓の封",
    "安全栓",
    "使用済みの表示装置",
    "押し金具・レバー等",
    "キャップ",
    "ホース",
    "ノズル・ホーン・ノズル栓",
    "指示圧力計",
    "圧力調整器",
    "安全弁",
    "保持装置",
    "車輪（車載式）",
    "ガス導入管（車載式）",
] as const

const PAGE2_ITEMS = [
    "本体容器",
    "内筒等",
    "液面表示",
    "性状",
    "消火薬剤量",
    "加圧用ガス容器",
    "カッター・押し金具",
    "ホース",
    "開閉式ノズル・切替式ノズル",
    "指示圧力計",
    "使用済みの表示装置",
    "圧力調整器",
    "安全弁・減圧孔（排圧栓を含む。）",
    "粉上り防止用封板",
    "パッキン",
    "サイホン管・ガス導入管",
    "ろ過網",
    "放射能力",
    "消火器の耐圧性能",
    "外形",
    "水量等",
] as const

/** ★その1・その2 に同じ名前の行（本体容器・ホース など）があるので、何の表かを添える。言葉は紙の左端の見出しから */
const PAGE_TOPICS = { p1: "設置状況・外形", p2: "内部・機能・簡易消火用具" } as const

const rowId = (page: "p1" | "p2", index: number) => `row-${page}-${index}`

const createEmptyDevice = (): DeviceState => ({
    name: "",
    model: "",
    calibrated_at: "",
    maker: "",
})

const coerceString = (value: unknown, fallback = "") => {
    if (typeof value === "string") return value
    return fallback
}

const coerceRow = (value: unknown): RowState => {
    const source = (value ?? {}) as Partial<RowState>
    const marks: Partial<Record<MarkKey, boolean>> = source.marks ?? {}
    return {
        marks: {
            A: Boolean(marks.A),
            B: Boolean(marks.B),
            C: Boolean(marks.C),
            D: Boolean(marks.D),
            E: Boolean(marks.E),
            F: Boolean(marks.F),
        },
        judgment: coerceString(source.judgment),
        bad_count: coerceString(source.bad_count), // 既存データ非破壊（無ければ ""）
        bad_content: coerceString(source.bad_content),
        action_content: coerceString(source.action_content),
    }
}

const coerceSummary = (value: unknown): SummaryRowState => {
    const source = (value ?? {}) as Partial<SummaryRowState>
    return {
        kind: coerceString(source.kind),
        installed: coerceString(source.installed),
        inspected: coerceString(source.inspected),
        passed: coerceString(source.passed),
        repair_needed: coerceString(source.repair_needed),
        removed: coerceString(source.removed),
    }
}

const hydrateRows = (count: number, source?: unknown[]): RowState[] => {
    return Array.from({ length: count }, (_, i) => coerceRow(source?.[i]))
}

const hydrateSummaryRows = (count: number, source?: unknown[]): SummaryRowState[] => {
    return Array.from({ length: count }, (_, i) => coerceSummary(source?.[i]))
}

/** 「保存済み 16:04」。読めなければ null */
const savedLabel = (value?: string | null) => {
    const at = value ? formatJstShort(value) : ""
    return at ? `保存済み ${at}` : null
}

export default function ShokakiBekki1Form({
    initial,
    soukatsuId,
    itiranId,
    propertyId,
    savedPayload,
    savedUpdatedAt,
    next,
}: Props) {
    const saved = savedPayload ?? {}

    const [formName, setFormName] = useState(coerceString(saved.form_name, initial.building_name ?? ""))
    const [fireManager, setFireManager] = useState(coerceString(saved.fire_manager, initial.fire_manager_name ?? ""))
    const [witness, setWitness] = useState(normalizeBekkiWitnessForState(bekkiWitnessInitial(saved.witness, initial.witness)))
    const [location, setLocation] = useState(coerceString(saved.location, initial.building_address ?? ""))
    const [periodStart, setPeriodStart] = useState(coerceString(saved.period_start, bekkiPeriodDefault(initial).start))
    const [periodEnd, setPeriodEnd] = useState(coerceString(saved.period_end, bekkiPeriodDefault(initial).end))
    const [inspectorName, setInspectorName] = useState(normalizeBekkiInspectorNameForState(coerceString(saved.inspector_name, initial.inspector_name ?? "")))
    const [inspectorCompany, setInspectorCompany] = useState(coerceString(saved.inspector_company, initial.inspector_company ?? ""))
    const [inspectorAddress, setInspectorAddress] = useState(coerceString(saved.inspector_address, initial.inspector_address ?? ""))
    const [inspectorTel, setInspectorTel] = useState(coerceString(saved.inspector_tel, initial.inspector_tel ?? ""))
    const [notes, setNotes] = useState(coerceString(saved.notes))

    // ★測定機器は紙の 3 行 × 左右（6 台）。古い保存（device1/device2）は 1 行目の左右に読む（ルートと同じ関数）
    const [deviceTableRows, setDeviceTableRows] = useState<DeviceTableRow[]>(() => resolveDeviceTable(saved, "plain"))
    const updateDeviceTableRow = (index: number, field: keyof DeviceTableRow, value: string) =>
        setDeviceTableRows((rows) => rows.map((r, i) => (i === index ? { ...r, [field]: value } : r)))

    const [page1Rows, setPage1Rows] = useState<RowState[]>(() => hydrateRows(PAGE1_ITEMS.length, saved.page1_rows))
    const [page2Rows, setPage2Rows] = useState<RowState[]>(() => hydrateRows(PAGE2_ITEMS.length, saved.page2_rows))
    const [summaryRows, setSummaryRows] = useState<SummaryRowState[]>(() => hydrateSummaryRows(6, saved.summary_rows))

    // ★判定の初期値「良」（2026-10-20・録音 102）。新しい様式は開いたときにボタンの部品が入れ、印を立てる
    const [judgmentsDefaulted, setJudgmentsDefaulted] = useState(() => isJudgmentsDefaulted(saved))
    // ★「確かめました」の記録（決まりは src/lib/bekki-default-good.ts の confirmState）
    const [confirmedFor, setConfirmedFor] = useState(() => judgmentsConfirmedFor(saved))
    const confirmation = confirmState(judgmentsDefaulted, confirmedFor, itiranId)
    const markConfirmed = () => { setJudgmentsDefaulted(false); setConfirmedFor(itiranId) }
    /** 見ていない行・空欄の行ができたとき、取り消したとき。「初期値のまま」に戻す（出力前の確認にも出る） */
    const markUnconfirmed = () => { setJudgmentsDefaulted(true); setConfirmedFor(null) }

    // ★基本情報は、総括表・点検者一覧から入っていれば畳む。決まりは共通ベース（bekki-result-form-base.tsx）と同じで、
    //   開閉は最初の 1 回だけ決める（入力のたびに決め直すと、入れている途中で畳まれる）
    const basicInfoBlank = ([
        ["名称", formName], ["所在地", location], ["点検期間（開始）", periodStart], ["点検期間（終了）", periodEnd], ["点検者 氏名", inspectorName],
    ] as const).filter(([, v]) => v.trim() === "").map(([label]) => label)
    const [basicInfoOpen, setBasicInfoOpen] = useState(() => basicInfoBlank.length > 0)

    const [saving, setSaving] = useState(false)
    const [loadingPreview, setLoadingPreview] = useState(false)
    const [loadingDownload, setLoadingDownload] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saveMessage, setSaveMessage] = useState<string | null>(
        savedLabel(savedUpdatedAt)
    )
    /** 「保存」を押したときの大きな知らせ */
    const [saveNotice, setSaveNotice] = useState<SaveNoticeInfo | null>(null)
    const closeSaveNotice = useCallback(() => setSaveNotice(null), [])
    /** 帯の「確かめました」の知らせ・「次へ進む」を出すか（新しく開いて、まだ保存していないうちは出さない） */
    const [remind, setRemind] = useState(savedPayload != null)
    /** 端末にだけあって、まだ送れていないか（圏外では次の画面が開かず行き止まりになるので、「次へ進む」を出さない） */
    const [unsent, setUnsent] = useState(false)
    /** 前に書いたものが入っているか（案内の文を替える） */
    const [resumed, setResumed] = useState(savedPayload != null)
    /** いちばん新しい「まとめて付けた」（取り消しに使う）。★種類を間違えると、最大 38 行を 1 行ずつ直すことになる */
    const [lastFill, setLastFill] = useState<{ picked: readonly MarkKey[]; p1: number[]; p2: number[] } | null>(null)
    /** 端末の控えを見終わったか（読み直しのあと、最後に触った行へ戻すのはそのあと） */
    const [restored, setRestored] = useState(false)
    useReturnToRow(restored)

    const payload = useMemo<ShokakiBekki1Payload>(() => ({
        judgments_defaulted: judgmentsDefaulted,
        judgments_confirmed_for: confirmedFor,
        form_name: formName,
        fire_manager: fireManager,
        witness: normalizeBekkiWitnessForPayload(witness),
        location,
        period_start: periodStart,
        period_end: periodEnd,
        inspector_name: normalizeBekkiInspectorNameForPayload(inspectorName),
        inspector_company: inspectorCompany,
        inspector_address: inspectorAddress,
        inspector_tel: inspectorTel,
        page1_rows: page1Rows,
        page2_rows: page2Rows,
        notes,
        // ★古い2行は空にして保存する（同じ機器を二重に持たない・ルートは device_table を読む）
        device1: createEmptyDevice(),
        device2: createEmptyDevice(),
        device_table: deviceTableRows,
        summary_rows: summaryRows,
    }), [
        judgmentsDefaulted,
        confirmedFor,
        formName,
        fireManager,
        witness,
        location,
        periodStart,
        periodEnd,
        inspectorName,
        inspectorCompany,
        inspectorAddress,
        inspectorTel,
        page1Rows,
        page2Rows,
        notes,
        deviceTableRows,
        summaryRows,
    ])

    // ★保存の順番（端末 → サーバー）と、控えの決まりは src/hooks/use-form-draft.ts
    const { save, findNewer } = useFormDraft({ dbTable: "inspection_shokaki_bekki1", itiranId, soukatsuId, propertyId, payload, savedPayload, savedUpdatedAt })

    /** @returns 残せた場所（server・device・none）。残せなければ false。byUser … 本人がボタンを押した（自動保存と区別する） */
    const persistDraft = useCallback(async (clearMessage = true, byUser = clearMessage) => {
        setError(null)
        if (clearMessage) {
            setSaveMessage(null)
        }

        const result = await save({ byUser })
        if (result.where === "failed") {
            if (!result.error) {
                setError(NOT_SAVED_ANYWHERE)
            } else if (result.error.message.includes("inspection_shokaki_bekki1")) {
                setError("保存テーブルが未作成です。SQLマイグレーションを適用してください。")
            } else {
                setError(`保存に失敗しました: ${result.error.message}`)
            }
            return false
        }
        setUnsent(result.where === "device")
        if (result.where === "device") setSaveMessage(SAVED_ON_DEVICE_SHORT)
        if (result.where === "server") setSaveMessage(`保存済み ${formatJstTime(new Date())}`)
        return result.where
    }, [save])

    const handleSave = useCallback(async () => {
        setSaving(true)
        setSaveNotice(null)
        const where = await persistDraft()
        setSaving(false)
        setRemind(true)
        if (where === "server" || where === "device") setSaveNotice({ at: Date.now(), where })
    }, [persistDraft])

    const generatePdfBlob = useCallback(async () => {
        const { blob } = await fetchPdf("/api/generate-shokaki-bekki1-pdf", payload)
        return blob
    }, [payload])

    const handlePreview = useCallback(async () => {
        // ★スマホ・タブレットはアプリの中で、ページ全体が見える形で出す（src/lib/pdf-preview-mode.ts）
        if (prefersInAppPdfViewer() && openInAppPdfPreview({ title: "消火器点検票のプレビュー", load: generatePdfBlob })) return
        setLoadingPreview(true)
        setError(null)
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
    border-top-color:#2563eb; border-radius:50%;
    animation:spin 0.8s linear infinite; margin-bottom:16px; }
  @keyframes spin { to { transform:rotate(360deg); } }
  .msg { font-size:15px; }
</style></head>
<body><div class="spinner"></div>
<div class="msg">PDFを生成しています…</div></body></html>`)
            previewWindow.document.close()
        }
        try {
            const blob = await generatePdfBlob()
            const url = window.URL.createObjectURL(blob)
            if (previewWindow) {
                // 開いておいたタブに生成PDFを流し込む
                previewWindow.location.href = url + PDF_FIT_FRAGMENT
            } else {
                // ポップアップが完全に無効な場合のフォールバック（従来どおり開く）
                window.open(url + PDF_FIT_FRAGMENT, "_blank")
            }
            // タブが PDF を読み込んだ後に解放（表示は妨げない）
            window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000)
        } catch (err) {
            if (previewWindow) previewWindow.close()
            setError(pdfErrorText(err, "PDFプレビューの生成に失敗しました。"))
        } finally {
            setLoadingPreview(false)
        }
    }, [generatePdfBlob])

    const handleDownload = useCallback(async () => {
        setLoadingDownload(true)
        setError(null)
        try {
            // ★点検票の PDF も確定してから（K2・業務提携規約 第12条2項・3項）。プレビューは止めない
            const gate = await soukatsuPdfGate(soukatsuId)
            if (gate) {
                setError(gate)
                return
            }
            const saved = await persistDraft(false, true)
            if (!saved) return

            const blob = await generatePdfBlob()
            const url = window.URL.createObjectURL(blob)
            const a = document.createElement("a")
            a.href = url
            a.download = `消火器点検票_${formName || "bekki1"}.pdf`
            document.body.appendChild(a)
            a.click()
            a.remove()
            window.URL.revokeObjectURL(url)
        } catch (err) {
            setError(pdfErrorText(err, "PDFダウンロードに失敗しました。"))
        } finally {
            setLoadingDownload(false)
        }
    }, [generatePdfBlob, formName, persistDraft, soukatsuId])

    // Auto-save on unmount (navigation away)
    const persistDraftRef = useRef(persistDraft)
    useEffect(() => { persistDraftRef.current = persistDraft }, [persistDraft])
    // 復元完了フラグ: 復元前の自動保存（StrictMode の擬似アンマウントや復元前の離脱）で
    // 新しいローカル下書きをサーバー初期値で上書きしないためのガード。
    const restoreReadyRef = useRef(false)
    useEffect(() => {
        return () => { if (restoreReadyRef.current) persistDraftRef.current(false) }
    }, [])

    // 自動保存: 入力が止まって 5 秒後と、別のアプリに切り替えた瞬間（src/hooks/use-auto-save.ts）
    useAutoSave(payload, () => persistDraftRef.current(false), () => setSaveMessage(`自動保存済み ${formatJstTime(new Date())}`))

    // 控えの復元: 画面が読んだ保存より新しい控えがあれば戻す（src/hooks/use-form-draft.ts の findNewer）。
    // 完了後に restoreReadyRef を立て、以降の自動保存を許可する。
    useEffect(() => {
        let cancelled = false
        findNewer().then((draft) => {
            if (cancelled) return
            try {
                if (!draft) return
                const p = draft.payload
                setJudgmentsDefaulted(isJudgmentsDefaulted(p))
                setConfirmedFor(judgmentsConfirmedFor(p))
                setFormName(coerceString(p.form_name, initial.building_name ?? ""))
                setFireManager(coerceString(p.fire_manager, initial.fire_manager_name ?? ""))
                setWitness(normalizeBekkiWitnessForState(coerceString(p.witness)))
                setLocation(coerceString(p.location, initial.building_address ?? ""))
                setPeriodStart(coerceString(p.period_start, bekkiPeriodDefault(initial).start))
                setPeriodEnd(coerceString(p.period_end, bekkiPeriodDefault(initial).end))
                setInspectorName(normalizeBekkiInspectorNameForState(coerceString(p.inspector_name, initial.inspector_name ?? "")))
                setInspectorCompany(coerceString(p.inspector_company, initial.inspector_company ?? ""))
                setInspectorAddress(coerceString(p.inspector_address, initial.inspector_address ?? ""))
                setInspectorTel(coerceString(p.inspector_tel, initial.inspector_tel ?? ""))
                setNotes(coerceString(p.notes))
                setDeviceTableRows(resolveDeviceTable(p, "plain"))
                setPage1Rows(hydrateRows(PAGE1_ITEMS.length, p.page1_rows))
                setPage2Rows(hydrateRows(PAGE2_ITEMS.length, p.page2_rows))
                setLastFill(null)
                setSummaryRows(hydrateSummaryRows(6, p.summary_rows))
                setResumed(true)
                setUnsent(draft.unsent)
                setSaveMessage(draft.unsent ? RESTORED_FROM_DEVICE : savedLabel(draft.savedAt))
            } finally {
                if (!cancelled) { restoreReadyRef.current = true; setRestored(true) }
            }
        }).catch(() => { if (!cancelled) { restoreReadyRef.current = true; setRestored(true) } })
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])



    const updateRowField = (
        page: "p1" | "p2",
        index: number,
        field: keyof Omit<RowState, "marks">,
        value: string,
    ) => {
        const setter = page === "p1" ? setPage1Rows : setPage2Rows
        setter((prev) => prev.map((row, i) => (i === index ? changeRowField(row, field, value) : row)))
        // ★確かめたあとに空欄に戻したら、確かめ済みを外す（押し間違いで空いた行が「確かめ済み」のまま紙に出ない）
        if (field === "judgment" && value === "" && confirmation === "done") {
            markUnconfirmed()
            setRemind(true)
        }
    }

    const judgmentSections = [
        { key: "page1_rows", labels: PAGE1_ITEMS, rows: page1Rows },
        { key: "page2_rows", labels: PAGE2_ITEMS, rows: page2Rows },
    ]
    /** ★まとめて「良」を入れた行は、だれも見ていない。確かめ済みを外す */
    const applyGoodToBlanks = (targets: Record<string, number[]>) => {
        setPage1Rows((prev) => applyBulkGood(prev, targets.page1_rows))
        setPage2Rows((prev) => applyBulkGood(prev, targets.page2_rows))
        markUnconfirmed()
    }

    // ★種別（A〜F）をまとめて付ける（2026-10-20）。iPhone では行ごとに約 35 回タップしていた。
    //   種別が 1 つも付いていない行だけに付ける（付いている行・見出しの行・種別の欄が無い行は変えない）
    const [bulkMarks, setBulkMarks] = useState<Record<MarkKey, boolean>>({ A: false, B: false, C: false, D: false, E: false, F: false })
    const [bulkMarksMessage, setBulkMarksMessage] = useState<string | null>(null)
    /** 「確かめました」の箱から埋めたときの一言 */
    const [filledFromBox, setFilledFromBox] = useState<string | null>(null)
    const fillMarks = (picked: readonly MarkKey[]) => {
        if (!picked.length) return
        const blanks = (labels: readonly string[], rows: RowState[], limit: number) => rows.flatMap((row, i) =>
            i >= limit || isBekkiHeadingLabel(labels[i] ?? "") || MARKS.some((k) => row.marks[k]) ? [] : [i])
        const p1 = blanks(PAGE1_ITEMS, page1Rows, PAGE1_ITEMS.length)
        const p2 = blanks(PAGE2_ITEMS, page2Rows, P2_MARK_ROWS)
        const count = p1.length + p2.length
        // ★行の数は書かない（「38 行」が消火器の本数に見えた）
        const done = `空の行ぜんぶに ${picked.join("・")} を付けました`
        // ★手袋の二度押し。2 回目は付ける行が無いが、1 回目の知らせと「取り消す」を消さない
        if (!count && lastFill?.picked.join() === picked.join()) return done
        const fill = (rows: RowState[], targets: number[]) => rows.map((row, i) => (targets.includes(i)
            ? { ...row, marks: { ...row.marks, ...Object.fromEntries(picked.map((k) => [k, true])) } }
            : row))
        setPage1Rows(fill(page1Rows, p1))
        setPage2Rows(fill(page2Rows, p2))
        // ★付けた行が無いときは、前の回の「取り消す」を残さない（いま押した分の取り消しに見える）
        setLastFill(count ? { picked, p1, p2 } : null)
        setFilledFromBox(null)
        setBulkMarksMessage(count ? done : "種類が空欄の行はありませんでした")
        return done
    }
    /** まとめて付けた分だけを空に戻す。★付けたあとに自分で触った行は残す（toggleMark が対象から外す） */
    const undoFill = () => {
        if (!lastFill) return
        const clear = (targets: number[]) => (rows: RowState[]) => rows.map((row, i) => (targets.includes(i)
            ? { ...row, marks: { ...row.marks, ...Object.fromEntries(lastFill.picked.map((k) => [k, false])) } }
            : row))
        setPage1Rows(clear(lastFill.p1))
        setPage2Rows(clear(lastFill.p2))
        setLastFill(null)
        setFilledFromBox(null)
        setBulkMarksMessage(`付けた ${lastFill.picked.join("・")} を取り消しました`)
    }

    const { isKindOpen, openKind, toggleKind } = useOpenKindRows()
    const toggleMark = (page: "p1" | "p2", index: number, key: MarkKey) => {
        const setter = page === "p1" ? setPage1Rows : setPage2Rows
        setter((prev) => prev.map((row, i) => (
            i === index ? { ...row, marks: { ...row.marks, [key]: !row.marks[key] } } : row
        )))
        // ★自分で触った行は、まとめての取り消しで消さない（外して同じ種類を付け直した行も残す）
        setLastFill((f) => f && { ...f, [page]: f[page].filter((i) => i !== index) })
    }

    /** その行に A〜F の欄があるか（簡易消火用具の 2 行には無い） */
    const hasMarks = (page: "p1" | "p2", i: number) => page === "p1" || i < P2_MARK_ROWS
    const itemRows = ([["p1", PAGE1_ITEMS, page1Rows], ["p2", PAGE2_ITEMS, page2Rows]] as const).flatMap(([page, labels, rows]) =>
        labels.map((label, i) => ({ page, i, label, row: rows[i] })).filter(({ label: l }) => !isBekkiHeadingLabel(l)))
    // ★様式の備考 2「消火器の種別欄は、該当するものについて記入すること」。空のまま気づかずに終える人が 12 人中 11 人いた（2026-12-26 の模擬の人の試し）。
    //   行によって該当しないこともあるので、止めずに知らせるだけにする
    const noMarkCount = itemRows.filter(({ page, i, row }) => hasMarks(page, i) && !MARKS.some((k) => row.marks[k])).length
    const usedMarks = MARKS.filter((k) => itemRows.some(({ row }) => row.marks[k])).join("・")
    // ★いつも 1 行出しておく。行の中で種類を押した瞬間に、ずっと上のこの行が増えると、iPhone（Safari）では押している所がずれる
    //   （Chrome は自動で合わせるので出ない）。全部に付くまでは「付いています」と書かない（もう付いたと思って押さない模擬の人がいた）
    const kindStatus = bulkMarksMessage
        ?? (noMarkCount === 0 ? `${usedMarks} が付いています` : usedMarks ? "まだ空の行があります" : "まだ付いていません")
    // 使っている種類が 1 つだけなら、残りも同じかを 1 回で聞ける
    const onlyKind = MARK_TYPES.find((t) => t.key === usedMarks)
    const badRows: BadRow[] = itemRows.filter(({ row }) => row.judgment === "否").map(({ page, i, label, row }) => {
        const marks = MARKS.filter((k) => row.marks[k]).join("")
        const count = row.bad_count.trim(), content = row.bad_content.trim()
        return {
            id: rowId(page, i),
            label,
            text: [marks, count && `${count} 個`, content].filter(Boolean).join("・"),
            missing: [hasMarks(page, i) && !marks && "種類", !count && "数", !content && "内容"].filter((v): v is string => Boolean(v)),
        }
    })

    // ★スマホの集計は、入れてある種類まで（最初は 1 つ）。6 つ並べると「全部書くのか」とやめる模擬の人がいた（2026-12-26 の模擬の人の試し）
    const [summaryOpen, setSummaryOpen] = useState(1)
    const summaryShown = Math.max(summaryOpen, summaryRows.reduce((last, r, i) => (Object.values(r).some((v) => v.trim() !== "") ? i + 1 : last), 0))

    const updateSummary = (index: number, field: keyof SummaryRowState, value: string) => {
        setSummaryRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)))
    }

    const renderItemTable = (title: string, page: "p1" | "p2", labels: readonly string[], rows: RowState[], noMarkFromIndex?: number) => {
    // 「すべて良にする」: この点検項目テーブル(page1/page2)で判定が空("")の行だけ "良" に。
    // marks(A〜F)・集計表(summaryRows)・既存の良/否は触らない。
    const markAllGood = () => {
        const setter = page === "p1" ? setPage1Rows : setPage2Rows
        setter((prev) => prev.map((row, i) => (row.judgment === "" && !isBekkiHeadingLabel(labels[i] ?? "") ? { ...row, judgment: "良" } : row)))
        markUnconfirmed()
    }
    // ★空欄があるときだけ出す。スマホでは表の終わりに置く（表の頭に出し入れすると、押している行がずれる）
    const hasBlank = labels.some((label, i) => !isBekkiHeadingLabel(label) && rows[i].judgment === "")
    const fillTableButton = (className: string) => hasBlank && (
        <Button type="button" variant="outline" size="sm" onClick={markAllGood} className={className}>
            <CheckCheck className="w-4 h-4 mr-1.5" />この表の空欄を良にする
        </Button>
    )
    return (
        <Card>
            <CardHeader className="p-4 pb-2 md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 md:min-h-9">
                    <CardTitle className="leading-tight">
                        {title}
                        <span className="ml-2 inline-block text-sm font-medium text-slate-600">{PAGE_TOPICS[page]}</span>
                    </CardTitle>
                    {fillTableButton("hidden shrink-0 md:inline-flex")}
                </div>
            </CardHeader>
            <CardContent className="p-4 pt-0 md:p-6 md:pt-0">
                {/* Desktop: table layout（md 以上。デスクトップは現状維持） */}
                <div className="hidden md:block overflow-x-auto border rounded-lg">
                    <table className="min-w-[1000px] w-full text-sm">
                        <thead className="bg-slate-50">
                            <tr>
                                <th className="p-2 border w-64 text-left">点検項目</th>
                                {MARKS.map((k) => (
                                    <th key={k} className="p-2 border w-12 text-center">{k}</th>
                                ))}
                                <th className="p-2 border w-24 text-center">判定</th>
                                <th className="p-2 border text-left">不良内容</th>
                                <th className="p-2 border text-left">措置内容</th>
                            </tr>
                        </thead>
                        <tbody>
                            {labels.map((label, idx) => isBekkiHeadingLabel(label) ? (
                                <BekkiHeadingTableRow key={`${title}-heading-${idx}`} label={label} />
                            ) : (
                                <tr key={`${page}-${label}`} id={`${rowId(page, idx)}-pc`} tabIndex={-1} className="outline-none">
                                    <td className={`p-2 border ${WRAP_CLS}`}>{bindLabelBreaks(label)}</td>
                                    {(noMarkFromIndex !== undefined && idx >= noMarkFromIndex) ? (
                                        <td colSpan={MARKS.length} className="p-2 border" />
                                    ) : MARKS.map((k) => (
                                        <td key={`${label}-${k}`} className="p-2 border text-center">
                                            <input
                                                type="checkbox"
                                                checked={rows[idx].marks[k]}
                                                onChange={() => toggleMark(page, idx, k)}
                                            />
                                        </td>
                                    ))}
                                    <td className="p-1 border">
                                        <select
                                            className="w-full h-8 border rounded px-2"
                                            value={rows[idx].judgment}
                                            onChange={(e) => updateRowField(page, idx, "judgment", e.target.value)}
                                        >
                                            <option value="">未入力</option>
                                            <option value="良">良</option>
                                            <option value="否">否</option>
                                        </select>
                                        {/* 備考3: 消火器具は不良時に不良個数を判定欄に記入。否のときのみ表示 */}
                                        {rows[idx].judgment === "否" && (
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[0-9]*"
                                                value={rows[idx].bad_count}
                                                onChange={(e) => updateRowField(page, idx, "bad_count", e.target.value.replace(/[^0-9]/g, ""))}
                                                placeholder="不良個数"
                                                className="w-full h-8 border rounded px-2 mt-1"
                                            />
                                        )}
                                    </td>
                                    <td className="p-1 border">
                                        <Input
                                            value={rows[idx].bad_content}
                                            onChange={(e) => updateRowField(page, idx, "bad_content", e.target.value)}
                                            list={defectPhraseListId("bad", label)}
                                            placeholder="不良内容"
                                        />
                                    </td>
                                    <td className="p-1 border">
                                        <Input
                                            value={rows[idx].action_content}
                                            onChange={(e) => updateRowField(page, idx, "action_content", e.target.value)}
                                            list={defectPhraseListId("action", label)}
                                            placeholder="措置内容"
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Mobile: card layout（md 未満） */}
                <div className="md:hidden space-y-3">
                    {/*
                      ★各行の種類（A〜F）は畳み、押すと良・否の下に開く（2026-12-26）。
                        2026-10-20（録音 102）からは凡例を上に固定して A〜F を横一列に出していたが、手袋の指では隣の種類に当たり、
                        固定した凡例は入力欄を隠していた。まとめて付ければ、行で直すのは例外の行だけになる。
                    */}
                    {labels.map((label, idx) => {
                        if (isBekkiHeadingLabel(label)) return <BekkiHeadingCard key={`${title}-heading-${idx}-mobile`} label={label} />
                        const row = rows[idx]
                        const showMarks = noMarkFromIndex === undefined || idx < noMarkFromIndex
                        const id = rowId(page, idx)
                        const picked = MARK_TYPES.filter(({ key }) => row.marks[key])
                        // 1 つなら名前まで、2 つ以上は記号だけ、無ければ「種類」
                        const kindText = picked.length === 1 ? `${picked[0].key} ${picked[0].label}` : picked.map((t) => t.key).join("・") || "種類"
                        const askKind = showMarks && row.judgment === "否" && picked.length === 0
                        const kindOpen = showMarks && isKindOpen(id)
                        const showDefect = row.judgment === "否" || Boolean(row.bad_content) || Boolean(row.action_content)
                        return (
                            <div key={`${page}-mobile-${idx}`} id={id} tabIndex={-1} className="scroll-mt-4 border rounded-lg p-3 space-y-2 bg-white outline-none">
                                <div className="flex min-h-9 items-start justify-between gap-2">
                                    <div className={`min-w-0 flex-1 pt-0.5 text-lg font-bold leading-snug text-slate-900 ${WRAP_CLS}`}>{bindLabelBreaks(label)}</div>
                                    {showMarks && !askKind && <KindFoldButton label={label} text={kindText} open={kindOpen} onPress={() => toggleKind(id)} />}
                                </div>

                                <div className="space-y-1">
                                    <JudgmentButtons
                                        value={row.judgment}
                                        onChange={(v) => updateRowField(page, idx, "judgment", v)}
                                        label={label}
                                        tall
                                        keep
                                    />
                                    {(askKind || kindOpen) && (
                                        <div className="space-y-1 pt-1">
                                            {/* ★どちらも 1 行にする（1 つ押した瞬間に、ボタンの場所が動かない） */}
                                            <p className={`text-[15px] font-semibold ${askKind ? "text-amber-800" : "text-slate-800"}`}>{askKind ? "どの種類ですか？" : "消火器の種類"}</p>
                                            {/* ★聞かれて 1 つ押したあとも開いたままにする（2 つ以上選ぶ人がいる・押した所が動かない） */}
                                            <KindGrid label={label} types={MARK_TYPES} marks={row.marks} onToggle={(k) => { openKind(id); toggleMark(page, idx, k) }} />
                                        </div>
                                    )}
                                    {/* 備考3: 不良時は不良個数を判定欄に記入。否のときのみ表示。
                                        ★欄の名前は、入れたあとも残す（欄の中の字だけだと、入れると消えて何の数か分からない）。
                                          漢字の苦手な人もいるので、ひらがなを先に書く。打つあいだに行の名前が画面の外へ出るので、ここにも出す（2026-12-26 の模擬の人の試し） */}
                                    {row.judgment === "否" && <p className={`pt-2 text-base font-bold ${WRAP_CLS}`}>{bindLabelBreaks(label)}の悪い所</p>}
                                    {row.judgment === "否" && (
                                        <CountStepper label="いくつ（不良個数）" value={row.bad_count} onChange={(v) => updateRowField(page, idx, "bad_count", v)} />
                                    )}
                                </div>

                                {showDefect && (
                                    <div className="space-y-2">
                                        <div className="space-y-2">
                                            <span className="block text-[15px] text-slate-800">なにが わるい（不良内容）</span>
                                            <DefectPhraseButtons label={label} value={row.bad_content} onChange={(v) => updateRowField(page, idx, "bad_content", v)} />
                                            <Input
                                                aria-label="なにが わるい（不良内容）"
                                                placeholder="ほかは、ここに書く"
                                                value={row.bad_content}
                                                onChange={(e) => updateRowField(page, idx, "bad_content", e.target.value)}
                                                list={defectPhraseListId("bad", label)}
                                                className="h-14 text-base"
                                            />
                                        </div>
                                        {/* ★ふだんは畳む。すぐ上の「なにが わるい」のつもりで、こちらに書いた人がいた（2026-12-26 の模擬の人の試し） */}
                                        <OptionalField label="どうした（措置内容）" openLabel="どうしたかも書く（措置内容）" filled={Boolean(row.action_content)}>
                                            <Input
                                                aria-label="どうした（措置内容）"
                                                value={row.action_content}
                                                onChange={(e) => updateRowField(page, idx, "action_content", e.target.value)}
                                                list={defectPhraseListId("action", label)}
                                                className="h-14 text-base"
                                            />
                                        </OptionalField>
                                    </div>
                                )}
                            </div>
                        )
                    })}
                    {fillTableButton("h-auto min-h-11 w-full whitespace-normal text-base")}
                </div>
            </CardContent>
        </Card>
    )
    }

    const busy = saving || loadingPreview || loadingDownload

    // 「行をさがす」に出すもの（表の行と、ほかの入力の場所）
    const finder: FinderGroup[] = [
        { items: [
            { id: "place-basic", label: "建物と点検者" },
            { id: "place-kinds", label: "消火器の種類" },
            { id: CONFIRM_BOX_ID, label: "最後の確かめ" },
            { id: "place-notes", label: "備考・測定機器" },
            { id: "place-summary", label: "集計（本数の表）" },
            { id: "place-photos", label: "点検写真" },
        ] },
        { title: `その1（${PAGE_TOPICS.p1}）`, items: PAGE1_ITEMS.map((label, i) => ({ id: rowId("p1", i), label, judgment: page1Rows[i].judgment })) },
        { title: `その2（${PAGE_TOPICS.p2}）`, items: PAGE2_ITEMS.map((label, i) => ({ id: rowId("p2", i), label, judgment: page2Rows[i].judgment })) },
    ]
    const goToConfirm = () => { closeSaveNotice(); jumpTo(CONFIRM_BOX_ID) }

    return (
        <div className="space-y-6" data-form-action-root>
            {/* 点検者が点検者一覧表と違うときの知らせ（録音 102・src/components/inspector-sync-notice.tsx） */}
            <InspectorSyncNotice
                current={{ name: inspectorName, company: inspectorCompany, address: inspectorAddress, tel: inspectorTel }}
                fromItiran={{ name: initial.inspector_name, company: initial.inspector_company, address: initial.inspector_address, tel: initial.inspector_tel }}
                onApply={(next) => {
                    if (next.name !== undefined) setInspectorName(next.name)
                    if (next.company !== undefined) setInspectorCompany(next.company)
                    if (next.address !== undefined) setInspectorAddress(next.address)
                    if (next.tel !== undefined) setInspectorTel(next.tel)
                }}
            />
            {/* ★様式の頭は案内だけ。「確かめました」とまとめて良は、表の最後の BekkiConfirmBox に（2026-12-26）。消火器は点検種別の欄も総合点検の行も無い */}
            <BekkiBulkGoodButton
                fresh={savedPayload == null}
                defaulted={judgmentsDefaulted}
                resumed={resumed}
                confirmed={confirmation === "done"}
                onDefaultedChange={setJudgmentsDefaulted}
                brief
                form="別記様式第1"
                sections={judgmentSections}
                onApply={applyGoodToBlanks}
            />
            {/* 不良内容・措置内容の候補（自由入力のまま・src/lib/defect-phrases.ts） */}
            <DefectPhraseDatalists />
            <Card id="place-basic" tabIndex={-1} className="scroll-mt-4 outline-none">
                <button
                    type="button"
                    onClick={() => setBasicInfoOpen((v) => !v)}
                    aria-expanded={basicInfoOpen}
                    aria-controls="shokaki-basic-info"
                    className="flex min-h-[60px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left md:px-6"
                >
                    <span className="min-w-0">
                        <span className="block text-sm text-slate-600">建物と点検者</span>
                        {!basicInfoOpen && (
                            <span className="block truncate text-base font-semibold text-slate-900">{formName}・{inspectorName}</span>
                        )}
                        {basicInfoBlank.length > 0 && (
                            <span className="flex items-center gap-1 text-sm text-amber-800">
                                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                                空の欄があります（{basicInfoBlank.join("・")}）
                            </span>
                        )}
                        {/* ★立会者は空でもよいので開かないが、空のまま気づかれないように見せる（共通ベースと同じ・2026-10-20） */}
                        {!basicInfoOpen && witness.trim() === "" && <span className="block text-sm text-slate-600">立会者は未入力です</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5 text-[15px] text-brand-700 underline underline-offset-4">
                        {basicInfoOpen ? "閉じる" : "見る・直す"}
                        <ChevronDown className={`h-4 w-4 transition-transform ${basicInfoOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                </button>
                {/* ★畳むのは hidden 属性（入力欄と値はそのまま残る） */}
                <CardContent id="shokaki-basic-info" hidden={!basicInfoOpen} className="space-y-5 pt-2">
                    <div className="grid md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <Label>名称</Label>
                            <Input aria-label="名称" value={formName} onChange={(e) => setFormName(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>所在地</Label>
                            <Input aria-label="所在地" value={location} onChange={(e) => setLocation(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>防火管理者</Label>
                            <Input aria-label="防火管理者" value={fireManager} onChange={(e) => setFireManager(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>立会者</Label>
                            <Input aria-label="立会者" value={witness} onChange={(e) => setWitness(e.target.value)} />
                        </div>
                    </div>

                    <div className="grid md:grid-cols-4 gap-4">
                        <div className="space-y-1 min-w-0">
                            <Label>点検期間（開始）</Label>
                            <Input aria-label="点検期間（開始）" type="date" className="min-w-0" value={toDateInputValue(periodStart)} onChange={(e) => setPeriodStart(e.target.value)} />
                        </div>
                        <div className="space-y-1 min-w-0">
                            <Label>点検期間（終了）</Label>
                            <Input aria-label="点検期間（終了）" type="date" className="min-w-0" value={toDateInputValue(periodEnd)} onChange={(e) => setPeriodEnd(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>点検者 氏名</Label>
                            <Input aria-label="点検者 氏名" value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>TEL</Label>
                            <Input aria-label="点検者の電話番号" type="tel" autoComplete="tel" value={inspectorTel} onChange={(e) => setInspectorTel(e.target.value)} />
                        </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <Label>点検者 所属会社</Label>
                            <Input aria-label="点検者 所属会社" value={inspectorCompany} onChange={(e) => setInspectorCompany(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>点検者 住所</Label>
                            <Input aria-label="点検者 住所" value={inspectorAddress} onChange={(e) => setInspectorAddress(e.target.value)} />
                        </div>
                    </div>
                </CardContent>
            </Card>

            <Card id="place-kinds" tabIndex={-1} className="scroll-mt-4 outline-none">
                <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
                    <CardTitle>消火器の種類</CardTitle>
                    <CardDescription className="text-sm text-slate-700">
                        この建物にある種類を選んで、下のボタンを押します。空の行に、まとめて入ります。
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0 md:p-6 md:pt-0">
                    <div role="group" aria-label="この建物にある消火器の種類" className="grid max-w-xl grid-cols-3 gap-2 md:grid-cols-6 md:gap-1.5">
                        {MARK_TYPES.map(({ key, label: typeLabel }) => (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={bulkMarks[key]}
                                onClick={() => { setBulkMarks((m) => ({ ...m, [key]: !m[key] })); setBulkMarksMessage(null) }}
                                className={`min-w-0 min-h-14 px-0 py-1 rounded-md border flex flex-col items-center justify-center leading-tight transition-colors ${bulkMarks[key] ? "bg-brand-600 border-brand-600 text-white" : "bg-white border-slate-300 text-slate-700"}`}
                            >
                                <span className="text-base font-bold">{key}</span>
                                <span className="text-[13px] md:text-[11px]"><KindName text={typeLabel} /></span>
                            </button>
                        ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button type="button" variant="outline" className={`min-h-14 w-full text-base disabled:opacity-60 md:min-h-11 md:w-auto ${MARKS.some((k) => bulkMarks[k]) ? "border-brand-600 bg-brand-600 text-white hover:bg-brand-700 hover:text-white" : ""}`} onClick={() => fillMarks(MARKS.filter((k) => bulkMarks[k]))} disabled={!MARKS.some((k) => bulkMarks[k])}>
                            選んだ種類を付ける
                        </Button>
                        {/* ★開き直すと上の A〜F は選ばれていないので、付けた種類が消えたように見える。付いている種類を書く */}
                        {/* ★「取り消す」が出ても高さを変えない（下の箱から埋めた瞬間に、上のここが伸びると画面が跳ねる） */}
                        <div className="flex min-h-12 w-full items-center justify-between gap-3 md:min-h-11 md:w-auto">
                            <span role="status" className="text-[15px] text-slate-700">{kindStatus}</span>
                            {lastFill && (
                                <button type="button" onClick={undoFill} className="inline-flex min-h-11 shrink-0 items-center px-1 text-[15px] font-medium underline underline-offset-4">
                                    取り消す
                                </button>
                            )}
                        </div>
                    </div>
                </CardContent>
            </Card>

            {renderItemTable("（その1）点検結果", "p1", PAGE1_ITEMS, page1Rows)}
            {/* ★種別（A〜F）が無いのは簡易消火用具の 2 行（外形・水量等・19〜）だけ。以前は 18 にしていて、
                「消火器の耐圧性能」の行でも種別を付けられなかった（雛形にはその行の A〜F の欄がある・2026-10-20 の記入漏れ点検） */}
            {renderItemTable("（その2）点検結果", "p2", PAGE2_ITEMS, page2Rows, P2_MARK_ROWS)}

            <BekkiConfirmBox
                state={confirmation}
                counts={countJudgments(judgmentSections)}
                onConfirm={markConfirmed}
                onUndo={markUnconfirmed}
                onFillBlanks={() => fillBlanksWithGood({ form: "別記様式第1", sections: judgmentSections, onApply: applyGoodToBlanks })}
                badRows={badRows}
                onGoRow={jumpTo}
                // ★移った先から戻れるように、帯の「確かめました」の知らせも出す
                notice={noMarkCount > 0 ? { text: "種類が空の行: ", count: `${noMarkCount} 行`, action: "種類を選ぶ", onPress: () => { setRemind(true); jumpTo("place-kinds") } } : null}
                fill={onlyKind ? { action: `空の行も、ぜんぶ ${onlyKind.key} ${onlyKind.label}にする`, onPress: () => setFilledFromBox(fillMarks([onlyKind.key]) ?? null) } : null}
                filled={filledFromBox && lastFill ? { text: filledFromBox, onUndo: undoFill } : null}
                question={<><span className="inline-block">消火器をぜんぶ</span><span className="inline-block">見終わりましたか？</span></>}
            />

            <Card id="place-notes" tabIndex={-1} className="scroll-mt-4 outline-none">
                <CardHeader>
                    <CardTitle>備考・測定機器・集計</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                    <div className="space-y-1">
                        <Label>備考</Label>
                        <Textarea aria-label="備考" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </div>

                    <DeviceTableInputs kind="plain" rows={deviceTableRows} onChange={updateDeviceTableRow} />

                    <div id="place-summary" tabIndex={-1} className="scroll-mt-4 space-y-3 border-t border-slate-200 pt-5 outline-none">
                    <h3 className="text-base font-bold">集計<span className="inline-block">（種類ごとの本数）</span></h3>
                    {/* Desktop: 集計テーブル（md 以上、現状維持） */}
                    <div className="hidden md:block overflow-x-auto border rounded-lg">
                        <table className="min-w-[760px] w-full text-sm">
                            <thead className="bg-slate-50">
                                <tr>
                                    <th className="p-2 border">器種名</th>
                                    <th className="p-2 border">設置数</th>
                                    <th className="p-2 border">点検数</th>
                                    <th className="p-2 border">合格数</th>
                                    <th className="p-2 border">要修理数</th>
                                    {/* ★様式（別記様式第1）の刷り込みは「廃棄数」。画面だけ「撤去数」だった（#18） */}
                                    <th className="p-2 border">廃棄数</th>
                                </tr>
                            </thead>
                            <tbody>
                                {summaryRows.map((row, idx) => (
                                    <tr key={idx}>
                                        <td className="p-1 border"><Input value={row.kind} onChange={(e) => updateSummary(idx, "kind", e.target.value)} /></td>
                                        <td className="p-1 border"><Input value={row.installed} onChange={(e) => updateSummary(idx, "installed", e.target.value)} /></td>
                                        <td className="p-1 border"><Input value={row.inspected} onChange={(e) => updateSummary(idx, "inspected", e.target.value)} /></td>
                                        <td className="p-1 border"><Input value={row.passed} onChange={(e) => updateSummary(idx, "passed", e.target.value)} /></td>
                                        <td className="p-1 border"><Input value={row.repair_needed} onChange={(e) => updateSummary(idx, "repair_needed", e.target.value)} /></td>
                                        <td className="p-1 border"><Input value={row.removed} onChange={(e) => updateSummary(idx, "removed", e.target.value)} /></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile: 集計を器種別カードに（md 未満） */}
                    <div className="md:hidden space-y-3">
                        {summaryRows.slice(0, summaryShown).map((row, idx) => (
                            <div key={`summary-mobile-${idx}`} className="border rounded-lg p-3 space-y-2 bg-white">
                                <p className="text-[15px] font-bold">{idx + 1} 種類目</p>
                                <div className="space-y-1">
                                    <span className="text-sm text-slate-700">器種名</span>
                                    <Input
                                        value={row.kind}
                                        onChange={(e) => updateSummary(idx, "kind", e.target.value)}
                                        className="h-12 text-base"
                                        aria-label={`${idx + 1} 種類目の器種名`}
                                    />
                                </div>
                                <div className="grid grid-cols-3 gap-2">
                                    {([
                                        ["installed", "設置数"],
                                        ["inspected", "点検数"],
                                        ["passed", "合格数"],
                                        ["repair_needed", "要修理数"],
                                        ["removed", "廃棄数"],
                                    ] as const).map(([field, fieldLabel]) => (
                                        <div key={field} className="space-y-1">
                                            <span className="text-sm text-slate-700">{fieldLabel}</span>
                                            <Input
                                                inputMode="numeric"
                                                value={row[field]}
                                                onChange={(e) => updateSummary(idx, field, e.target.value)}
                                                className="h-12 text-base"
                                                aria-label={`${idx + 1} 種類目の${fieldLabel}`}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                        {summaryShown < summaryRows.length && (
                            <Button type="button" variant="outline" className="min-h-11 w-full text-base" onClick={() => setSummaryOpen(summaryShown + 1)}>
                                <Plus className="mr-1 h-4 w-4" aria-hidden="true" />種類を足す
                            </Button>
                        )}
                    </div>
                    </div>
                </CardContent>
            </Card>

            {/* 点検写真 */}
            <Card id="place-photos" tabIndex={-1} className="scroll-mt-4 outline-none">
                <CardContent className="pt-6">
                    <CameraInput itiranId={itiranId} />
                </CardContent>
            </Card>

            <div className="flex flex-wrap items-center gap-3">
                <Button type="button" onClick={handleSave} disabled={busy} className={SAVE_BUTTON}>
                    {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                    保存
                </Button>
                <Button type="button" onClick={handlePreview} disabled={busy} className={PREVIEW_BUTTON}>
                    {loadingPreview ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Eye className="w-4 h-4 mr-2" />}
                    プレビュー
                </Button>
                <Button type="button" onClick={handleDownload} disabled={busy} className={DOWNLOAD_BUTTON}>
                    {loadingDownload ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileDown className="w-4 h-4 mr-2" />}
                    PDFダウンロード
                </Button>
                {saveMessage && <span className="text-sm text-slate-500">{saveMessage}</span>}
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <SaveNotice info={saveNotice} unconfirmed={confirmation === "todo"} confirmed={confirmation === "done" ? `確かめ済みです（否 ${badRows.length} 行）` : null} next={next} onGo={goToConfirm} onClose={closeSaveNotice} />
            {/* スマホの画面下の帯（保存・プレビュー・行をさがす・保存の状態・確かめ忘れ） */}
            <FormActionBar onSave={handleSave} onPreview={handlePreview} busy={busy} saving={saving} previewing={loadingPreview} message={saveMessage} finder={finder} reminder={remind && confirmation === "todo" ? { text: "「確かめました」がまだです", onPress: goToConfirm } : null} goal={!remind && confirmation === "todo" ? { text: "最後の確かめへ", onPress: goToConfirm } : null} next={remind && confirmation !== "todo" && !unsent ? { href: next.href, text: "次へ進む" } : null} error={error} />
        </div>
    )
}
