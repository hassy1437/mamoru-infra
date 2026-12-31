"use client"

import type { RefObject } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

const SIDE = "inline-flex min-h-12 min-w-24 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-4 text-base font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"

/**
 * 一覧のページ送り（物件・報告書・2027-01-01）。
 * ★スマホは「前へ」「2 / 8」「次へ」の 3 つだけ。以前は 32px の数字のボタンがくっついて並び、「前へ」「次へ」が縦に折れて、画面の端からはみ出した
 */
export default function Pager({ page, total, onPage, top }: {
    /** 0 から数える */
    page: number
    total: number
    onPage: (page: number) => void
    /** 替えたあとに見せる所（一覧の頭）。押す所は一覧のいちばん下なので、そのままだと次のページの下が見える */
    top: RefObject<HTMLElement | null>
}) {
    if (total <= 1) return null
    const go = (to: number) => {
        onPage(to)
        requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" }))
    }
    return (
        <nav aria-label="ページ送り" className="mt-6 flex items-center justify-between gap-3 border-t border-slate-200 pt-4 sm:justify-center">
            <button type="button" onClick={() => go(page - 1)} disabled={page === 0} className={SIDE}>
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                前へ
            </button>
            <p role="status" className="whitespace-nowrap text-base font-bold text-slate-700 sm:hidden">
                {page + 1} / {total}<span className="sr-only"> ページ</span>
            </p>
            {/* マウスで選ぶ幅では、番号でも移れる */}
            <div className="hidden flex-wrap justify-center gap-2 sm:flex">
                {Array.from({ length: total }, (_, i) => (
                    <button
                        key={i}
                        type="button"
                        onClick={() => go(i)}
                        aria-label={`${i + 1} ページ`}
                        aria-current={i === page ? "page" : undefined}
                        className={`h-10 min-w-10 rounded-lg px-2 text-sm ${i === page ? "bg-brand-600 font-bold text-white" : "text-slate-700 hover:bg-slate-100"}`}
                    >
                        {i + 1}
                    </button>
                ))}
            </div>
            <button type="button" onClick={() => go(page + 1)} disabled={page === total - 1} className={SIDE}>
                次へ
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
        </nav>
    )
}
