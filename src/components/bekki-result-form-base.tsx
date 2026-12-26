"use client"

import { isBekkiHeadingLabel } from "@/lib/bekki-heading-row"
import { BekkiHeadingCard, BekkiHeadingTableRow } from "@/components/bekki-heading-row"
import { bekkiPeriodDefault } from "@/lib/bekki-period"
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { BEKKI_ROW_NOTES } from "@/lib/bekki-row-notes"
import { WRAP_CLS, bindLabelBreaks } from "@/components/row-label"
import { RowNote } from "@/components/row-note"
import { Button } from "@/components/ui/button"
import { DOWNLOAD_BUTTON, PREVIEW_BUTTON, SAVE_BUTTON } from "@/lib/action-button"
import { Input } from "@/components/ui/input"
import { BekkiInspectionTypeInput } from "@/components/bekki-inspection-type-input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { AlertTriangle, CheckCheck, ChevronDown, Eye, FileDown, Loader2, Save, WifiOff } from "lucide-react"
import { toast } from "sonner"
import { friendlyError } from "@/lib/error-messages"
import { useFormDraft } from "@/hooks/use-form-draft"
import { NOT_SAVED_ANYWHERE, RESTORED_FROM_DEVICE, SAVED_ON_DEVICE_SHORT } from "@/lib/draft-messages"
import { toDateInputValue, formatJstShort, formatJstTime } from "@/lib/date-utils"
import { BEKKI_KIKI_ONLY_INSPECTION_TYPE, bekkiInspectionTypeDefault } from "@/lib/bekki-inspection-type"
import {
    resolveDeviceTable,
    type DeviceTableKind,
    type DeviceTableRow,
} from "@/lib/bekki-device-table"
import CameraInput from "@/components/camera-input"
import JudgmentButtons from "@/components/judgment-buttons"
import DeviceTableInputs from "@/components/device-table-inputs"
import CopyTextFromPhotoHint from "@/components/copy-text-from-photo-hint"
import { NameplatePairButtons } from "@/components/nameplate-read-button"
import { nameplateFieldPairs } from "@/lib/nameplate-apply"
import {
    normalizeBekkiInspectorNameForPayload,
    normalizeBekkiInspectorNameForState,
    normalizeBekkiWitnessForPayload,
    normalizeBekkiWitnessForState,
} from "@/lib/bekki-form-normalization"
import { bekkiWitnessInitial } from "@/lib/bekki-witness"
import { pdfErrorText } from "@/lib/pdf-request-error"
import { fetchPdf } from "@/lib/pdf-client"
import { PDF_FIT_FRAGMENT, openInAppPdfPreview, prefersInAppPdfViewer } from "@/lib/pdf-preview-mode"

import { hydrateRows, splitLegacyHoseRow, type BekkiRowState } from "@/lib/bekki-row-state"
import CylinderTable from "@/components/cylinder-table"
import { readCylinderTable, type CylinderRow, type CylinderTableConfig } from "@/lib/cylinder-table"
import { stripRowsCoveredByHeaders, type MeasureHeader } from "@/lib/measure-headers"
import { soukatsuPdfGate } from "@/lib/pdf-gate-client"
import { applyBulkGood, bekkiFormNameOfApiRoute, countJudgments, isKikiOnlyInspection, kikiOnlySogo, planBulkGood, sogoRowIndexes } from "@/lib/bekki-bulk-good"
import { BekkiBulkGoodButton, fillBlanksWithGood } from "@/components/bekki-bulk-good-button"
import { BekkiConfirmBox, CONFIRM_BOX_ID, type BadRow } from "@/components/bekki-confirm-box"
import { confirmState, isJudgmentsDefaulted, judgmentsConfirmedFor } from "@/lib/bekki-default-good"
import { isContentShown, isUnitRow, unitFieldName } from "@/lib/bekki-content-rows"
import { splitRowName } from "@/lib/bekki-row-name"
import { DefectPhraseButtons, KindFoldButton, OptionalField, useOpenKindRows } from "@/components/field-touch-inputs"
import { RowFinderSheet, jumpTo, type FinderGroup } from "@/components/row-finder"
import { SaveNotice, type SaveNoticeInfo } from "@/components/save-notice"
import { useReturnToRow } from "@/hooks/use-return-to-row"
import { defectPhraseListId } from "@/lib/defect-phrases"
import { DefectPhraseDatalists } from "@/components/defect-phrase-datalists"
import { BekkiChoiceCheckboxes } from "@/components/bekki-choice-checkboxes"
import { choiceRowsOf, type ChoiceRow } from "@/lib/bekki-choice-rows"
import { CODE_INPUT_PROPS } from "@/lib/code-input-props"
import { useAutoSave } from "@/hooks/use-auto-save"
import FormActionBar from "@/components/form-action-bar"
import InspectorSyncNotice from "@/components/inspector-sync-notice"
import { changeRowField } from "@/lib/judgment-change"
export type { BekkiRowState } from "@/lib/bekki-row-state"

export type BekkiDeviceState = {
    name: string
    model: string
    calibrated_at: string
    maker: string
}

export type BekkiPageRowsKey = "page1_rows" | "page2_rows" | "page3_rows" | "page4_rows" | "page5_rows"

export type BekkiBasePayload = {
    /** ★判定が初期値（良）のままか（2026-10-20・録音 102・src/lib/bekki-default-good.ts） */
    judgments_defaulted?: boolean
    /** 「確かめました」を押した点検の ID（2026-12-26・src/lib/bekki-default-good.ts） */
    judgments_confirmed_for?: string | null
    form_name: string
    fire_manager: string
    witness: string
    location: string
    inspection_type: string
    period_start: string
    period_end: string
    inspector_name: string
    inspector_company: string
    inspector_address: string
    inspector_tel: string
    notes: string
    /** 古い保存の形（いまは常に空で保存する） */
    device1: BekkiDeviceState
    device2: BekkiDeviceState
    /** 紙の表どおりの測定機器（lib/bekki-device-table.ts） */
    device_table: DeviceTableRow[]
    /** 設備情報。★別記2〜8 には無い（payload の一番上の名前で持つ・Props の extraFieldsOnTop） */
    extra_fields?: Record<string, string>
    page1_rows?: BekkiRowState[]
    page2_rows?: BekkiRowState[]
    page3_rows?: BekkiRowState[]
    page4_rows?: BekkiRowState[]
    /** 別記3 は 5 つ目の表。別記6・7・8 は容器ごとの点検結果（src/lib/cylinder-table.ts） */
    page5_rows?: BekkiRowState[] | CylinderRow[]
    /** 容器ごとの点検結果の、測定の列の見出し（src/lib/measure-headers.ts） */
    measure_headers?: MeasureHeader[]
}

type SectionConfig = {
    key: BekkiPageRowsKey
    title: string
    labels: readonly string[]
    currentValueRowIndex?: number  // 1行に空欄が2つある行のインデックス（既定は電圧計・電流計）
    /**
     * currentValueRowIndex の行の入力欄の見出しと単位。
     * ★既定は電圧計・電流計。様式12の感度範囲「－○％〜＋○％」のように
     *   意味も単位も違う行があり、既定のままだと点検者に電圧を書かせてしまう。
     */
    currentValueFields?: {
        first: string; firstUnit: string
        second: string; secondUnit: string
    }
    splitTypeCapacity?: boolean    // 種別容量を避難口/通路/客席の3列入力にする（様式16）
    pumpPerfRowIndex?: number      // ポンプ性能行: 吐出圧力(content)/吐出量(flow_value) の2欄入力
    hoseRowIndexes?: readonly number[]  // ホース行: 長さ(content)/本数(hose_count)/口径(nozzle_dia) の3列入力
    /** ホース行の以前の保存「長さ/本数/口径」（1 つの欄）を、読むときに 3 つへ分ける（別記2） */
    legacyHoseText?: boolean
    /**
     * その行を描画しない条件。★labels は絞らないこと。
     *   labels の配列位置がそのまま payload の行インデックスなので、配列を絞ると
     *   hydrateRows(labels.length) で末尾が切り捨てられ、idx がずれて
     *   選択肢の欄 / BEKKI_ROW_NOTES も別の行に付く（サイレントなデータ破壊）。
     *   ＝ 行数と idx は従来どおりのまま、描画だけを飛ばす。
     *   未指定なら全行を描く（既存16様式の挙動は変わらない）。
     * ★extraFields は画面の今の設備情報（保存済みの値ではない）。PDF は今の値で行を消すので、画面もそろえる
     */
    hiddenRow?: (label: string, idx: number, extraFields: Record<string, string>) => boolean
    /** hiddenRow で実際に行を隠したときだけ、セクション見出しの下に出す説明。 */
    hiddenRowNotice?: string
}

