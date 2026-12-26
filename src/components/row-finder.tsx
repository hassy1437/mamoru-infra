"use client"

import { Fragment, type RefObject } from "react"
import { Search, X } from "lucide-react"
import { WRAP_CLS, bindLabelBreaks } from "@/components/row-label"

export type FinderItem = {
    /** 移る先の要素の id */
    id: string
    label: string
    /** 名前の前置き（「加圧送水装置 / 起動装置」など）。同じ前置きの行は、小さな見出しでまとめる */
    path?: string
    /** 行の判定。表の行でないもの（備考・写真など）と、空欄のままでよい行は渡さない */
    judgment?: string
}
export type FinderGroup = { title?: string; items: FinderItem[] }

/**
 * その場所へ移り、数秒だけ枠で知らせる。
 * ★すべらせずに一度で移す。すべっている途中に「確かめました」を押して、下の欄に当たる人が 5 人中 4 人いた（2026-12-26 の模擬の人の試し）
 * ★行は画面の真ん中に合わせる（親指が届き、前後の行も見える）。画面に収まらない高いものは頭に合わせる（移る先に scroll-mt-4 を付けておく）
 */
export function jumpTo(id: string) {
    // ★パソコンの表の行は「-pc」を付けた id（同じ行の、スマホのカードは隠れている）
    const el = [id, `${id}-pc`].map((k) => document.getElementById(k)).find((e) => e && e.getClientRects().length > 0)
    if (!el) return
    const tall = el.getBoundingClientRect().height > window.innerHeight * 0.6
    el.focus({ preventScroll: true })
    el.scrollIntoView({ behavior: "instant", block: tall ? "start" : "center" })
    const ring = "0 0 0 4px #c64b0d"
    el.animate([{ boxShadow: ring }, { boxShadow: ring, offset: 0.8 }, { boxShadow: "0 0 0 4px transparent" }], 4000)
}

/**
 * 「行をさがす」（スマホの画面下の帯・2026-12-26・消火器の点検票から）。
 *
 * ■ なぜ要るか
 *   40 行を指で送って 1 行を探していて、同じ名前の行（その1・その2 の「ホース」など）を取り違えた。
 *   それまでの「表へ移動」は表の頭までしか行けず、名前からも行を探せると分からなかった。
 */
export function RowFinderButton({ sheetRef }: { sheetRef: RefObject<HTMLDialogElement | null> }) {
    return (
        <button
            type="button"
            onClick={() => sheetRef.current?.showModal()}
            // ★反応する範囲だけ、左の端・上の端・下の「保存済み」の字の上まで広げる（押したのに何も起きないことがあった・2026-12-26 の模擬の人の試し）
            className="relative before:absolute before:-top-2 before:-bottom-6 before:-left-3 before:right-0 before:content-[''] inline-flex h-13 min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-slate-500 bg-white px-1.5 font-semibold text-slate-900"
        >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            行をさがす
        </button>
    )
}

/** 続いている同じ前置きの行をまとめる（前置きを渡さない様式は、今までどおり 1 つの並び） */
const chunksOf = (items: readonly FinderItem[]) =>
    items.reduce<{ path?: string; items: FinderItem[] }[]>((out, item) => {
        const last = out.at(-1)
        if (last && last.path === item.path) last.items.push(item)
        else out.push({ path: item.path, items: [item] })
        return out
    }, [])

/** ★帯の外に置く（帯は backdrop-blur が付いていて、中の固定の要素の基準が帯になるおそれがある） */
export function RowFinderSheet({ sheetRef, groups, title = "行をさがす", lead = "押すと、そこへ移ります。" }: {
    sheetRef: RefObject<HTMLDialogElement | null>
    groups: readonly FinderGroup[]
    title?: string
    lead?: string
}) {
    const pick = (id: string) => {
        sheetRef.current?.close()
        jumpTo(id)
    }
    // ★悪い行は頭にも出す（別の場所で同じ悪い所が見つかると、その行へ戻って数を直す）
    const bad = groups.flatMap((g) => g.items).filter((item) => item.judgment === "否")
    const shown: FinderGroup[] = bad.length > 0 ? [{ title: "「否」にした行", items: bad }, ...groups] : [...groups]
    return (
        <dialog
            ref={sheetRef}
            aria-label={title}
            // ★暗い所（シートの外）を押しても閉じる
            onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}
            className="fixed inset-x-0 bottom-0 top-14 m-0 h-auto max-h-none w-full max-w-none flex-col sm:mx-auto sm:max-w-2xl overflow-hidden rounded-t-2xl bg-slate-50 p-0 text-slate-900 backdrop:bg-slate-900/50 open:flex"
        >
            <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 border-b border-slate-200 px-4 py-2.5">
                <h2 className="text-xl font-bold">{title}</h2>
                <p className="text-[15px] text-slate-700">{lead}</p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-1">
                {shown.map((group, i) => (
                    <section key={group.title ?? i} className={`mt-2 ${!group.title && i > 0 ? "border-t border-slate-200 pt-3" : ""}`}>
                        {group.title && <h3 className="pb-1.5 pt-2 text-[15px] font-bold text-slate-700">{group.title}</h3>}
                        {chunksOf(group.items).map((chunk, c) => (
                            <Fragment key={chunk.items[0].id}>
                                {/* ★見出しは太く。細い字だと読み飛ばし、似た名前の別の行（2 か所ある「圧力スイッチ」など）を選んだ（2026-12-26 の模擬の人の試し） */}
                                {chunk.path
                                    ? <h4 className={`pb-1.5 text-base font-bold leading-snug text-slate-900 ${WRAP_CLS} ${c > 0 ? "pt-4" : ""}`}>{bindLabelBreaks(chunk.path)}</h4>
                                    : c > 0 && <div className="mb-3 mt-4 border-t border-slate-300" />}
                                <div className="grid grid-cols-2 gap-2">
                                    {chunk.items.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => pick(item.id)}
                                            className="no-3d relative flex min-h-14 items-center before:absolute before:-inset-1 before:content-[''] justify-between gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left text-base font-semibold leading-tight active:bg-slate-100"
                                        >
                                            <span className={`min-w-0 ${WRAP_CLS}`}>{bindLabelBreaks(item.label)}</span>
                                            {item.judgment !== undefined && <JudgmentMark judgment={item.judgment} />}
                                        </button>
                                    ))}
                                </div>
                            </Fragment>
                        ))}
                    </section>
                ))}
            </div>
            {/* ★「閉じる」は下に置く。右上は、片手の親指（とくに左手）でいちばん届きにくい（2026-12-26 の模擬の人の試し） */}
            <div className="shrink-0 border-t border-slate-200 bg-white px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
                <button type="button" onClick={() => sheetRef.current?.close()} className="inline-flex min-h-13 w-full items-center justify-center gap-1 rounded-md border border-slate-500 bg-white text-base font-semibold text-slate-900">
                    <X className="h-5 w-5" aria-hidden="true" />
                    閉じる
                </button>
            </div>
        </dialog>
    )
}

function JudgmentMark({ judgment }: { judgment: string }) {
    if (judgment === "良") return <span className="shrink-0 text-sm font-bold text-emerald-700">良</span>
    if (judgment === "否") return <span className="shrink-0 rounded bg-red-700 px-1.5 text-sm font-bold text-white">否</span>
    return <span className="shrink-0 rounded border border-dashed border-slate-500 px-1 text-sm font-bold text-slate-700">空欄</span>
}
