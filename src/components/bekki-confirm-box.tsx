"use client"

import { useRef, type ReactNode } from "react"
import { AlertTriangle, CheckCheck, ChevronRight, CircleCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DEFAULT_GOOD_CONFIRM_LABEL, type ConfirmState } from "@/lib/bekki-default-good"
import type { JudgmentCounts } from "@/lib/bekki-bulk-good"

export const CONFIRM_BOX_ID = "bekki-confirm"

/** 「否」の行（箱に並べて、押すとその行へ移る） */
export type BadRow = {
    /** 移る先の要素の id */
    id: string
    label: string
    /** 名前の前置き（長い名前の様式だけ。小さく上に出す） */
    path?: string
    /** 書いてあるもの（種類・数・内容） */
    text: string
    /** 空の欄の名前 */
    missing: string[]
}

/**
 * 表の最後に置く「確かめました」の箱（2026-12-26・消火器の点検票から）。
 *
 * ■ なぜ表の最後か
 *   以前は様式の頭にあり、まだ何も見ていないときに目に入って、全部見たあとには見えなかった。
 *   押すと箱ごと消えるので、押せたのかも分からなかった（機械に慣れない模擬の人の試しで、忘れる・消えて不安になる、が出た）。
 * ■ 中身
 *   良・否・空欄の行の数を見せてから押してもらう。押したら「確かめ済み」が残り、取り消せる。
 *   ★押す前に「まだ提出されません」と書く。押すと役所に出ると思って、押さずにやめる人がいた（2026-12-26 の模擬の人の試し）
 *   状態の決まりは src/lib/bekki-default-good.ts の confirmState
 *   ★「否」の行は、書いた中身と空の欄を並べる。ここまで来ると行は画面の外で、書けたかを確かめられない（2026-12-26 の模擬の人の試し）
 */