type ExtraFieldConfig = {
    key: string
    label: string
    /** 入力欄の薄い字。★"checkbox" では使わない（説明は checkboxNote） */
    placeholder?: string
    /**
     * "checkbox" の下に出す説明（★チェックの有無で出し分ける・2026-11-08 定期テスト 22）。
     *   以前は placeholder を流用していて、チェックしていなくても「チェックしたときの文」が出ていた。
     */
    checkboxNote?: (checked: boolean) => string
    /**
     * 入力の種類。未指定は "text"（既存の16様式はすべてこれ＝挙動不変）。
     * ★"checkbox" でも保存形は string のまま（"1" = オン / "" = オフ）。
     *   payload の extra_fields は Record<string, string> で、DB列も全様式が共有している。
     *   ここを string | boolean にすると16様式ぶんの読み書きと保存済みデータに波及するため、
     *   型は変えず値の表現だけで表す。空文字がオフ＝未入力と同じ falsy になり、
     *   既存の coerceString による復元もそのまま通る。
     * "choice" は様式の語を○で囲む欄（choice を渡す）。"carried" は画面に欄を出さず、保存の値を持ち回るだけ
     */
    type?: "text" | "checkbox" | "choice" | "carried"
    /** "choice"（様式の語を○で囲む欄）の選択肢 */
    choice?: ChoiceRow
    /** 保存に無いときの値 */
    fallback?: string
    /** 英数字の番号の欄（型式等の *_model は指定が無くてもそうなる） */
    code?: boolean
    /** 銘板の撮影の組（*_maker と *_model）に入れない（製造者名と型式が別の物のとき） */
    noNameplate?: boolean
}

/** チェックボックス型 extraField のオン判定（保存形が string なので1箇所に閉じる）。 */
const isExtraChecked = (value: string | undefined): boolean => value === "1"

/** 圧力スイッチの行（刷り込みが「設定圧力 MPa ／ 作動圧力 MPa」の 2 つの空欄・別記3〜5） */
export const PRESSURE_SWITCH_FIELDS = { first: "設定圧力(MPa)", firstUnit: "MPa", second: "作動圧力(MPa)", secondUnit: "MPa" } as const

/** 様式ごとの部品（〇〇-form.tsx）が、ページから受け取って渡すもの */
export type BekkiFormProps = Pick<Props, "initial" | "soukatsuId" | "itiranId" | "propertyId" | "savedPayload" | "savedUpdatedAt" | "next">

interface Props {
    iframeTitle: string
    apiPath: string
    dbTable: string
    downloadFilenamePrefix: string
    initial: {
        building_name?: string | null
        building_address?: string | null
        notifier_name?: string | null
        fire_manager_name?: string | null
        inspector_name?: string | null
        /** 点検者一覧の点検者1の所属会社・住所・TEL（#17）。src/lib/inspector-helpers.ts の bekkiInspectorInitial */
        inspector_company?: string | null
        inspector_address?: string | null
        inspector_tel?: string | null
        inspection_date?: string | null
        /** 総括表の点検期間。別記の期間の初期値にする（src/lib/bekki-period.ts） */
        inspection_period_start?: string | null
        inspection_period_end?: string | null
        /** 総括表の設備の行から引き継いだ立会者（点検票に保存が無いときの初期値・src/lib/bekki-witness.ts） */
        witness?: string | null
        /** 総括表の点検種別。別記の既定にする（無ければ「機器・総合」）。src/lib/bekki-inspection-type.ts */
        inspection_type?: string | null
    }
    soukatsuId: string
    itiranId: string
    propertyId?: string | null
    savedPayload?: Partial<BekkiBasePayload> | null
    savedUpdatedAt?: string | null
    sections: readonly SectionConfig[]
    extraFields?: readonly ExtraFieldConfig[]
    extraFieldsTitle?: string
    /**
     * 設備情報を payload の一番上の名前（pump_maker など）で保存する（別記2〜8）。
     * ★前からこの名前で保存してあり、PDF を作る側・前の複製・結果出力の検査が読む。extra_fields には入れない
     */
    extraFieldsOnTop?: boolean
    /** 容器ごとの点検結果（別記6・7・8 の その5） */
    cylinders?: CylinderTableConfig
    notesCardTitle?: string
    notesRows?: number
    /**
     * 測定機器の表の種類（lib/bekki-device-table.ts）。
     * 11の1・11の2 は機器名が刷り込んであり、紙の表どおりの 10 行（刷り込みの行は機器名なし・空欄の行は機器名から）で入れる（#23）。
     * ほかの様式は既定の plain（紙の 3 行 × 左右の 6 台・2026-10-20。以前は「機器名つき2行」で 2 台まで）
     */
    deviceTable?: DeviceTableKind
    /**
     * 点検種別の欄に「機器」しか刷られていない様式（第13・16・17・19・21・22）。
     * ★選ぶ欄を出さず「機器点検」に固める（総括表が総合点検でも・定期テスト 第7回 60）
     */
    kikiOnly?: boolean
    /** 次の点検票（無ければ結果出力）。「保存しました」の知らせに出す */
    next: { href: string; label: string }
}


const createEmptyDevice = (): BekkiDeviceState => ({
    name: "",
    model: "",
    calibrated_at: "",
    maker: "",
})

const coerceString = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback)


/** 「保存済み 16:04」。読めなければ null */
const savedLabel = (value?: string | null) => {
    const at = value ? formatJstShort(value) : ""
    return at ? `保存済み ${at}` : null
}

const rowId = (key: BekkiPageRowsKey, idx: number) => `row-${key}-${idx}`

const UNIT_TEXT = "shrink-0 whitespace-nowrap text-xs text-muted-foreground"

const EMPTY_ROWS = (): Record<BekkiPageRowsKey, BekkiRowState[]> => ({ page1_rows: [], page2_rows: [], page3_rows: [], page4_rows: [], page5_rows: [] })

/** 保存（または端末の控え）から、表ごとの行を作る */
const readRows = (sections: readonly SectionConfig[], source: Partial<BekkiBasePayload>) => {
    const next = EMPTY_ROWS()
    for (const section of sections) {
        next[section.key] = hydrateRows(section.labels.length, source[section.key] as unknown[] | undefined)
            .map((row, i) => (section.legacyHoseText && section.hoseRowIndexes?.includes(i) ? splitLegacyHoseRow(row) : row))
    }
    return next
}

/** 「種別・容量等の内容」の欄（2〜3 個に分かれる行がある） */
type ContentField = { field: keyof BekkiRowState; name: string; inputMode?: "decimal" | "numeric" }

