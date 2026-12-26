import { initialMeasureHeaders, measureHeaderDateParts, stripRowsCoveredByHeaders, type MeasureHeader } from "./measure-headers.ts"

/**
 * 容器ごとの点検結果（別記6・7・8 の その5）の行。画面は src/components/cylinder-table.tsx。
 * 保存は payload.page5_rows（いつも雛形の行数ぶん）と measure_headers（列の見出しの日付・src/lib/measure-headers.ts）。
 * ★保存の名前（no・cylinder_no・spec1〜・measure1〜・measure1_date〜）は 3 様式とも前からのまま。PDF を作る側と前の複製が読む
 */
export type CylinderTableConfig = {
    /** 雛形の行数（別記6 は 29・別記7 と 8 は 20） */
    rowCount: number
    /** 仕様の列（全質量など）。並びが spec1・spec2・… */
    specs: readonly { label: string; placeholder: string }[]
    /** 測定の列の数（別記6 は 4・別記7 と 8 は 6） */
    measureCount: number
    /** 容器表面温度の欄もある（別記6） */
    withTemp: boolean
    /** 測定の欄に書くもの（例: 点検時ガス質量(kg)） */
    measureOf: string
}

export type CylinderRow = Record<string, string>

const numbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1)
export const specKeys = (c: CylinderTableConfig) => c.specs.map((_, i) => `spec${i + 1}`)
export const measureNumbers = (c: CylinderTableConfig) => numbers(c.measureCount)

/** 1 本の容器の保存の名前（★measure1 などの、日付の付かない名前は以前の保存の形。画面には出さず、そのまま持ち回る） */
export const cylinderKeys = (c: CylinderTableConfig): string[] => [
    "no",
    "cylinder_no",
    ...specKeys(c),
    ...measureNumbers(c).map((n) => `measure${n}`),
    ...measureNumbers(c).flatMap((n) => [`measure${n}_date`, ...(c.withTemp ? [`measure${n}_temp`] : []), `measure${n}_value`]),
]

/** 保存（無ければ空）から、雛形の行数ぶんの行を作る。番号は、保存に無ければ上からの順番 */
export const hydrateCylinders = (c: CylinderTableConfig, source: unknown): CylinderRow[] =>
    numbers(c.rowCount).map((no) => {
        const row = ((Array.isArray(source) ? source[no - 1] : null) ?? {}) as Record<string, unknown>
        return Object.fromEntries(cylinderKeys(c).map((k) => [k, typeof row[k] === "string" ? row[k] : k === "no" ? String(no) : ""]))
    })

/** 画面を開くとき・端末の控えを戻すとき */
export function readCylinderTable(c: CylinderTableConfig | undefined, saved: { page5_rows?: unknown; measure_headers?: unknown }): { rows: CylinderRow[]; headers: MeasureHeader[] } {
    if (!c) return { rows: [], headers: [] }
    const headers = initialMeasureHeaders(saved.measure_headers, (Array.isArray(saved.page5_rows) ? saved.page5_rows : []) as Record<string, unknown>[], c.measureCount)
    return { rows: stripRowsCoveredByHeaders(hydrateCylinders(c, saved.page5_rows), headers), headers }
}

/** 番号だけの行は「書いていない」とみる（番号は上から自動で入っている） */
export const isCylinderWritten = (row: CylinderRow, index: number): boolean =>
    Object.entries(row).some(([k, v]) => v.trim() !== "" && !(k === "no" && v.trim() === String(index + 1)))

/** スマホで出す本数: 書いてあるいちばん後ろの容器まで（★途中が空いていても、書いた容器は必ず出る）。何も無ければ 1 本 */
export const writtenCylinderCount = (rows: readonly CylinderRow[]): number =>
    Math.max(1, rows.reduce((last, row, i) => (isCylinderWritten(row, i) ? i + 1 : last), 0))

/** 前の容器の仕様を写せるか。none … 写すものが無い（1 本目・前が空）／same … もう同じ／can … 写せる */
export const specFromPrevious = (c: CylinderTableConfig, rows: readonly CylinderRow[], index: number): "none" | "same" | "can" => {
    const previous = rows[index - 1]
    if (!previous || specKeys(c).every((k) => previous[k].trim() === "")) return "none"
    return specKeys(c).every((k) => rows[index][k] === previous[k]) ? "same" : "can"
}

/** 前の容器の仕様を写す（同じ型の容器は仕様が同じ） */
export const copySpecFromPrevious = (c: CylinderTableConfig, rows: readonly CylinderRow[], index: number): CylinderRow[] =>
    rows.map((row, i) => (i === index && i > 0 ? { ...row, ...Object.fromEntries(specKeys(c).map((k) => [k, rows[i - 1][k]])) } : row))

/** 測定の見出しの日付の短い書き方（「12/20」）。日付と読めなければ ""。★画面だけで使うので、PDF を作る側も読む measure-headers.ts には置かない */
export const shortMeasureDate = (header: MeasureHeader | undefined): string => {
    const d = measureHeaderDateParts(header?.date)
    return d ? `${Number(d.month)}/${Number(d.day)}` : ""
}
