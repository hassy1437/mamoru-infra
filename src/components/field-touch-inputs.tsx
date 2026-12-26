"use client"

import { useState, type ReactNode } from "react"
import { ChevronDown, ChevronUp, Minus, Plus } from "lucide-react"
import { WRAP_CLS } from "@/components/row-label"
import { defectPhraseGroupOf, defectPhrasesOf } from "@/lib/defect-phrases"

/**
 * 現場で、iPhone を片手に持って手袋の親指で押す人のための入力（2026-12-26・消火器の点検票から・スマホのカード表示だけ）。
 *
 * ■ なぜ要るか
 *   指が狙いから 15 点ほどずれると、行の A〜F（46×44）は 4 回に 1 回外れ、そのうち 3 回に 1 回は隣の種類が変わった。
 *   ふだんは畳んでおき、押しても開くだけにする（外れても中身が変わらない）。字を打つ欄は、押すだけで入る形を先に置く。
 */

/**
 * その行の種類（畳んだ形）。押すと、良・否の下に KindGrid が開く。
 * ★消火器のほかの様式では「種別・容量等の内容」の欄を畳むのに使う（what・clip を渡す）
 */
export function KindFoldButton({ label, text, open, onPress, what = "消火器の種類", clip = false }: {
    label: string
    text: string
    open: boolean
    onPress: () => void
    /** 読み上げ用（何を開くボタンか） */
    what?: string
    /** 長い中身は途中で切る（行の名前を押しつぶさない。全部は開けば読める） */
    clip?: boolean
}) {
    const Icon = open ? ChevronUp : ChevronDown
    return (
        <button
            type="button"
            aria-expanded={open}
            aria-label={`${label} の${what} ${text}`}
            onClick={onPress}
            className="-my-1.5 -mr-1 inline-flex min-h-12 shrink-0 items-center gap-0.5 rounded-md px-2 text-[15px] text-slate-700"
        >
            <span className={`border-b border-slate-400 ${clip ? "max-w-36 truncate" : ""}`}>{text}</span>
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
    )
}

/** 種類の名前。★狭い画面で「ハロゲン化／物」と折れないように、折ってよい所を決める */
export function KindName({ text }: { text: string }) {
    return <span className="[word-break:keep-all]">{text === "ハロゲン化物" ? <>ハロゲン<wbr />化物</> : text}</span>
}

export function KindGrid<K extends string>({ label, types, marks, onToggle }: {
    label: string
    types: readonly { key: K; label: string }[]
    marks: Record<K, boolean>
    onToggle: (key: K) => void
}) {
    return (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={`${label} の消火器の種類`}>
            {types.map(({ key, label: typeLabel }) => (
                <button
                    key={key}
                    type="button"
                    aria-pressed={marks[key]}
                    aria-label={`${key} ${typeLabel}`}
                    onClick={() => onToggle(key)}
                    className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-md border leading-tight transition-colors ${marks[key] ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}
                >
                    <span className="text-base font-bold">{key}</span>
                    <span className="text-[13px]"><KindName text={typeLabel} /></span>
                </button>
            ))}
        </div>
    )
}

/** 数。別の場所で同じ悪い所がもう 1 本見つかったら「＋」を 1 回。★空のまま「＋」を押すと 1 になる（勝手に 1 は入れない） */
export function CountStepper({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
    const n = Number(value) || 0
    // ★反応する範囲だけ 8 点ずつ外へ広げる（すき間に落ちると、押したのに増えない）
    const step = "relative before:absolute before:-inset-2 before:content-[''] inline-flex h-14 w-16 shrink-0 items-center justify-center rounded-md border border-slate-400 bg-white text-slate-900 active:bg-slate-100 disabled:opacity-40"
    return (
        <div role="group" aria-label={label}>
            <span className="text-[15px] text-slate-800">{label}</span>
            <div className="mt-1 flex items-center gap-2">
                <button type="button" aria-label="1 つ減らす" disabled={n === 0} onClick={() => onChange(n > 1 ? String(n - 1) : "")} className={step}>
                    <Minus className="h-6 w-6" aria-hidden="true" />
                </button>
                <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    aria-label={label}
                    value={value}
                    onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ""))}
                    className="h-14 w-full min-w-0 rounded-md border border-input bg-background px-2 text-center text-xl font-bold"
                />
                <button type="button" aria-label="1 つ増やす" onClick={() => onChange(String(n + 1))} className={step}>
                    <Plus className="h-6 w-6" aria-hidden="true" />
                </button>
            </div>
        </div>
    )
}

const PHRASE_BUTTONS = 4

/**
 * 不良内容の候補を、押すだけで入れるボタン（候補は src/lib/defect-phrases.ts と同じもの。言い回しは足していない）。
 * ★自分で打った字があるあいだは、薄くして押せなくする（指がずれて、打った字が置き換わるのを防ぐ）。
 *   消さずに置いておく。打ち始めた 1 字めで消えると、打っている欄が上へ動く
 * ★もう一度押しても消さない（「見た」の確認のつもりで押す人がいる）。直すときは別の候補を押すか、下の欄で消す
 */
export function DefectPhraseButtons({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
    const phrases = defectPhrasesOf("bad", defectPhraseGroupOf(label)).slice(0, PHRASE_BUTTONS)
    const typed = value.trim() !== "" && !phrases.includes(value)
    return (
        <div role="group" aria-label={`${label} の不良内容の候補`} className="grid grid-cols-2 gap-2">
            {phrases.map((phrase) => (
                <button
                    key={phrase}
                    type="button"
                    aria-pressed={value === phrase}
                    disabled={typed}
                    onClick={() => onChange(phrase)}
                    className={`min-h-14 min-w-0 disabled:opacity-40 rounded-md border px-0 text-[15px] leading-tight transition-colors ${WRAP_CLS} ${value === phrase ? "border-red-600 bg-red-600 font-bold text-white" : "border-slate-300 bg-white text-slate-800"}`}
                >
                    {phrase}
                </button>
            ))}
        </div>
    )
}

/** 書かなくてよい欄。押すと開く（中身があれば、はじめから開いておく） */
export function OptionalField({ label, openLabel, filled, children }: { label: string; openLabel: string; filled: boolean; children: ReactNode }) {
    const [open, setOpen] = useState(false)
    if (!open && !filled) {
        return (
            <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-12 items-center gap-1 text-[15px] text-slate-700">
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="border-b border-slate-400">{openLabel}</span>
            </button>
        )
    }
    return (
        // ★消し終えても畳まない（書き直している途中で欄が消えないように）
        <div className="space-y-1" onFocus={() => setOpen(true)}>
            <span className="text-[15px] text-slate-800">{label}</span>
            {children}
        </div>
    )
}

/**
 * 種類の欄を開いている行。
 * ★別の行を開いても、前の行は閉じない。上の行が縮むと、iPhone（Safari）では押している所が 150 点ほど跳ねる（Chrome は自動で合わせるので出ない）
 */
export function useOpenKindRows() {
    const [openRows, setOpenRows] = useState<readonly string[]>([])
    return {
        isKindOpen: (id: string) => openRows.includes(id),
        openKind: (id: string) => setOpenRows((prev) => (prev.includes(id) ? prev : [...prev, id])),
        toggleKind: (id: string) => setOpenRows((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id])),
    }
}
