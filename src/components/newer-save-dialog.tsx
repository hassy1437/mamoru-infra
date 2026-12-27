"use client"

import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { formatJstShort } from "@/lib/date-utils"
import type { NewerSave } from "@/lib/draft-saver"
import { gistOf } from "@/lib/form-gist"

const CHOICE = "h-auto min-h-14 w-full whitespace-normal rounded-xl px-4 py-3 text-lg font-bold leading-snug"
/**
 * ★緑は、いつも「だれの分も消えない」ほうだけに使う。
 *   字を読まずに緑を押す人が、ほかの人の分を消したことに気づかなかった（2026-12-27 の模擬の人の試し）
 */
const SAFE = `${CHOICE} bg-brand-600 text-white hover:bg-brand-700`
const ERASE = `${CHOICE} bg-red-700 text-white hover:bg-red-800`

const NAMES = { mine: "自分の分", theirs: "ほかの人の分" } as const
type Side = keyof typeof NAMES
const other = (side: Side): Side => (side === "mine" ? "theirs" : "mine")

type BadRowsOf = (payload: unknown) => string[]

export type NewerChoice = {
    newer: NewerSave
    onDevice: boolean
    /** 下の帯の「残すほうを選ぶ」から開いた（選ぶところから出す） */
    picking: boolean
}

/**
 * 開いたあとに、ほかの人（またはほかの画面）が同じ点検票を保存していたとき、どちらを残すか選んでもらう。
 * ★選ぶまでは送らない（src/lib/draft-saver.ts）。片方が消えるので、消える中身を見せて、もう一度確かめる
 */
export function NewerSaveDialog({ choice, mine, badRowsOf, onKeepMine, onTakeTheirs, onLater }: {
    choice: NewerChoice | null
    /** いま画面にある中身 */
    mine: unknown
    /** 「否」の行の名前 */
    badRowsOf: BadRowsOf
    onKeepMine: () => void
    onTakeTheirs: () => Promise<void>
    onLater: () => void
}) {
    // 知らせのたびに、はじめから出す
    return choice && createPortal(
        <Choose key={choice.newer.updatedAt} {...choice} mine={mine} badRowsOf={badRowsOf} onKeepMine={onKeepMine} onTakeTheirs={onTakeTheirs} onLater={onLater} />,
        document.body,
    )
}

function Choose({ newer, onDevice, picking, mine, badRowsOf, onKeepMine, onTakeTheirs, onLater }: NewerChoice & {
    mine: unknown
    badRowsOf: BadRowsOf
    onKeepMine: () => void
    onTakeTheirs: () => Promise<void>
    onLater: () => void
}) {
    const titleId = useId()
    const [step, setStep] = useState<"told" | "pick" | Side>(picking ? "pick" : "told")
    const [busy, setBusy] = useState(false)
    // ★見出しから読み上げる。ボタンに合わせると、打っている途中の Enter で選んでしまう
    const title = useRef<HTMLHeadingElement>(null)
    useEffect(() => { title.current?.focus() }, [step])

    const gistOfForm = (payload: unknown) => gistOf(badRowsOf(payload), (payload as { notes?: unknown } | null)?.notes)
    const gist = { mine: gistOfForm(mine), theirs: gistOfForm(newer.payload) }
    const panel = (heading: ReactNode, body: ReactNode) => (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <div className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
                <h2 id={titleId} ref={title} tabIndex={-1} className="text-xl font-bold leading-snug text-slate-900 outline-none">{heading}</h2>
                {body}
            </div>
        </div>
    )

    if (step === "told") return panel(
        // ★見出しで「まだ送れていない」と言う。緑のボタンで窓が閉じると、保存できたと思い込む人がいた（同じ日の試し）
        <><span className="inline-block">ほかの人も書いたので、</span><span className="inline-block">まだ送れていません</span></>,
        <>
            <p className="mt-2 text-base leading-relaxed text-slate-700">
                どちらの分も消さないように、<span className="inline-block">止めています。</span>
                <strong className="inline-block">{onDevice ? "自分の分は端末に残ります。" : "この画面を閉じると、自分の分が消えます。"}</strong>
            </p>
            <div className="mt-5 space-y-3">
                <Button type="button" className={`${SAFE} flex-col`} onClick={onLater}>
                    このまま続ける
                    <span className="text-base font-medium">まだ送りません</span>
                </Button>
                <Button type="button" variant="outline" className={CHOICE} onClick={() => setStep("pick")}>どちらを残すか選ぶ</Button>
            </div>
        </>,
    )

    if (step === "pick") return panel(
        // ★「残し／ます」のように、言葉の途中で折り返さない（幅 320）
        <>どちらを<span className="inline-block">残しますか？</span></>,
        <>
            <p className="mt-2 text-base leading-relaxed text-slate-700">
                <span className="inline-block">残さないほうは、</span><span className="inline-block">数字も全部消えます。</span><span className="inline-block">先に、その人と話してください。</span>
            </p>
            <div className="mt-5 space-y-3">
                {(["mine", "theirs"] as const).map((side) => (
                    <Button key={side} type="button" variant="outline" className={`${CHOICE} flex-col items-start text-left`} onClick={() => setStep(side)}>
                        {NAMES[side]}を残す
                        <span className="text-base font-medium text-slate-700 [overflow-wrap:anywhere]">{gist[side]}</span>
                        <span className="text-base font-bold text-red-700">{NAMES[other(side)]}は消えます</span>
                    </Button>
                ))}
                <Button type="button" className={SAFE} onClick={onLater}>選ばずに戻る</Button>
            </div>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
                ほかの人の分は、{formatJstShort(newer.updatedAt)} に保存されました。<span className="inline-block">自分が、ほかの画面や端末で</span><span className="inline-block">書いた分のこともあります。</span>
            </p>
        </>,
    )

    return panel(
        <>{NAMES[other(step)]}を<span className="inline-block">消しますか？</span></>,
        <>
            {/* ★見せる中身は「否」の行の名前と備考だけ。それしか消えないように読ませない */}
            <p className="mt-2 text-base font-bold leading-relaxed text-red-700">
                <span className="inline-block">数字も全部消えます。</span><span className="inline-block">元に戻せません。</span>
            </p>
            <p className="mt-1 text-base leading-relaxed text-slate-700 [overflow-wrap:anywhere]">主な中身: {gist[other(step)]}</p>
            <div className="mt-5 space-y-3">
                <Button
                    type="button"
                    disabled={busy}
                    aria-busy={busy}
                    className={ERASE}
                    onClick={async () => {
                        if (step === "mine") return onKeepMine()
                        setBusy(true)
                        await onTakeTheirs()
                        setBusy(false)
                    }}
                >
                    消して、{NAMES[step]}を残す
                </Button>
                <Button type="button" disabled={busy} className={SAFE} onClick={() => setStep("pick")}>やめる</Button>
            </div>
        </>,
    )
}