export default function BekkiResultFormBase({
    apiPath,
    dbTable,
    downloadFilenamePrefix,
    initial,
    soukatsuId,
    itiranId,
    propertyId,
    savedPayload,
    savedUpdatedAt,
    sections,
    extraFields = [],
    extraFieldsTitle = "設備情報",
    extraFieldsOnTop = false,
    cylinders,
    notesCardTitle = "備考・測定機器",
    notesRows = 4,
    deviceTable = "plain",
    kikiOnly = false,
    next,
}: Props) {
    const saved = savedPayload ?? {}

    const [formName, setFormName] = useState(coerceString(saved.form_name, initial.building_name ?? ""))
    const [fireManager, setFireManager] = useState(coerceString(saved.fire_manager, initial.fire_manager_name ?? ""))
    const [witness, setWitness] = useState(normalizeBekkiWitnessForState(bekkiWitnessInitial(saved.witness, initial.witness)))
    const [location, setLocation] = useState(coerceString(saved.location, initial.building_address ?? ""))
    const [inspectionType, setInspectionType] = useState(coerceString(saved.inspection_type, bekkiInspectionTypeDefault(initial.inspection_type)))
    // ★「機器」だけの様式は、保存済みの値・総括表の値に関係なく「機器点検」（定期テスト 第7回 60）
    const shownInspectionType = kikiOnly ? BEKKI_KIKI_ONLY_INSPECTION_TYPE : inspectionType
    const [periodStart, setPeriodStart] = useState(coerceString(saved.period_start, bekkiPeriodDefault(initial).start))
    const [periodEnd, setPeriodEnd] = useState(coerceString(saved.period_end, bekkiPeriodDefault(initial).end))
    const [inspectorName, setInspectorName] = useState(normalizeBekkiInspectorNameForState(coerceString(saved.inspector_name, initial.inspector_name ?? "")))
    const [inspectorCompany, setInspectorCompany] = useState(coerceString(saved.inspector_company, initial.inspector_company ?? ""))
    const [inspectorAddress, setInspectorAddress] = useState(coerceString(saved.inspector_address, initial.inspector_address ?? ""))
    const [inspectorTel, setInspectorTel] = useState(coerceString(saved.inspector_tel, initial.inspector_tel ?? ""))
    const [notes, setNotes] = useState(coerceString(saved.notes))
    // ★古い保存（device1/device2）は表の行へ振り分けて読む（ルートと同じ関数）
    const [deviceTableRows, setDeviceTableRows] = useState<DeviceTableRow[]>(() => resolveDeviceTable(saved, deviceTable))
    const updateDeviceTableRow = (index: number, field: keyof DeviceTableRow, value: string) =>
        setDeviceTableRows((rows) => rows.map((r, i) => (i === index ? { ...r, [field]: value } : r)))

    const readExtraFields = (source: Partial<BekkiBasePayload>): Record<string, string> => {
        const values = (extraFieldsOnTop ? source : source.extra_fields ?? {}) as Record<string, unknown>
        return Object.fromEntries(extraFields.map((f) => [f.key, coerceString(values[f.key], f.fallback)]))
    }
    const [extraFieldValues, setExtraFieldValues] = useState(() => readExtraFields(saved))

    const [rowsByKey, setRowsByKey] = useState(() => readRows(sections, saved))
    const [cylinderTable, setCylinderTable] = useState(() => readCylinderTable(cylinders, saved))

    // ★基本情報（名称・所在地・点検種別・期間・点検者）は総括表・点検者一覧から自動で入る。
    //   入っていれば最初は畳み、判定表を先に見せる（2026-10-19 打合せ #101）。開けば今までどおり直せる。
    //   ★開閉は最初の 1 回だけ決める。入力のたびに決め直すと、最後の 1 文字を入れた瞬間に畳まれて入力中の欄が消える。
    //   防火管理者・立会者・TEL・所属会社・住所は空が正しいことがある（物件に防火管理者が無い等）ので数えない。
    const basicInfoBlank = ([
        ["名称", formName], ["所在地", location], ["点検種別", shownInspectionType],
        ["点検年月日（開始）", periodStart], ["点検年月日（終了）", periodEnd], ["点検者氏名", inspectorName],
    ] as const).filter(([, v]) => v.trim() === "").map(([label]) => label)
    const [basicInfoOpen, setBasicInfoOpen] = useState(() => basicInfoBlank.length > 0)

    // ★判定の初期値「良」（2026-10-20・録音 102）。新しい様式は開いたときにボタンの部品が入れ、印を立てる
    const [judgmentsDefaulted, setJudgmentsDefaulted] = useState(() => isJudgmentsDefaulted(saved))
    // ★「確かめました」の記録（決まりは src/lib/bekki-default-good.ts の confirmState）
    const [confirmedFor, setConfirmedFor] = useState(() => judgmentsConfirmedFor(saved))
    const confirmation = confirmState(judgmentsDefaulted, confirmedFor, itiranId)
    const markConfirmed = () => { setJudgmentsDefaulted(false); setConfirmedFor(itiranId) }
    /** 見ていない行・空欄の行ができたとき、取り消したとき。「初期値のまま」に戻す（出力前の確認にも出る） */
    const markUnconfirmed = () => { setJudgmentsDefaulted(true); setConfirmedFor(null) }

    const [saving, setSaving] = useState(false)
    const [loadingPreview, setLoadingPreview] = useState(false)
    const [loadingDownload, setLoadingDownload] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saveMessage, setSaveMessage] = useState<string | null>(savedLabel(savedUpdatedAt))
    /** 「保存」を押したときの大きな知らせ */
    const [saveNotice, setSaveNotice] = useState<SaveNoticeInfo | null>(null)
    const closeSaveNotice = useCallback(() => setSaveNotice(null), [])
    /** 帯の「確かめました」の知らせ・「次へ進む」を出すか（新しく開いて、まだ保存していないうちは出さない） */
    const [remind, setRemind] = useState(savedPayload != null)
    /** 端末にだけあって、まだ送れていないか（圏外では次の画面が開かず行き止まりになるので、「次へ進む」を出さない） */
    const [unsent, setUnsent] = useState(false)
    /** 前に書いたものが入っているか（案内の文を替える） */
    const [resumed, setResumed] = useState(savedPayload != null)
    /** 端末の控えを見終わったか（読み直しのあと、最後に触った行へ戻すのはそのあと） */
    const [restored, setRestored] = useState(false)
    useReturnToRow(restored)

    const hasPage5Rows = sections.some((s) => s.key === "page5_rows")
    const payload = useMemo<BekkiBasePayload>(() => ({
        judgments_defaulted: judgmentsDefaulted,
        judgments_confirmed_for: confirmedFor,
        form_name: formName,
        fire_manager: fireManager,
        witness: normalizeBekkiWitnessForPayload(witness),
        location,
        inspection_type: shownInspectionType,
        period_start: periodStart,
        period_end: periodEnd,
        inspector_name: normalizeBekkiInspectorNameForPayload(inspectorName),
        inspector_company: inspectorCompany,
        inspector_address: inspectorAddress,
        inspector_tel: inspectorTel,
        notes,
        // ★古い2行は空にして保存する（同じ機器を二重に持たない・ルートは device_table を読む）
        device1: createEmptyDevice(),
        device2: createEmptyDevice(),
        device_table: deviceTableRows,
        ...(extraFieldsOnTop ? extraFieldValues : { extra_fields: extraFieldValues }),
        page1_rows: rowsByKey.page1_rows,
        page2_rows: rowsByKey.page2_rows,
        page3_rows: rowsByKey.page3_rows,
        page4_rows: rowsByKey.page4_rows,
        ...(hasPage5Rows ? { page5_rows: rowsByKey.page5_rows } : {}),
        ...(cylinders ? { page5_rows: stripRowsCoveredByHeaders(cylinderTable.rows, cylinderTable.headers), measure_headers: cylinderTable.headers } : {}),
    }), [
        confirmedFor,
        cylinders,
        cylinderTable,
        deviceTableRows,
        extraFieldsOnTop,
        extraFieldValues,
        fireManager,
        formName,
        hasPage5Rows,
        shownInspectionType,
        inspectorAddress,
        inspectorCompany,
        inspectorName,
        inspectorTel,
        judgmentsDefaulted,
        location,
        notes,
        periodEnd,
        periodStart,
        rowsByKey,
        witness,
    ])

    // ★保存の順番（端末 → サーバー）と、控えの決まりは src/hooks/use-form-draft.ts
    const { save, findNewer } = useFormDraft({ dbTable, itiranId, soukatsuId, propertyId, payload, savedPayload, savedUpdatedAt })

    /** @returns 残せた場所（server・device・none）。残せなければ false。byUser … 本人がボタンを押した（自動保存と区別する） */
    const persistDraft = useCallback(async (clearMessage = true, byUser = clearMessage) => {
        setError(null)
        if (clearMessage) setSaveMessage(null)

        const result = await save({ byUser })
        if (result.where === "failed") {
            const msg = !result.error
                ? NOT_SAVED_ANYWHERE
                : result.error.message.includes(dbTable)
                    ? "保存テーブルが未作成です。SQLをSupabaseで実行してください。"
                    : friendlyError(result.error)
            setError(msg)
            toast.error(msg)
            return false
        }
        setUnsent(result.where === "device")
        if (result.where === "device") setSaveMessage(SAVED_ON_DEVICE_SHORT)
        if (result.where === "server") setSaveMessage(`保存済み ${formatJstTime(new Date())}`)
        return result.where
    }, [dbTable, save])

    const handleSave = useCallback(async () => {
        setSaving(true)
        setSaveNotice(null)
        const where = await persistDraft()
        setSaving(false)
        setRemind(true)
        if (where === "server" || where === "device") setSaveNotice({ at: Date.now(), where })
    }, [persistDraft])

    const generatePdfBlob = useCallback(async () => {
        const { blob } = await fetchPdf(apiPath, payload)
        return blob
    }, [apiPath, payload])

    const handlePreview = useCallback(async () => {
        // ★スマホ・タブレットはアプリの中で、ページ全体が見える形で出す（src/lib/pdf-preview-mode.ts）
        if (prefersInAppPdfViewer() && openInAppPdfPreview({ title: `${downloadFilenamePrefix}のプレビュー`, load: generatePdfBlob })) return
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
    }, [downloadFilenamePrefix, generatePdfBlob])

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
            const savedOk = await persistDraft(false, true)
            if (!savedOk) return

            const blob = await generatePdfBlob()
            const url = window.URL.createObjectURL(blob)
            const a = document.createElement("a")
            a.href = url
            a.download = `${downloadFilenamePrefix}_${formName || "bekki"}.pdf`
            document.body.appendChild(a)
            a.click()
            a.remove()
            window.URL.revokeObjectURL(url)
        } catch (err) {
            setError(pdfErrorText(err, "PDFダウンロードに失敗しました。"))
        } finally {
            setLoadingDownload(false)
        }
    }, [downloadFilenamePrefix, formName, generatePdfBlob, persistDraft, soukatsuId])

    // Keep a stable ref to the latest persistDraft
    const persistDraftRef = useRef(persistDraft)
    useEffect(() => { persistDraftRef.current = persistDraft }, [persistDraft])

    // 自動保存: 入力が止まって 5 秒後と、別のアプリに切り替えた瞬間（src/hooks/use-auto-save.ts）
    useAutoSave(payload, () => persistDraftRef.current(false), () => setSaveMessage(`自動保存済み ${formatJstTime(new Date())}`))

    // 復元完了フラグ: 復元前の自動保存（StrictMode の擬似アンマウントや復元前の離脱）で
    // 新しいローカル下書きをサーバー初期値で上書きしないためのガード。
    const restoreReadyRef = useRef(false)

    // Auto-save on unmount (navigation away)。復元が完了するまでは保存しない。
    useEffect(() => {
        return () => { if (restoreReadyRef.current) persistDraftRef.current(false) }
    }, [])

    // 控えの復元: 画面が読んだ保存より新しい控えがあれば、初期化後に戻す（src/hooks/use-form-draft.ts の findNewer）。
    // 完了後に restoreReadyRef を立て、以降の自動保存（unmount 等）を許可する。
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
                setInspectionType(coerceString(p.inspection_type, bekkiInspectionTypeDefault(initial.inspection_type)))
                setPeriodStart(coerceString(p.period_start, bekkiPeriodDefault(initial).start))
                setPeriodEnd(coerceString(p.period_end, bekkiPeriodDefault(initial).end))
                setInspectorName(normalizeBekkiInspectorNameForState(coerceString(p.inspector_name, initial.inspector_name ?? "")))
                setInspectorCompany(coerceString(p.inspector_company, initial.inspector_company ?? ""))
                setInspectorAddress(coerceString(p.inspector_address, initial.inspector_address ?? ""))
                setInspectorTel(coerceString(p.inspector_tel, initial.inspector_tel ?? ""))
                setNotes(coerceString(p.notes))
                setDeviceTableRows(resolveDeviceTable(p, deviceTable))
                setExtraFieldValues(readExtraFields(p))
                setRowsByKey(readRows(sections, p))
                setCylinderTable(readCylinderTable(cylinders, p))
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

    const form = bekkiFormNameOfApiRoute(apiPath) ?? apiPath
    // ★畳む行（hiddenRow）は、画面の今の設備情報で決める（PDF も今の値で行を消す）
    const judgmentSections = sections.map((s) => ({ key: s.key, labels: s.labels, rows: rowsByKey[s.key], hiddenRow: (label: string, idx: number) => s.hiddenRow?.(label, idx, extraFieldValues) ?? false }))
    /** 総合点検の行（表ごとの添字）。★機器点検だけのときは空欄のままでよいので、空欄として数えない・知らせない */
    const sogoRows = Object.fromEntries(sections.map((s) => [s.key, sogoRowIndexes(form, s.key, s.labels)]))
    const sogo = kikiOnlySogo(form, shownInspectionType, judgmentSections)
    /** 空欄のままでよい行か */
    const mayStayBlank = (key: BekkiPageRowsKey, idx: number) => sogo !== null && sogoRows[key].has(idx)

    const updateRowField = (key: BekkiPageRowsKey, index: number, field: keyof BekkiRowState, value: string) => {
        setRowsByKey((prev) => ({
            ...prev,
            [key]: prev[key].map((row, i) => (i === index ? changeRowField(row, field, value) : row)),
        }))
        // ★確かめたあとに空欄に戻したら、確かめ済みを外す（押し間違いで空いた行が「確かめ済み」のまま紙に出ない）
        if (field === "judgment" && value === "" && confirmation === "done" && !mayStayBlank(key, index)) {
            markUnconfirmed()
            setRemind(true)
        }
    }

    /** ★確かめたあとで見直す行ができたら、確かめ済みを外す。人が欄を変えたときだけ（端末の控えを戻したときは外さない） */
    const unconfirmIf = (needsReview: boolean) => {
        if (!needsReview || confirmation !== "done") return
        markUnconfirmed()
        setRemind(true)
    }
    const changeInspectionType = (next: string) => {
        setInspectionType(next)
        // ★機器点検に変えて、総合点検の行に「良」が残るときも外す（していない点検に○が付く。知らせは確かめの箱にあるので、帯から行けるようにする）
        const goodLeft = kikiOnlySogo(form, next, judgmentSections)?.goodCount ?? 0
        unconfirmIf(sogo === null ? goodLeft > 0 : !isKikiOnlyInspection(next))
    }
    const changeExtraField = (key: string, value: string) => {
        const next = { ...extraFieldValues, [key]: value }
        setExtraFieldValues((prev) => ({ ...prev, [key]: value }))
        unconfirmIf(sections.some((s) => s.labels.some((l, i) => s.hiddenRow?.(l, i, extraFieldValues) && !s.hiddenRow(l, i, next))))
    }
    /** 機器点検だけなのに総合点検の行に残っている「良」を、空欄に戻す（★「否」の行は書いた中身があるので触らない） */
    const clearSogoGood = () => {
        if (!sogo) return
        const { good } = sogo
        setRowsByKey((prev) => {
            const next = { ...prev }
            for (const s of sections) next[s.key] = prev[s.key].map((row, i) => (good[s.key]?.includes(i) ? { ...row, judgment: "" } : row))
            return next
        })
    }

    // 選択肢の欄（刷り込みの語を○で囲む行）。定義は src/lib/bekki-choice-rows.ts（ルートの label と突き合わせ済み）。
    // 選択語は content に空白区切りで保存され、ルートの drawChoiceCircle（content.includes）がそのまま○を描く。
    // ★以前は様式ごとに choiceRows を渡す形で、別記11の1 の感知器の行にしか無かった（2026-10-20）
    const choiceRowAt = (key: BekkiPageRowsKey, idx: number) => choiceRowsOf(apiPath, key)?.[idx]
    const renderChoiceCheckboxes = (section: SectionConfig, idx: number, row: ChoiceRow, label: string, tall = false) => (
        <BekkiChoiceCheckboxes
            row={row}
            value={rowsByKey[section.key]?.[idx]?.content ?? ""}
            onChange={(next) => updateRowField(section.key, idx, "content", next)}
            ariaLabel={`${label}（選択）`}
            tall={tall}
        />
    )

    // 「この様式の空欄をすべて良にする」: 全部の表に同じ規則（src/lib/bekki-bulk-good.ts）。
    // ★機器点検だけのときは総合点検の行に入れない。画面で畳んでいる行（hiddenRow）にも入れない
    /** ★まとめて「良」を入れた行は、だれも見ていない。確かめ済みを外す */
    const applyGoodToBlanks = (targets: Record<string, number[]>) => {
        setRowsByKey((prev) => {
            const next = { ...prev }
            for (const section of sections) next[section.key] = applyBulkGood(prev[section.key], targets[section.key])
            return next
        })
        markUnconfirmed()
    }

    /** 「この表の空欄を良にする」で入れる行。★様式全体のボタンと同じ決まり（見出し行・畳んでいる行・機器点検だけのときの総合点検の行には入れない） */
    const planOfTable = (key: BekkiPageRowsKey) => planBulkGood(form, shownInspectionType, judgmentSections.filter((s) => s.key === key))
    const markAllGood = (key: BekkiPageRowsKey) => {
        const targets = planOfTable(key).targets[key]
        setRowsByKey((prev) => ({ ...prev, [key]: applyBulkGood(prev[key], targets) }))
        markUnconfirmed()
    }

    // ★「種別・容量等の内容」の欄。2〜3 個に分かれる行がある（ホース・ポンプ性能・避難口/通路/客席・電圧/電流）
    const contentFieldsOf = (section: SectionConfig, idx: number): ContentField[] => {
        if (section.hoseRowIndexes?.includes(idx)) {
            return [{ field: "content", name: "長さ(m)", inputMode: "decimal" }, { field: "hose_count", name: "本数", inputMode: "numeric" }, { field: "nozzle_dia", name: "口径(mm)", inputMode: "decimal" }]
        }
        if (idx === section.pumpPerfRowIndex) return [{ field: "content", name: "吐出圧力(MPa)", inputMode: "decimal" }, { field: "flow_value", name: "吐出量(L/min)", inputMode: "decimal" }]
        if (section.splitTypeCapacity) return [{ field: "content", name: "避難口" }, { field: "content_tsuro", name: "通路" }, { field: "content_kyaku", name: "客席" }]
        if (idx === section.currentValueRowIndex) {
            return [{ field: "content", name: section.currentValueFields?.first ?? "電圧(V)", inputMode: "decimal" }, { field: "current_value", name: section.currentValueFields?.second ?? "電流(A)", inputMode: "decimal" }]
        }
        // ★数字を書く行は、書くものを欄の名前にする（src/lib/bekki-content-rows.ts）
        return [{ field: "content", name: unitFieldName(apiPath, section.key, idx, section.labels[idx]) ?? "種別・容量等の内容" }]
    }
    /** パソコンの表の、2〜3 個に分かれる欄の 1 つ */
    const splitInput = (section: SectionConfig, idx: number, field: keyof BekkiRowState, name: string, placeholder: string, width: string, inputMode: "decimal" | "numeric" = "decimal") => (
        <Input
            aria-label={name}
            value={rowsByKey[section.key][idx][field]}
            onChange={(e) => updateRowField(section.key, idx, field, e.target.value)}
            placeholder={placeholder}
            inputMode={inputMode}
            className={width}
        />
    )
    const { isKindOpen, toggleKind } = useOpenKindRows()

    const renderItemTable = (section: SectionConfig) => {
        const rows = rowsByKey[section.key]
        const isHidden = (label: string, idx: number) => section.hiddenRow?.(label, idx, extraFieldValues) ?? false
        // ★入れる行があるときだけ出す。スマホでは表の終わりに置く（表の頭に出し入れすると、押している行がずれる）
        const fillTableButton = (className: string) => planOfTable(section.key).count > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={() => markAllGood(section.key)} className={className}>
                <CheckCheck className="w-4 h-4 mr-1.5" />この表の空欄を良にする
            </Button>
        )
        // 総合点検の始まりに出す 1 行。見出し行がある様式は、その見出しと置き換える（二重に出さない）
        const sogoLead = `ここから総合点検です。${sogo ? "今回は機器点検なので、空欄のままでかまいません。" : ""}`
        const hasSogoHeading = section.labels.some((l) => isBekkiHeadingLabel(l) && l.startsWith("総合点検"))
        // ★見出し行が無いまま、表の途中から総合点検になる表（別記2 の その3）。その行の上に出す
        const sogoStart = hasSogoHeading ? -1 : Math.min(...sogoRows[section.key])
        const notes = BEKKI_ROW_NOTES[apiPath]?.[section.key] ?? {}
        /** ★スマホでは、同じ※の文は表で最初の行だけに出す（第11の1 は同じ文が 23 行に並ぶ）。文は言い換えない */
        const isFirstNote = (idx: number) => section.labels.findIndex((l, i) => notes[i] === notes[idx] && !isHidden(l, i)) === idx
        return (
            <Card key={section.key}>
                <CardHeader className="p-4 pb-2 md:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2 md:min-h-9">
                        <CardTitle className="leading-tight">{section.title}</CardTitle>
                        {fillTableButton("hidden shrink-0 md:inline-flex")}
                    </div>
                </CardHeader>
                <CardContent className="p-4 pt-0 md:p-6 md:pt-0">
                    {section.hiddenRowNotice && section.labels.some(isHidden) && (
                        <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                            {section.hiddenRowNotice}
                        </p>
                    )}
                    {sogo && sogoStart === 0 && (
                        <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2.5 text-base font-semibold text-slate-900">{sogoLead}</p>
                    )}
                    {/* Desktop: table layout */}
                    <div className="hidden md:block overflow-x-auto border rounded-lg">
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50">
                                <tr>
                                    <th className="p-2 border w-80 text-left">点検項目</th>
                                    <th className="p-2 border w-56 text-left">種別・容量等の内容</th>
                                    <th className="p-2 border w-24 text-center">判定</th>
                                    <th className="p-2 border text-left">不良内容</th>
                                    <th className="p-2 border text-left">措置内容</th>
                                </tr>
                            </thead>
                            <tbody>
                                {section.labels.map((label, idx) =>
                                    isHidden(label, idx) ? null : isBekkiHeadingLabel(label) ? (
                                    <BekkiHeadingTableRow key={`${section.key}-heading-${idx}`} label={label} lead={sogo && label.startsWith("総合点検") ? sogoLead : undefined} />
                                ) : (
                                    <Fragment key={`${section.key}-${idx}`}>
                                        {sogo && sogoStart > 0 && idx === sogoStart && <BekkiHeadingTableRow label={label} lead={sogoLead} />}
                                        <tr id={`${rowId(section.key, idx)}-pc`} tabIndex={-1} className="outline-none">
                                            <td className={`p-2 border ${WRAP_CLS}`}>
                                                {bindLabelBreaks(label)}
                                                {/* ★※印の条件は様式の備考にしか書かれておらず、入力画面には
                                                    出ていなかった（行ラベルに※はあるのに条件が無い状態）。
                                                    文言は備考の原文のまま。言い換えると意味が変わる。 */}
                                                {BEKKI_ROW_NOTES[apiPath]?.[section.key]?.[idx] && (
                                                    <RowNote text={BEKKI_ROW_NOTES[apiPath][section.key][idx]} className="mt-1" />
                                                )}
                                            </td>
                                            <td className="p-1 border">
                                                {choiceRowAt(section.key, idx) ? (
                                                    renderChoiceCheckboxes(section, idx, choiceRowAt(section.key, idx)!, label)
                                                ) : section.hoseRowIndexes?.includes(idx) ? (
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-1">
                                                            {splitInput(section, idx, "content", `${label} ホースの長さ(m)`, "長さ", "w-16")}
                                                            <span className={UNIT_TEXT}>m ×</span>
                                                            {splitInput(section, idx, "hose_count", `${label} 本数`, "本数", "w-16", "numeric")}
                                                            <span className={UNIT_TEXT}>本</span>
                                                        </div>
                                                        <div className="flex items-center gap-1">
                                                            <span className={UNIT_TEXT}>ノズル径</span>
                                                            {splitInput(section, idx, "nozzle_dia", `${label} ノズル径(mm)`, "口径", "w-16")}
                                                            <span className={UNIT_TEXT}>mm</span>
                                                        </div>
                                                    </div>
                                                ) : idx === section.pumpPerfRowIndex ? (
                                                    <div className="flex gap-1 items-center">
                                                        {splitInput(section, idx, "content", `${label} 吐出圧力(MPa)`, "吐出圧力(MPa)", "w-24")}
                                                        <span className={UNIT_TEXT}>MPa</span>
                                                        {splitInput(section, idx, "flow_value", `${label} 吐出量(L/min)`, "吐出量(L/min)", "w-24")}
                                                        <span className={UNIT_TEXT}>L/min</span>
                                                    </div>
                                                ) : section.splitTypeCapacity ? (
                                                    <div className="flex gap-1 items-center">
                                                        <Input
                                                            value={rowsByKey[section.key]?.[idx]?.content ?? ""}
                                                            onChange={(e) => updateRowField(section.key, idx, "content", e.target.value)}
                                                            placeholder="避難口"
                                                            className="w-20"
                                                        />
                                                        <Input
                                                            value={rowsByKey[section.key]?.[idx]?.content_tsuro ?? ""}
                                                            onChange={(e) => updateRowField(section.key, idx, "content_tsuro", e.target.value)}
                                                            placeholder="通路"
                                                            className="w-20"
                                                        />
                                                        <Input
                                                            value={rowsByKey[section.key]?.[idx]?.content_kyaku ?? ""}
                                                            onChange={(e) => updateRowField(section.key, idx, "content_kyaku", e.target.value)}
                                                            placeholder="客席"
                                                            className="w-20"
                                                        />
                                                    </div>
                                                ) : idx === section.currentValueRowIndex ? (
                                                    <div className="flex gap-1 items-center">
                                                        <Input
                                                            value={rowsByKey[section.key]?.[idx]?.content ?? ""}
                                                            onChange={(e) => updateRowField(section.key, idx, "content", e.target.value)}
                                                            placeholder={section.currentValueFields?.first ?? "電圧(V)"}
                                                            inputMode="decimal"
                                                            className="w-20"
                                                        />
                                                        <span className="text-xs text-muted-foreground">{section.currentValueFields?.firstUnit ?? "V"}</span>
                                                        <Input
                                                            value={rowsByKey[section.key]?.[idx]?.current_value ?? ""}
                                                            onChange={(e) => updateRowField(section.key, idx, "current_value", e.target.value)}
                                                            placeholder={section.currentValueFields?.second ?? "電流(A)"}
                                                            inputMode="decimal"
                                                            className="w-20"
                                                        />
                                                        <span className="text-xs text-muted-foreground">{section.currentValueFields?.secondUnit ?? "A"}</span>
                                                    </div>
                                                ) : (
                                                    <Input
                                                        value={rowsByKey[section.key]?.[idx]?.content ?? ""}
                                                        onChange={(e) => updateRowField(section.key, idx, "content", e.target.value)}
                                                    />
                                                )}
                                            </td>
                                            <td className="p-1 border">
                                                <select
                                                    className="w-full h-10 border border-input rounded-md bg-background px-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                                    value={rowsByKey[section.key]?.[idx]?.judgment ?? ""}
                                                    onChange={(e) => updateRowField(section.key, idx, "judgment", e.target.value)}
                                                >
                                                    <option value="">未入力</option>
                                                    <option value="良">&#10003; 良</option>
                                                    <option value="否">&#10007; 否</option>
                                                </select>
                                            </td>
                                            <td className="p-1 border">
                                                <Input
                                                    value={rowsByKey[section.key]?.[idx]?.bad_content ?? ""}
                                                    onChange={(e) => updateRowField(section.key, idx, "bad_content", e.target.value)}
                                                    list={defectPhraseListId("bad", label)}
                                                />
                                            </td>
                                            <td className="p-1 border">
                                                <Input
                                                    value={rowsByKey[section.key]?.[idx]?.action_content ?? ""}
                                                    onChange={(e) => updateRowField(section.key, idx, "action_content", e.target.value)}
                                                    list={defectPhraseListId("action", label)}
                                                />
                                            </td>
                                        </tr>
                                    </Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile: card layout */}
                    <div className="md:hidden space-y-3">
                        {section.labels.map((label, idx) => {
                            if (isHidden(label, idx)) return null
                            if (isBekkiHeadingLabel(label)) return <BekkiHeadingCard key={`${section.key}-heading-${idx}-mobile`} label={label} lead={label.startsWith("総合点検") ? sogoLead : undefined} />
                            const row = rows[idx]
                            const id = rowId(section.key, idx)
                            const { path, name } = splitRowName(label)
                            const choice = choiceRowAt(section.key, idx)
                            const fields = contentFieldsOf(section, idx)
                            const written = fields.filter((f) => row[f.field].trim() !== "").map((f) => (fields.length > 1 ? `${f.name} ${row[f.field]}` : row[f.field])).join("・")
                            // ★ふだんは畳む。数字を書く行などは開いておく（src/lib/bekki-content-rows.ts）。空欄のままでよい行は、それも畳む
                            const shown = !mayStayBlank(section.key, idx) && (Boolean(choice) || isContentShown(apiPath, section.key, idx))
                            const contentOpen = shown || isKindOpen(id)
                            const showDefect = row.judgment === "否" || Boolean(row.bad_content) || Boolean(row.action_content)
                            return (
                                <Fragment key={`${section.key}-mobile-${idx}`}>
                                    {sogoStart > 0 && idx === sogoStart && <BekkiHeadingCard label={label} lead={sogoLead} />}
                                    <div id={id} tabIndex={-1} className="scroll-mt-4 border rounded-lg p-3 space-y-2 bg-white outline-none">
                                        <div className="flex min-h-9 items-start justify-between gap-2">
                                            <div className={`min-w-0 flex-1 pt-0.5 leading-snug ${WRAP_CLS}`}>
                                                {path && <span className="block text-[15px] text-slate-700">{bindLabelBreaks(path)}</span>}
                                                <span className="block text-lg font-bold leading-snug text-slate-900">{bindLabelBreaks(name)}</span>
                                            </div>
                                            {!shown && <KindFoldButton label={label} what="種別・容量" text={written || "種別・容量"} clip open={contentOpen} onPress={() => toggleKind(id)} />}
                                        </div>
                                        {notes[idx] && isFirstNote(idx) && <RowNote text={notes[idx]} large />}

                                        <JudgmentButtons
                                            value={row.judgment}
                                            onChange={(v) => updateRowField(section.key, idx, "judgment", v)}
                                            label={label}
                                            tall
                                            keep
                                        />
                                        {contentOpen && (choice ? (
                                            <div className="space-y-1 pt-1">
                                                <span className="block text-[15px] text-slate-800">種別・容量等の内容</span>
                                                {renderChoiceCheckboxes(section, idx, choice, label, true)}
                                            </div>
                                        ) : (
                                            // ★欄の名前は、入れたあとも残す。常用と非常・－側と＋側を取り違えると、そのまま紙に出る
                                            <div className={`grid gap-2 pt-1 ${fields.length === 3 ? "grid-cols-3" : fields.length === 2 ? "grid-cols-2" : ""}`}>
                                                {fields.map((f) => (
                                                    <label key={f.field} className="block min-w-0 space-y-1">
                                                        <span className="block text-[15px] text-slate-800">{f.name}</span>
                                                        <Input
                                                            aria-label={`${label} の${f.name}`}
                                                            value={row[f.field]}
                                                            onChange={(e) => updateRowField(section.key, idx, f.field, e.target.value)}
                                                            inputMode={f.inputMode}
                                                            className="h-14 text-base"
                                                        />
                                                    </label>
                                                ))}
                                            </div>
                                        ))}

                                        {/* ★打つあいだに行の名前が画面の外へ出るので、ここにも出す（同じ「外形」の行が何度も出るので、前置きも） */}
                                        {row.judgment === "否" && (
                                            <p className={`pt-2 text-base font-bold ${WRAP_CLS}`}>
                                                {path && <span className="block text-sm font-normal text-slate-700">{bindLabelBreaks(path)}</span>}
                                                {bindLabelBreaks(name)}の悪い所
                                            </p>
                                        )}
                                        {showDefect && (
                                            <div className="space-y-2">
                                                <div className="space-y-2">
                                                    <span className="block text-[15px] text-slate-800">なにが わるい（不良内容）</span>
                                                    <DefectPhraseButtons label={label} value={row.bad_content} onChange={(v) => updateRowField(section.key, idx, "bad_content", v)} />
                                                    <Input
                                                        aria-label="なにが わるい（不良内容）"
                                                        placeholder="ほかは、ここに書く"
                                                        value={row.bad_content}
                                                        onChange={(e) => updateRowField(section.key, idx, "bad_content", e.target.value)}
                                                        list={defectPhraseListId("bad", label)}
                                                        className="h-14 text-base"
                                                    />
                                                </div>
                                                <OptionalField label="どうした（措置内容）" openLabel="どうしたかも書く（措置内容）" filled={Boolean(row.action_content)}>
                                                    <Input
                                                        aria-label="どうした（措置内容）"
                                                        value={row.action_content}
                                                        onChange={(e) => updateRowField(section.key, idx, "action_content", e.target.value)}
                                                        list={defectPhraseListId("action", label)}
                                                        className="h-14 text-base"
                                                    />
                                                </OptionalField>
                                            </div>
                                        )}
                                    </div>
                                </Fragment>
                            )
                        })}
                        {fillTableButton("h-auto min-h-11 w-full whitespace-normal text-base")}
                    </div>
                </CardContent>
            </Card>
        )
    }

    const busy = saving || loadingPreview || loadingDownload
    const shownExtraFields = extraFields.filter((f) => f.type !== "carried")
    const nameplatePairs = nameplateFieldPairs(shownExtraFields.filter((f) => !f.noNameplate))

    const shownRows = judgmentSections.flatMap((s, si) => s.labels.map((label, idx) => ({ section: sections[si], label, idx, row: s.rows[idx], id: rowId(s.key, idx) }))
        .filter(({ label, idx }) => !isBekkiHeadingLabel(label) && !s.hiddenRow(label, idx)))
    const badRows: BadRow[] = shownRows.filter(({ row }) => row.judgment === "否").map(({ id, label, row }) => {
        const { path, name } = splitRowName(label)
        const text = row.bad_content.trim()
        return { id, path: path || undefined, label: name, text, missing: text ? [] : ["内容"] }
    })
    // ★数字を書く行の書き忘れ。その設備が無い建物もあるので、止めずに知らせる。2〜3 個の欄は 1 つでも空なら数える（電流だけ忘れた行も見つける）
    const unitBlanks = shownRows.filter(({ section, idx, row }) =>
        isUnitRow(apiPath, section.key, idx) && !mayStayBlank(section.key, idx) && contentFieldsOf(section, idx).some((f) => row[f.field].trim() === ""))
    // ★1 行へ飛ばすと「残りの 13 はどこや」となる（2026-12-26 の模擬の人の試し）。空の行を並べて見せ、選んだ行へ移る
    const unitSheetRef = useRef<HTMLDialogElement>(null)
    const showUnitBlanks = () => {
        setRemind(true)
        unitSheetRef.current?.showModal()
    }

    // 「行をさがす」に出すもの（表の行と、ほかの入力の場所）
    const finderRows = (picked: typeof shownRows): FinderGroup[] => sections
        .map((s) => ({
            title: s.title,
            items: picked.filter((r) => r.section === s).map(({ id, label, idx, row }) => {
                const { path, name } = splitRowName(label)
                return { id, path: path || undefined, label: name, judgment: row.judgment === "" && mayStayBlank(s.key, idx) ? undefined : row.judgment }
            }),
        }))
        .filter((g) => g.items.length > 0)
    const finder: FinderGroup[] = [
        { items: [
            { id: "place-basic", label: "建物と点検者" },
            ...(shownExtraFields.length > 0 ? [{ id: "place-equipment", label: extraFieldsTitle }] : []),
            ...(cylinders ? [{ id: "place-cylinders", label: "容器ごとの点検結果" }] : []),
            { id: CONFIRM_BOX_ID, label: "最後の確かめ" },
            { id: "place-notes", label: "備考・測定機器" },
            { id: "place-photos", label: "点検写真" },
        ] },
        ...finderRows(shownRows),
    ]
    const goToConfirm = () => { closeSaveNotice(); jumpTo(CONFIRM_BOX_ID) }
    // 4 個・8 個（泡消火設備）は 4 列ずつ。ほかは 5 列まで
    const extraColumnsClass = shownExtraFields.length % 4 === 0 ? "md:grid-cols-4" : shownExtraFields.length >= 5 ? "md:grid-cols-5" : "md:grid-cols-3"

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
            {/* ★様式の頭は案内だけ。「確かめました」とまとめて良は、表の最後の BekkiConfirmBox に（2026-12-26） */}
            <BekkiBulkGoodButton
                form={form}
                inspectionType={shownInspectionType}
                sections={judgmentSections}
                onApply={applyGoodToBlanks}
                fresh={savedPayload == null}
                defaulted={judgmentsDefaulted}
                resumed={resumed}
                confirmed={confirmation === "done"}
                onDefaultedChange={setJudgmentsDefaulted}
                brief
            />
            {/* 不良内容・措置内容の候補（自由入力のまま・src/lib/defect-phrases.ts） */}
            <DefectPhraseDatalists />
            <Card id="place-basic" tabIndex={-1} className="scroll-mt-4 outline-none">
                {/* ★基本情報の開閉（畳んでいるときは中身を 1〜2 行で見せる） */}
                <button
                    type="button"
                    onClick={() => setBasicInfoOpen((v) => !v)}
                    aria-expanded={basicInfoOpen}
                    aria-controls="bekki-basic-info"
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
                        {/* ★点検種別は、総合点検の行を書くかどうかが変わるので見せる。
                            ★立会者も見せる。畳んだ中で空のまま気づかれず、23 様式すべて立会者の空欄で出た（2026-10-20） */}
                        {!basicInfoOpen && (!kikiOnly || witness.trim() === "") && (
                            <span className="block text-sm text-slate-600">
                                {[!kikiOnly && shownInspectionType, witness.trim() === "" && "立会者は未入力です"].filter(Boolean).join("・")}
                            </span>
                        )}
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5 text-[15px] text-brand-700 underline underline-offset-4">
                        {basicInfoOpen ? "閉じる" : "見る・直す"}
                        <ChevronDown className={`h-4 w-4 transition-transform ${basicInfoOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                </button>
                {/* ★畳むのは hidden 属性（入力欄と値はそのまま残る）。Tailwind の preflight が [hidden] を display:none !important にする */}
                <CardContent id="bekki-basic-info" hidden={!basicInfoOpen} className="space-y-5 pt-2">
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
                        <div className="space-y-1">
                            <Label>点検種別</Label>
                            {kikiOnly ? (
                                <p className="flex min-h-10 items-center text-sm text-slate-700">機器点検（この様式は機器点検だけです）</p>
                            ) : (
                                <BekkiInspectionTypeInput value={inspectionType} onChange={changeInspectionType} tall />
                            )}
                        </div>
                        <div className="space-y-1 min-w-0">
                            <Label>点検年月日（開始）</Label>
                            <Input aria-label="点検年月日（開始）" type="date" className="min-w-0" value={toDateInputValue(periodStart)} onChange={(e) => setPeriodStart(e.target.value)} />
                        </div>
                        <div className="space-y-1 min-w-0">
                            <Label>点検年月日（終了）</Label>
                            <Input aria-label="点検年月日（終了）" type="date" className="min-w-0" value={toDateInputValue(periodEnd)} onChange={(e) => setPeriodEnd(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>TEL</Label>
                            <Input aria-label="点検者の電話番号" type="tel" autoComplete="tel" value={inspectorTel} onChange={(e) => setInspectorTel(e.target.value)} />
                        </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <Label>点検者氏名</Label>
                            <Input aria-label="点検者氏名" value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label>点検者所属会社</Label>
                            <Input aria-label="点検者所属会社" value={inspectorCompany} onChange={(e) => setInspectorCompany(e.target.value)} />
                        </div>
                        <div className="space-y-1 md:col-span-2">
                            <Label>点検者住所</Label>
                            <Input aria-label="点検者住所" value={inspectorAddress} onChange={(e) => setInspectorAddress(e.target.value)} />
                        </div>
                    </div>

                </CardContent>
            </Card>

            {shownExtraFields.length > 0 && (
                <Card id="place-equipment" tabIndex={-1} className="scroll-mt-4 outline-none">
                    <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
                        <CardTitle>{extraFieldsTitle}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 p-4 pt-0 md:p-6 md:pt-0">
                            {/* ★銘板を撮って読む（2026-11-03・スイッチが on のときだけ出る）。型式等は「型式（型式番号）」で入れる。空の欄は今の値を消さない */}
                            <NameplatePairButtons
                                pairs={nameplatePairs.map((p) => ({
                                    key: p.prefix,
                                    device: p.device,
                                    apply: (maker, model) =>
                                        setExtraFieldValues((prev) => ({
                                            ...prev,
                                            [p.makerKey]: maker || prev[p.makerKey] || "",
                                            [p.modelKey]: model || prev[p.modelKey] || "",
                                        })),
                                }))}
                            />
                            {shownExtraFields.some((f) => /_(maker|model)$/.test(f.key)) && <CopyTextFromPhotoHint />}
                            <div className={`grid gap-4 ${extraColumnsClass}`}>
                                {shownExtraFields.map((field) =>
                                    field.type === "checkbox" ? (
                                        <div key={field.key} className="space-y-1">
                                            {/* ★押し間違えると 23 行が紙から消えるので、大きく・枠で囲む */}
                                            <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-md border border-slate-300 px-3 py-2 text-base text-slate-900 md:min-h-11 md:text-sm">
                                                <input
                                                    type="checkbox"
                                                    className="h-6 w-6 shrink-0 md:h-4 md:w-4"
                                                    aria-describedby={field.checkboxNote ? `extra-${field.key}-note` : undefined}
                                                    checked={isExtraChecked(extraFieldValues[field.key])}
                                                    // ★保存形は string のまま（"1" = オン / "" = オフ）
                                                    onChange={(e) => changeExtraField(field.key, e.target.checked ? "1" : "")}
                                                />
                                                <span>{field.label}</span>
                                            </label>
                                            {field.checkboxNote && (
                                                <p id={`extra-${field.key}-note`} className="text-sm text-slate-600" aria-live="polite">
                                                    {field.checkboxNote(isExtraChecked(extraFieldValues[field.key]))}
                                                </p>
                                            )}
                                        </div>
                                    ) : field.type === "choice" && field.choice ? (
                                        <div key={field.key} className="space-y-1">
                                            {/* ★1 つ選ぶと前のが外れる。四角い印なので、2 つ選べると思って迷った（2026-12-26 の模擬の人の試し） */}
                                            <Label>{field.label}{field.choice.single && "（1 つだけ選べます）"}</Label>
                                            <BekkiChoiceCheckboxes
                                                row={field.choice}
                                                value={extraFieldValues[field.key] ?? ""}
                                                onChange={(next) => changeExtraField(field.key, next)}
                                                ariaLabel={`${field.label}（選択）`}
                                                tall
                                            />
                                        </div>
                                    ) : (
                                        <div key={field.key} className="space-y-1">
                                            <Label>{field.label}</Label>
                                            <Input
                                                {...(field.code || field.key.endsWith("_model") ? CODE_INPUT_PROPS : {})}
                                                placeholder={field.placeholder}
                                                aria-label={field.label}
                                                value={extraFieldValues[field.key] ?? ""}
                                                onChange={(e) => changeExtraField(field.key, e.target.value)}
                                                className="h-14 text-base md:h-10 md:text-sm"
                                            />
                                        </div>
                                    ),
                                )}
                            </div>
                    </CardContent>
                </Card>
            )}

            {sections.map(renderItemTable)}

            {/* ★「ぜんぶ見終わりましたか？」の前に置く（聞いたあとに、まだ書く表が出ないように） */}
            {cylinders && (
                <CylinderTable
                    config={cylinders}
                    rows={cylinderTable.rows}
                    headers={cylinderTable.headers}
                    onRowsChange={(update) => setCylinderTable((prev) => ({ ...prev, rows: update(prev.rows) }))}
                    onHeadersChange={(headers) => setCylinderTable((prev) => ({ ...prev, headers }))}
                />
            )}

            <BekkiConfirmBox
                state={confirmation}
                counts={countJudgments(judgmentSections, form, shownInspectionType)}
                onConfirm={markConfirmed}
                onUndo={markUnconfirmed}
                onFillBlanks={() => fillBlanksWithGood({ form, inspectionType: shownInspectionType, sections: judgmentSections, onApply: applyGoodToBlanks })}
                badRows={badRows}
                onGoRow={jumpTo}
                sogo={sogo && { blank: sogo.blank, good: sogo.goodCount, onClear: clearSogoGood }}
                notice={unitBlanks.length > 0 ? { text: "数字の欄が空の行: ", count: `${unitBlanks.length} 行`, action: "見る", onPress: showUnitBlanks } : null}
                question={<><span className="inline-block">この設備をぜんぶ</span><span className="inline-block">見終わりましたか？</span></>}
            />
            <RowFinderSheet
                sheetRef={unitSheetRef}
                title="数字の欄が空の行"
                lead="押すと、そこへ移ります。書く数字が無ければ、空のままで進めます。"
                groups={finderRows(unitBlanks)}
            />

            <Card id="place-notes" tabIndex={-1} className="scroll-mt-4 outline-none">
                <CardHeader>
                    <CardTitle>{notesCardTitle}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                    <div className="space-y-1">
                        <Label>備考</Label>
                        <Textarea aria-label="備考" rows={notesRows} value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </div>

                    <DeviceTableInputs kind={deviceTable} rows={deviceTableRows} onChange={updateDeviceTableRow} />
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
                {saveMessage && (
                    <span className="text-sm text-slate-500 flex items-center gap-1">
                        {unsent && <WifiOff className="w-3.5 h-3.5 text-amber-500" />}
                        {saveMessage}
                    </span>
                )}
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <SaveNotice info={saveNotice} unconfirmed={confirmation === "todo"} confirmed={confirmation === "done" ? `確かめ済みです（否 ${badRows.length} 行）` : null} next={next} onGo={goToConfirm} onClose={closeSaveNotice} />
            {/* スマホの画面下の帯（保存・プレビュー・行をさがす・保存の状態・確かめ忘れ） */}
            <FormActionBar onSave={handleSave} onPreview={handlePreview} busy={busy} saving={saving} previewing={loadingPreview} message={saveMessage} finder={finder} reminder={remind && confirmation === "todo" ? { text: "「確かめました」がまだです", onPress: goToConfirm } : null} goal={!remind && confirmation === "todo" ? { text: "最後の確かめへ", onPress: goToConfirm } : null} next={remind && confirmation !== "todo" && !unsent ? { href: next.href, text: "次へ進む" } : null} error={error} />
        </div>
    )
}
