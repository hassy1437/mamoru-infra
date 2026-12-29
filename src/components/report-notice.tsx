"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { Loader2, LogIn, RotateCw } from "lucide-react"
import { useScreenRefresh } from "@/hooks/use-screen-refresh"
import type { Why } from "@/lib/report-check"

/** 押したボタンのすぐ下に出す。★画面の外なら、見える所まで動かす（出たことに気づかない） */
function useShownInView<T extends HTMLElement>() {
    const ref = useRef<T>(null)
    // ★{ } で包む。新しい Chrome の scrollIntoView は Promise を返し、そのまま返すと、消えるときに画面ごとエラーになる
    useEffect(() => { ref.current?.scrollIntoView({ block: "nearest" }) }, [])
    return ref
}

/**
 * 画面を開いたあとに、ほかの人や別の画面が保存・納品・確定したことの知らせ（2026-12-29）。
 * ★画面を新しくすると消える（呼ぶ側が、画面の中身が替わったら出すのをやめる）
 */
export function ReportChanged({ taken, names, onRefreshed, children }: {
    /** 先に納品・確定されていたときの言い方（「すでに納品されています。」） */
    taken?: string | null
    /** 直されたもの */
    names: readonly string[]
    /** 画面を新しくし終えた（知らせを消す） */
    onRefreshed: () => void
    children?: ReactNode
}) {
    const ref = useShownInView<HTMLDivElement>()
    const { refreshing, refresh } = useScreenRefresh()
    // ★中身が替わったかでは消さない。押す前に画面が新しくなっていると、替わらずに残り続ける
    const asked = useRef(false)
    useEffect(() => {
        if (asked.current && !refreshing) onRefreshed()
        asked.current = refreshing
    }, [refreshing, onRefreshed])
    // ★新しくしている間は、この画面のボタンを受け付けない（前の中身で押すと、新しくなった画面に古い知らせが出る）。
    //   リンクは押せる。開いている窓の中も止めない（閉じられなくなる）
    useEffect(() => {
        if (!refreshing) return
        const page = ref.current?.closest("[data-report-page]")
        const hold = (event: MouseEvent) => {
            const button = event.target instanceof Element ? event.target.closest("button, input, label") : null
            if (!button || !page?.contains(button) || button.closest('[role="dialog"]')) return
            event.preventDefault()
            event.stopPropagation()
        }
        document.addEventListener("click", hold, true)
        return () => document.removeEventListener("click", hold, true)
    }, [refreshing, ref])
    return (
        <div ref={ref} role="alert" className="mt-3 scroll-mb-24 rounded-2xl bg-brand-800 p-4 text-white shadow-xl">
            {taken && <p className="text-base font-bold">{taken}</p>}
            {names.length > 0 && (
                <>
                    <p className="text-base font-bold">この画面を開いたあとに、<span className="inline-block">直されたものがあります。</span></p>
                    <ul className="mt-1 text-base">{names.map((name) => <li key={name}>・{name}</li>)}</ul>
                </>
            )}
            {children && <p className="mt-1 text-base">{children}</p>}
            <button
                type="button"
                onClick={refresh}
                disabled={refreshing}
                aria-busy={refreshing}
                className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-lg bg-white px-4 text-lg font-bold text-brand-800"
            >
                {refreshing ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <RotateCw className="h-5 w-5" aria-hidden="true" />}
                {refreshing ? "新しくしています…" : "画面を新しくする"}
            </button>
        </div>
    )
}

/** 「、」「。」で区切る。★言葉の途中で折り返すと読みにくい（「押してくだ／さい。」） */
const phrases = (text: string) => text.match(/[^、。]+[、。]?/g) ?? [text]

/** うまくいかなかったことと、次にすること。title … いまどうなっているか（「まだ納品していません。」） */
export function ReportProblem({ title, why, calm = false, children }: {
    title: string
    why: Why | "fit"
    /** 失敗と決まっていない（赤くしない） */
    calm?: boolean
    children: string
}) {
    const ref = useShownInView<HTMLDivElement>()
    const pathname = usePathname()
    return (
        <div ref={ref} role="alert" className="space-y-1">
            <p className={`text-base font-bold ${calm ? "text-slate-900" : "text-red-600"}`}>{title}</p>
            <p className="text-base leading-relaxed text-slate-700">{phrases(children).map((part, i) => <span key={i} className="inline-block">{part}</span>)}</p>
            {why === "auth" && (
                <a
                    href={`/login?redirectTo=${encodeURIComponent(pathname)}`}
                    className="mt-2 flex min-h-14 w-full items-center justify-center gap-2 rounded-lg border-2 border-brand-600 bg-white px-4 text-lg font-bold text-brand-700"
                >
                    <LogIn className="h-5 w-5" aria-hidden="true" />
                    ログインする
                </a>
            )}
        </div>
    )
}
