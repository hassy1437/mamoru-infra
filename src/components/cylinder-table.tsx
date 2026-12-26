"use client"

import { useState } from "react"
import { Check, Plus } from "lucide-react"
import MeasureHeaderInputs from "@/components/measure-header-inputs"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { CODE_INPUT_PROPS } from "@/lib/code-input-props"
import { copySpecFromPrevious, measureNumbers, shortMeasureDate, specFromPrevious, specKeys, writtenCylinderCount, type CylinderRow, type CylinderTableConfig } from "@/lib/cylinder-table"
import { rowOwnMeasure, type MeasureHeader } from "@/lib/measure-headers"

/**
 * 容器ごとの点検結果（別記6・7・8 の その5）。行の決まりは src/lib/cylinder-table.ts、日付の決まりは src/lib/measure-headers.ts。
 * ★パソコンは表（雛形の行数ぶん）。スマホは書いた容器だけを出し、「容器をもう 1 本書く」で足す
 *   （空の容器が 29 枚並ぶと、全部書くのかと思ってやめる・2026-12-26）
 */
export default function CylinderTable({
    config,
    rows,
    headers,
    onRowsChange,
    onHeadersChange,
}: {
    config: CylinderTableConfig
    rows: readonly CylinderRow[]
    headers: MeasureHeader[]
    onRowsChange: (update: (prev: CylinderRow[]) => CylinderRow[]) => void
    onHeadersChange: (next: MeasureHeader[]) => void
}) {
    const specs = specKeys(config).map((key, i) => ({ key, ...config.specs[i] }))
    const measures = measureNumbers(config)
    const setField = (index: number, key: string, value: string) =>
        onRowsChange((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)))

    // ★スマホで一度出した容器は、開いているあいだ引っ込めない（字を消した瞬間に、打っている容器ごと消えない）
    const [opened, setOpened] = useState(1)
    const shown = Math.max(opened, writtenCylinderCount(rows))
    if (shown !== opened) setOpened(shown)

    /** ★日付・温度は見出しに書く。この容器だけ違う値が保存にあるときだけ行に出す */
    const ownFields = (row: CylinderRow, n: number) => {
        const own = rowOwnMeasure(row, n, headers[n - 1])
        return [
            ...(own.date ? [{ key: `measure${n}_date`, name: "この容器だけの点検年月日" }] : []),
            ...(own.temp ? [{ key: `measure${n}_temp`, name: "この容器だけの容器表面温度" }] : []),
        ]
    }

    /** スマホは見出しの日付が離れているので、測定の名前に添える（この容器だけの日付があれば、その欄が出る） */
    const measureName = (row: CylinderRow, n: number) => {
        const date = rowOwnMeasure(row, n, headers[n - 1]).date ? "" : shortMeasureDate(headers[n - 1])
        return date ? `測定${n}（${date}）` : `測定${n}`
    }

    return (
        <Card id="place-cylinders" tabIndex={-1} className="scroll-mt-4 outline-none">
            <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
                <CardTitle className="leading-tight">（その5）容器ごとの点検結果</CardTitle>
                <p className="text-[15px] leading-normal text-slate-700 md:text-sm">測定の欄には、{config.measureOf}を書きます。</p>
            </CardHeader>
            <CardContent className="p-4 pt-0 md:p-6 md:pt-0">
                <MeasureHeaderInputs headers={headers} onChange={onHeadersChange} withTemp={config.withTemp} />

                {/* Desktop: table layout */}
                <div className="hidden md:block overflow-x-auto border rounded-lg">
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50">
                            <tr>
                                <th className="p-2 border w-16">番号</th>
                                <th className="p-2 border w-24">容器番号</th>
                                {specs.map((s) => <th key={s.key} className="p-2 border w-28">{s.label}</th>)}
                                {measures.map((n) => (
                                    <th key={n} className="p-2 border w-32">測定{n}<br /><span className="text-xs font-normal text-slate-500">値</span></th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, idx) => (
                                <tr key={idx}>
                                    <td className="p-1 border">
                                        <Input aria-label={`容器${idx + 1} 番号`} value={row.no} onChange={(e) => setField(idx, "no", e.target.value)} />
                                    </td>
                                    <td className="p-1 border">
                                        <Input {...CODE_INPUT_PROPS} aria-label={`容器${idx + 1} 容器番号`} value={row.cylinder_no} onChange={(e) => setField(idx, "cylinder_no", e.target.value)} />
                                    </td>
                                    {specs.map((s) => (
                                        <td key={s.key} className="p-1 border">
                                            <Input aria-label={`容器${idx + 1} ${s.label}`} value={row[s.key]} onChange={(e) => setField(idx, s.key, e.target.value)} placeholder={s.placeholder} inputMode="decimal" />
                                        </td>
                                    ))}
                                    {measures.map((n) => (
                                        <td key={n} className="p-1 border">
                                            <div className="space-y-1">
                                                {ownFields(row, n).map((f) => (
                                                    <Input key={f.key} aria-label={`容器${idx + 1} 測定${n} ${f.name}`} value={row[f.key]} onChange={(e) => setField(idx, f.key, e.target.value)} className="h-8 text-xs" />
                                                ))}
                                                <Input
                                                    aria-label={`容器${idx + 1} 測定${n} の値`}
                                                    value={row[`measure${n}_value`]}
                                                    onChange={(e) => setField(idx, `measure${n}_value`, e.target.value)}
                                                    placeholder={n === 1 ? "41.0" : "値"}
                                                    inputMode="decimal"
                                                    className="h-8 text-xs"
                                                />
                                            </div>
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* Mobile: 1 容器 = 1 カード */}
                <div className="md:hidden space-y-3">
                    {rows.slice(0, shown).map((row, idx) => {
                        const field = (key: string, name: string, extra: { code?: boolean; numeric?: boolean } = {}) => (
                            <label key={key} className="block min-w-0 space-y-1">
                                <span className="block text-[15px] text-slate-800">{name}</span>
                                <Input
                                    {...(extra.code ? CODE_INPUT_PROPS : {})}
                                    aria-label={`容器${idx + 1} ${name}`}
                                    value={row[key]}
                                    onChange={(e) => setField(idx, key, e.target.value)}
                                    inputMode={extra.code || extra.numeric === false ? undefined : "decimal"}
                                    className="h-14 text-base"
                                />
                            </label>
                        )
                        const spec = specFromPrevious(config, rows, idx)
                        return (
                            <div key={idx} data-cylinder={idx + 1} className="border rounded-lg p-3 space-y-3 bg-white">
                                <p className="text-lg font-bold text-slate-900">容器 {idx + 1} 本目</p>
                                <div className="grid grid-cols-[5rem_1fr] gap-2">
                                    {field("no", "番号")}
                                    {field("cylinder_no", "容器番号", { code: true })}
                                </div>
                                {spec !== "none" && (
                                    <Button type="button" variant="outline" className="h-auto min-h-14 w-full whitespace-normal text-base" onClick={() => onRowsChange((prev) => copySpecFromPrevious(config, prev, idx))}>
                                        {/* ★写したあとの一言。仕様の欄は画面の外のことがあり、押しても何も起きないように見えた（2026-12-26 の模擬の人の試し） */}
                                        {spec === "same" ? <><Check className="mr-1.5 h-5 w-5 text-emerald-700" aria-hidden="true" />前の容器と同じ仕様です</> : "前の容器と同じ仕様にする"}
                                    </Button>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    {specs.map((s) => field(s.key, s.label))}
                                </div>
                                <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-3">
                                    {measures.map((n) => (
                                        <div key={n} className="min-w-0 space-y-2">
                                            {ownFields(row, n).map((f) => field(f.key, `測定${n} ${f.name}`, { numeric: false }))}
                                            {field(`measure${n}_value`, measureName(row, n))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )
                    })}
                    {shown < config.rowCount ? (
                        <Button type="button" variant="outline" className="h-auto min-h-14 w-full whitespace-normal text-base" onClick={() => setOpened(shown + 1)}>
                            <Plus className="mr-1.5 h-5 w-5" aria-hidden="true" />容器をもう 1 本書く
                        </Button>
                    ) : (
                        <p className="text-[15px] text-slate-700">この紙に書けるのは {config.rowCount} 本までです。</p>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}