export function BekkiConfirmBox({
    state,
    counts,
    onConfirm,
    onUndo,
    onFillBlanks,
    badRows = [],
    onGoRow,
    notice,
    fill,
    filled,
    question = "全部の行を見ましたか？",
    sogo = null,
}: {
    state: ConfirmState
    counts: JudgmentCounts
    onConfirm: () => void
    onUndo: () => void
    /** 空欄の行をまとめて「良」にする（空欄があるときだけボタンを出す） */
    onFillBlanks: () => void
    badRows?: readonly BadRow[]
    onGoRow?: (id: string) => void
    /** 行のほかに空のもの（消火器の種類など）。止めずに知らせる */
    notice?: { text: string; count: string; action: string; onPress: () => void } | null
    /** 空のものを、ここで 1 回で埋めるボタン（使っている種類が 1 つだけのとき）。notice の下に出す。★ほかの種類もある建物のために「選ぶ」は残す */
    fill?: { action: string; onPress: () => void } | null
    /** 埋めたあとの一言と、取り消す道。★同じ高さで残す（消えると「確かめました」が指の下へ上がってくる） */
    filled?: { text: string; onUndo: () => void } | null
    /** 押してよいときが分かる聞き方。★1 本見るごとに保存する人が「全部の行って何や。押したら全部終わったことになるんか」とやめた（2026-12-26 の模擬の人の試し） */
    question?: ReactNode
    /**
     * 機器点検だけのときの、総合点検の行（src/lib/bekki-bulk-good.ts の kikiOnlySogo）。
     * ★「良」が残っていたら知らせる（していない点検に○が付いて出る）。勝手には消さず、ここで空欄に戻せる
     */
    sogo?: { blank: number; good: number; onClear: () => void } | null
}) {
    // ★押したボタンは箱の中身ごと入れ替わる。焦点を箱に移し、続きから操作・読み上げできるようにする
    const boxRef = useRef<HTMLDivElement>(null)
    const focusBox = () => {
        // 「そこへ行く」で移ってすぐ押すと、知らせの枠（jumpTo・オレンジ）が「確かめ済み」に重なって注意に見えるので消す
        boxRef.current?.getAnimations().forEach((a) => a.cancel())
        boxRef.current?.focus({ preventScroll: true })
    }
    const done = state === "done"
    const frame = done
        ? "border-2 border-emerald-700 bg-emerald-50 text-emerald-950"
        : state === "todo"
            ? "border border-amber-500 bg-amber-50 text-amber-950"
            : "border border-slate-300 bg-white text-slate-900"

    return (
        <div id={CONFIRM_BOX_ID} ref={boxRef} tabIndex={-1} role="group" aria-label="確かめ" className={`scroll-mt-4 rounded-lg p-4 outline-none ${frame}`}>
            <div role="status">
                {done ? (
                    <p className="flex items-center gap-2.5 text-[22px] font-bold">
                        <CircleCheck className="h-8 w-8 shrink-0 text-emerald-700" aria-hidden="true" />
                        確かめ済み
                    </p>
                ) : (
                    <p className="text-[19px] font-bold">{state === "todo" ? question : "見直したら押してください"}</p>
                )}
                <p className="mt-1 text-base">
                    良 {counts.good} 行・<Count label="否" value={counts.bad} />・<Count label="空欄" value={counts.blank} />
                </p>
                {sogo && sogo.blank > 0 && (
                    <p className="mt-1 text-base"><span className="inline-block">総合点検の {sogo.blank} 行は、空欄のままです</span><span className="inline-block">（今回は機器点検）。</span></p>
                )}
                {!done && <p className="mt-1 text-base"><span className="inline-block">押しても、まだ提出されません。</span><span className="inline-block">あとで取り消せます。</span></p>}
            </div>

            {badRows.length > 0 && (
                <ul aria-label="「否」の行" className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-300 bg-white text-slate-900">
                    {badRows.map((r) => (
                        <li key={r.id}>
                            <button type="button" onClick={() => onGoRow?.(r.id)} className="no-3d flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left">
                                <span className="shrink-0 rounded bg-red-700 px-1.5 text-sm font-bold text-white">否</span>
                                <span className="min-w-0 flex-1 text-base leading-snug">
                                    {r.path && <span className="block text-sm">{r.path}</span>}
                                    <strong>{r.label}</strong>
                                    {r.text && <span className="ml-2 inline-block [overflow-wrap:anywhere]">{r.text}</span>}
                                    {r.missing.length > 0 && <span className="block text-[15px] font-semibold text-amber-800">空欄: {r.missing.join("・")}</span>}
                                </span>
                                <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {sogo && sogo.good > 0 && (
                <div className="mt-3 rounded-lg border border-amber-500 bg-white p-3 text-slate-900">
                    <p className="flex items-start gap-1.5 text-base">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                        <span>今回は機器点検ですが、総合点検の <strong className="whitespace-nowrap">{sogo.good} 行に「良」</strong>が入っています。</span>
                    </p>
                    <button type="button" onClick={() => { sogo.onClear(); focusBox() }} className="mt-2 min-h-14 w-full rounded-lg border-2 border-slate-500 bg-white px-3 text-[17px] font-bold text-slate-900">
                        総合点検の行を空欄に戻す
                    </button>
                </div>
            )}
            {/* ★fill を出す箱と filled の箱は同じ高さにする（下の「確かめました」が動かない） */}
            {filled && !notice && (
                <div className="mt-3 flex min-h-28 items-center justify-between gap-2">
                    <p role="status" className="flex min-w-0 items-start gap-1.5 text-base font-semibold">
                        <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                        <span>{filled.text}</span>
                    </p>
                    <button type="button" onClick={filled.onUndo} className="inline-flex min-h-11 shrink-0 items-center text-base font-semibold underline underline-offset-4">
                        取り消す
                    </button>
                </div>
            )}
            {notice && (
                <div className={`mt-3 ${fill ? "flex min-h-28 flex-col justify-center gap-2" : ""}`}>
                    {/* ★行のどこを押しても動く。右端の「見る」だけだと 32×44px で、手袋では半分しか当たらなかった（2026-12-26・ずれを仮定して計算） */}
                    <button type="button" onClick={notice.onPress} className="no-3d flex min-h-12 w-full items-center justify-between gap-2 text-left text-base">
                        <span className="flex min-w-0 items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                            <span>{notice.text}<span className="whitespace-nowrap">{notice.count}</span></span>
                        </span>
                        <span className="shrink-0 font-semibold underline underline-offset-4">{notice.action}</span>
                    </button>
                    {fill && (
                        <button type="button" onClick={fill.onPress} className="min-h-14 w-full rounded-lg border-2 border-slate-500 bg-white px-3 text-[17px] font-bold text-slate-900">
                            {fill.action}
                        </button>
                    )}
                </div>
            )}

            {!done && (
                <button
                    type="button"
                    onClick={() => { onConfirm(); focusBox() }}
                    className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-lg bg-cta-600 px-4 text-[19px] font-bold text-white hover:bg-cta-700"
                >
                    <CircleCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
                    {DEFAULT_GOOD_CONFIRM_LABEL}
                </button>
            )}
            {counts.blank > 0 && (
                <Button type="button" variant="outline" onClick={onFillBlanks} className="mt-3 h-auto min-h-11 w-full whitespace-normal px-4 py-2 text-base text-slate-900">
                    <CheckCheck className="mr-1.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    空欄をすべて「良」にする
                </Button>
            )}
            {done && (
                <button type="button" onClick={() => { onUndo(); focusBox() }} className="mt-1 inline-flex min-h-11 items-center text-[15px] font-medium underline underline-offset-4">
                    確かめ済みを取り消す
                </button>
            )}
        </div>
    )
}

/** 1 行以上あるときだけ太く（0 行は目立たせない） */
function Count({ label, value }: { label: string; value: number }) {
    return value > 0 ? <strong>{label} {value} 行</strong> : <>{label} {value} 行</>
}
