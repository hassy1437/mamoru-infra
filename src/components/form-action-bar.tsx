"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowDown, ArrowRight, ChevronDown, ChevronUp, Eye, Loader2, Save } from "lucide-react"
import { RowFinderButton, RowFinderSheet, type FinderGroup } from "@/components/row-finder"
import { useBottomBarSpace } from "@/lib/use-bottom-bar-space"

/** 現場向けに高くした帯のボタン。★反応する範囲だけ、帯の上の端まで広げる（手袋の親指が外側に落ちて、何も起きないことがあった） */
const TALL = "relative h-13 before:absolute before:inset-x-0 before:-top-2 before:bottom-0 before:content-['']"

type Section = { title: string; el: Element }

/**
 * 保存・プレビューの失敗のわけ。2 行まで見せて、入り切らないときは押すとその場で全文が開く（2026-12-28）。
 * ★以前は小さな字 1 行で途中で切れ、押すとページのいちばん下へ飛んで、書いていた所を見失った
 * ★ボタンの上に出す。下に足すと、押そうとした「保存」がずれる
 */
function BarError({ text }: { text: string }) {
    const [open, setOpen] = useState(false)
    const [cut, setCut] = useState(false)
    const watch = useCallback((el: HTMLParagraphElement | null) => {
        if (!el) return
        const look = () => { if (el.dataset.open === "false") setCut(el.scrollHeight > el.clientHeight + 1) }
        const observer = new ResizeObserver(look)
        observer.observe(el)
        return () => observer.disconnect()
    }, [])
    return (
        <div className="relative mb-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-800">
            <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p ref={watch} role="alert" data-open={open} className={`min-w-0 flex-1 whitespace-pre-line text-[15px] font-medium leading-snug ${open ? "max-h-[40dvh] overflow-y-auto" : "line-clamp-2"}`}>{text}</p>
            </div>
            {cut && (
                // ★閉じている間は、文のどこを押しても開く
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className={`-mb-2 ml-7 inline-flex min-h-11 items-center gap-1 text-[15px] font-bold underline underline-offset-4 ${open ? "" : "before:absolute before:inset-0 before:content-['']"}`}
                >
                    {open ? "閉じる" : "全文を見る"}
                    {open ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                </button>
            )}
        </div>
    )
}

/**
 * 点検票の画面下に固定する操作の帯（スマホだけ・2026-10-20）。
 *
 * ■ なぜ要るか
 *   iPhone 幅では点検票が長く（第6 は約 47 画面ぶん）、保存・プレビューは一番下にしか無かった。
 *   自動保存はあるが、プレビューを見るにも保存の状態を確かめるにも最後までスクロールが要った。
 *
 * ■ 中身
 *   ・表へ移動: 画面の表（カードの見出し）へ飛ぶ。見出しは描いたあとの画面から集める（様式ごとに表の作りが違うため）
 *   ・保存・プレビュー: 一番下のボタンと同じ処理
 *   ・保存の状態（最終保存・自動保存済みなど）
 *   ・★finder を渡した様式では「表へ移動」の代わりに「行をさがす」（src/components/row-finder.tsx・2026-12-26 消火器から）
 *   パソコン（md 以上）では出さない（画面が広く、今までどおり一番下のボタンを使う）。
 */
export default function FormActionBar({
    onSave,
    onPreview,
    busy,
    saving,
    previewing,
    message,
    finder,
    reminder,
    goal,
    next,
    error,
}: {
    onSave: () => void
    onPreview: () => void
    busy: boolean
    saving: boolean
    previewing: boolean
    message: string | null
    /** 「行をさがす」に出す行（渡さなければ今までの「表へ移動」） */
    finder?: readonly FinderGroup[]
    /** し忘れの知らせ（押すとその場所へ移る） */
    reminder?: { text: string; onPress: () => void } | null
    /** 最後にすることの場所（reminder を出す前から出す。40 行を送るあいだ、あとどれだけあるか分からずにやめる模擬の人がいた） */
    goal?: { text: string; onPress: () => void } | null
    /** 入れ終えたあとの行き先（reminder があるときは出さない） */
    next?: { href: string; text: string } | null
    /** 保存・プレビューの失敗のわけ（ページのいちばん下にも出る） */
    error?: string | null
}) {
    const [sections, setSections] = useState<Section[]>([])
    // ★帯の高さ（保存の知らせを帯の上に出し、いちばん下の余白を取る・md 以上は帯が隠れるので 0）
    const barRef = useBottomBarSpace()
    const sheetRef = useRef<HTMLDialogElement>(null)
    // ★幅 320 の iPhone では「行をさがす」の字が入り切らないので、保存・プレビューの絵を出さない
    const iconSize = finder ? "h-4 w-4 max-[360px]:hidden" : "h-4 w-4"
    const collect = useCallback(() => {
        const found = [...document.querySelectorAll("[data-form-action-root] h3")]
            .map((el) => ({ title: (el.textContent ?? "").replace(/\s+/g, " ").trim(), el }))
            .filter((s) => s.title)
        setSections(found)
    }, [])
    // 表の見出しは描いたあとに決まる。開く前（押した瞬間）にも集め直す（iPhone はプルダウンを開いてから中身を変えても出ない）
    useEffect(() => {
        const t = window.setTimeout(collect, 0)
        return () => window.clearTimeout(t)
    }, [collect])
    const jump = (i: number) => {
        const s = sections[i]
        if (!s) return
        s.el.scrollIntoView({ behavior: "smooth", block: "start" })
    }

    return (
        <>
            {/* ★帯より前に置く。帯のあとに置くと、親の space-y-6 が帯に余白を付け、帯が画面の下から浮く */}
            {finder && <RowFinderSheet sheetRef={sheetRef} groups={finder} />}
            {/* ★帯の高さぶんの余白は、ページのいちばん下の「次へ」（itiran-form-nav の ItiranFormNavBottom）が取る */}
            <div
                role="region"
                aria-label="保存とプレビュー"
                ref={barRef}
                className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(15,23,42,0.06)] backdrop-blur md:hidden"
            >
                {error && <BarError key={error} text={error} />}
                <div className="flex items-center gap-2">
                    {finder ? <RowFinderButton sheetRef={sheetRef} /> : (
                        <select
                            aria-label="表へ移動"
                            value=""
                            onFocus={collect}
                            onPointerDown={collect}
                            onChange={(e) => jump(Number(e.target.value))}
                            className="h-11 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-slate-700"
                        >
                            <option value="">表へ移動…</option>
                            {sections.map((s, i) => (
                                <option key={i} value={i}>{s.title}</option>
                            ))}
                        </select>
                    )}
                    <button
                        type="button"
                        onClick={onSave}
                        disabled={busy}
                        className={`inline-flex ${finder ? TALL : "h-11"} shrink-0 items-center gap-1 rounded-md bg-slate-700 px-3 font-medium text-white disabled:opacity-50`}
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className={iconSize} />}
                        保存
                    </button>
                    <button
                        type="button"
                        onClick={onPreview}
                        disabled={busy}
                        className={`inline-flex ${finder ? TALL : "h-11"} shrink-0 items-center gap-1 rounded-md bg-brand-600 px-3 font-medium text-white disabled:opacity-50`}
                    >
                        {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className={iconSize} />}
                        プレビュー
                    </button>
                </div>
                {finder ? (
                    // ★右の字が無いときも同じ高さにする。「確かめました」を押すと右の字が消えて、上の「保存」が下へずれた（2026-12-26 の模擬の人の試し）
                    <div className="-mb-1 flex min-h-11 items-center gap-1 text-sm text-slate-700">
                        <p role="status" className="min-w-0 truncate">{message ?? "入力は自動で保存されます"}</p>
                        {reminder && (
                            <button type="button" onClick={reminder.onPress} className="inline-flex min-h-11 shrink-0 items-center font-bold text-amber-800 underline underline-offset-4">
                                {reminder.text}
                            </button>
                        )}
                        {!reminder && goal && (
                            <button type="button" onClick={goal.onPress} className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-0.5 text-[15px] text-brand-700 underline underline-offset-4">
                                {goal.text}
                                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                        )}
                        {!reminder && !goal && next && (
                            <Link href={next.href} className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-0.5 text-[15px] font-bold text-cta-700 underline underline-offset-4">
                                {next.text}
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </Link>
                        )}
                    </div>
                ) : (
                    <p role="status" className="mt-1 truncate text-xs text-slate-500">
                        {message ?? "入力は 5 秒たつと自動で保存されます"}
                    </p>
                )}
            </div>
        </>
    )
}
