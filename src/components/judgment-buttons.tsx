"use client"

import { useState } from "react"

/**
 * 判定（良・否）を 1 タップで入れるボタン（スマホのカード表示・2026-10-20）。
 *
 * ■ なぜ要るか
 *   iPhone のプルダウンは「開く → 選ぶ → 閉じる」の 3 操作で、点検票 23 様式で約 1,370 か所あった。
 *   ボタンなら 1 タップ。もう一度押すと未入力に戻る（プルダウンの「未入力」と同じ値＝空）。
 *   値は今までと同じ（"" / "良" / "否"）。パソコンの表はプルダウンのまま。
 * ■ keep（2026-12-26・消火器の点検票から）
 *   ★現場では「見た」という確認のつもりで、緑の「良」をもう一度押す人がいる。それで黙って空欄になると、
 *     気づかないまま行が抜ける（模擬の人が「消えた」とやめた）。押しても変えずに、下に「空欄にする」を出す。
 */
export default function JudgmentButtons({
    value,
    onChange,
    label,
    tall = false,
    keep = false,
}: {
    value: string
    onChange: (next: string) => void
    /** 読み上げ用（どの行の判定か） */
    label?: string
    /** 高くする（手袋の親指で押す現場向け・2026-12-26 消火器から） */
    tall?: boolean
    /** もう一度押しても空欄に戻さない（空欄にするのは、下に出る「空欄にする」から） */
    keep?: boolean
}) {
    /** もう一度押した判定（"" は出さない）。★自動では消さない（消えると下の行が動く） */
    const [again, setAgain] = useState("")
    const options = [
        { v: "良", on: "border-emerald-600 bg-emerald-600 text-white", mark: "✓" },
        { v: "否", on: "border-red-600 bg-red-600 text-white", mark: "✗" },
    ] as const
    return (
        <>
            <div role="group" aria-label={label ? `${label} の判定` : "判定"} className="grid grid-cols-2 gap-2">
                {options.map((o) => {
                    const pressed = value === o.v
                    return (
                        <button
                            key={o.v}
                            type="button"
                            aria-pressed={pressed}
                            title={pressed && !keep ? "もう一度押すと未入力に戻ります" : undefined}
                            onClick={() => {
                                setAgain(pressed && keep ? o.v : "")
                                if (!(pressed && keep)) onChange(pressed ? "" : o.v)
                            }}
                            className={`${tall ? "h-14 text-lg" : "h-11 text-base"} rounded-md border font-medium transition-colors ${
                                pressed ? o.on : "border-slate-300 bg-white text-slate-700 active:bg-slate-100"
                            }`}
                        >
                            {pressed ? `${o.mark} ${o.v}` : o.v}
                        </button>
                    )
                })}
            </div>
            {again !== "" && again === value && (
                <p className="flex items-center justify-between gap-2 text-[15px] text-slate-700">
                    <span role="status">「{value}」のままです。</span>
                    <button type="button" onClick={() => { setAgain(""); onChange("") }} className="-my-1 inline-flex min-h-12 items-center px-1 font-medium underline underline-offset-4">
                        空欄にする
                    </button>
                </p>
            )}
        </>
    )
}
