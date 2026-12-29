"use client"

import { useEffect } from "react"
import Link from "next/link"
import { ArrowRight, CircleCheck, Smartphone, X } from "lucide-react"
import type { NextForm } from "@/hooks/use-next-form"

export type SaveNoticeInfo = {
    /** 押した時刻（続けて押したときも、出し直す） */
    at: number
    where: "server" | "device"
}

/**
 * 「保存」を押したときの大きな知らせ（2026-12-26・消火器の点検票から）。
 * ★以前は画面のいちばん下と帯に小さな字で出るだけで、押せたのか分からなかった。
 * ★本人が「保存」を押したときだけ出す（自動保存・PDF では出さない）。失敗のときも出さない（帯の赤い字）。
 * ★端末にだけ残せたときは「保存しました」と言わない
 * ★「確かめました」がまだのとき（unconfirmed）のほかは「次へ」を出す。ページのいちばん下にしか無いと、間の備考・集計の空欄を見て
 *   「全部書かないと進めないのか」とやめる人がいた（2026-12-26 の模擬の人の試し・5 人中 2 人）
 */
export function SaveNotice({
    info,
    unconfirmed,
    confirmed = null,
    next,
    onGo,
    onClose,
}: {
    info: SaveNoticeInfo | null
    /** 「確かめました」がまだか */
    unconfirmed: boolean
    /** 確かめ済みのときの一言。確かめたあとに直した人が「もう一度押すのか」と迷う（2026-12-26 の模擬の人の試し） */
    confirmed?: string | null
    /** 次の点検票（無ければ結果出力）。端末にだけ残せたときの行き先は src/hooks/use-next-form.ts */
    next: NextForm
    onGo: () => void
    onClose: () => void
}) {
    useEffect(() => {
        if (!info) return
        // ★読んで押すものがあるので長めに。消えたあとも、確かめ忘れ・次の点検票へは帯に残る
        const t = window.setTimeout(onClose, 10_000)
        return () => window.clearTimeout(t)
    }, [info, onClose])

    // ★チャットの丸いボタン（いちばん手前に出る）が「最後の確かめへ」に重なるので、知らせが出ている間だけ隠す（app/layout.tsx の CSS）
    const open = info !== null
    useEffect(() => {
        if (!open) return
        document.body.classList.add("save-notice-open")
        return () => document.body.classList.remove("save-notice-open")
    }, [open])

    return (
        <div role="status" className="pointer-events-none fixed inset-x-4 bottom-[calc(var(--mamoru-bottom-bar,0px)+0.75rem)] z-50 mx-auto mb-0 max-w-md">
            {info && (
                <div className="pointer-events-auto rounded-2xl bg-brand-800 p-4 text-white shadow-xl">
                    <div className="flex items-start gap-3">
                        {info.where === "server"
                            ? <CircleCheck className="h-8 w-8 shrink-0" aria-hidden="true" />
                            : <Smartphone className="h-8 w-8 shrink-0" aria-hidden="true" />}
                        <p className="min-w-0 flex-1 text-balance text-2xl font-bold">{info.where === "server" ? "保存しました" : "この端末に残しました"}</p>
                        <button type="button" onClick={onClose} aria-label="知らせを閉じる" className="-mr-2 -mt-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center">
                            <X className="h-6 w-6" aria-hidden="true" />
                        </button>
                    </div>
                    {info.where === "device" && (
                        <p className="mt-1 text-base font-medium">この画面を閉じても消えません。<span className="inline-block">電波の届く所で、</span><span className="inline-block">このアプリを開くと</span><span className="inline-block">送ります。</span></p>
                    )}
                    {confirmed && <p className="mt-1 text-base font-medium">{confirmed}</p>}
                    {unconfirmed && (
                        // ★途中で保存する人（1 本見るごと）にも出るので、催促にしない。幅 320 では、ボタンが次の行に回る
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-white/30 pt-3">
                            <p className="whitespace-nowrap text-base font-semibold">ぜんぶ見終わったら</p>
                            <button type="button" onClick={onGo} className="inline-flex min-h-12 flex-1 items-center justify-center whitespace-nowrap rounded-lg bg-white px-3.5 text-base font-bold text-brand-800">
                                最後の確かめへ
                            </button>
                        </div>
                    )}
                    {!unconfirmed && next.note && <p className="mt-3 border-t border-white/30 pt-3 text-base font-semibold">{next.note.split(/(?<=、)/).map((part) => <span key={part} className="inline-block">{part}</span>)}</p>}
                    {!unconfirmed && next.go && (
                        <Link href={next.go.href} className="mt-3 flex min-h-14 w-full items-center justify-between gap-2 rounded-lg bg-cta-600 px-4 py-2 text-lg font-bold leading-snug text-white hover:bg-cta-700">
                            <span>{next.go.label}</span>
                            <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
                        </Link>
                    )}
                </div>
            )}
        </div>
    )
}
