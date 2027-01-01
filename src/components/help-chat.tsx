"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { ChevronLeft, Mail, MessageCircle, X } from "lucide-react"
import { HelpAnswer, HelpTopicList } from "@/components/help-answers"
import HelpAsk from "@/components/help-ask"
import HelpButton from "@/components/help-button"
import { useSupportContact } from "@/hooks/use-support-contact"
import { helpTopicsAt, isBeforeLogin } from "@/lib/help-answers"
import { isHelpGate, type HelpGate } from "@/lib/help-ask"
import { onHelpAsked } from "@/lib/help-open"

/** 窓の下に並ぶボタン */
const WIDE = "inline-flex min-h-14 w-full items-center justify-center gap-1.5 rounded-md border bg-white text-base font-semibold"

/** いま「文で聞く」を使えるか。★圏外・4 秒待っても返らないときは null（分からない） */
async function readGate(): Promise<HelpGate | null> {
    try {
        const res = await fetch("/api/help/ask", { cache: "no-store", signal: AbortSignal.timeout(4000) }) // fetch-ok: PDF ではない
        const { gate } = (await res.json()) as { gate?: unknown }
        return isHelpGate(gate) ? gate : null
    } catch {
        return null
    }
}

/**
 * 「困ったとき」（画面のいちばん上の帯・2026-12-31）。押すと、下から窓が出る。
 *
 * ■ なぜここか
 *   前は右下に丸いボタンが浮いていて、点検票では 209 か所のうち 161 か所で、判定などの押す所に重なっていた。
 *   ★浮かせるボタンに戻さない。
 * ■ 窓の中（2027-01-01）: よくある困りごとの一覧 → 答え（src/lib/help-answers.ts）。一覧に無いことだけ「文で聞く」（src/components/help-ask.tsx）
 *   ★前はすぐに外のチャット（Dify）が出て、何を書けばよいか分からず、圏外では何もできなかった
 *   ★閉じても、見ていた面のまま（1 をして戻り、2 を読む人のため）
 * ■ 「文で聞く」を出すのは、ログインしていて、止めていないときだけ（上限に当たったことは、押した先で伝える）。それ以外は、同じ所に「運営に聞く」を出す
 */
export default function HelpChat() {
    const pathname = usePathname()
    const topics = helpTopicsAt(pathname)
    const outside = isBeforeLogin(pathname)
    const { email, mailto } = useSupportContact()
    const sheet = useRef<HTMLDialogElement>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    /** 見ている面。"list" … 一覧／"ask" … 文で聞く／そのほか … 困りごとの id */
    const [view, setView] = useState("list")
    /** 「文で聞く」を使えるか。null … まだ分からない（★その間はボタンを押せなくする。押すときに「運営に聞く」へ替わると、押しまちがえる） */
    const [gate, setGate] = useState<HelpGate | null>(null)
    // ★いまの画面に無い困りごと（ログインの前に見ていた「ログインできない」など）は、一覧に戻す
    const topic = topics.find((t) => t.id === view)
    const canWrite = !outside && gate !== "off"
    const asking = view === "ask" && canWrite

    useEffect(() => onHelpAsked(() => {
        sheet.current?.showModal()
        // ★圏外などで分からないときは、前のまま。はじめてなら使えるとみて出す（使えないときに押しても、その面で伝わる）
        if (!outside) void readGate().then((now) => setGate((before) => now ?? before ?? "ok"))
    }), [outside])

    // キーボードが出ている間は、見えている所に窓を合わせる（iPhone では、画面の下に貼った欄がキーボードに隠れる）
    useEffect(() => {
        const seen = window.visualViewport
        const box = sheet.current
        if (!asking || !seen || !box) return
        const fit = () => {
            const hidden = window.innerHeight - seen.height - seen.offsetTop
            const typing = hidden > 120
            box.style.top = typing ? `${seen.offsetTop + 8}px` : ""
            box.style.bottom = typing ? `${hidden}px` : ""
        }
        seen.addEventListener("resize", fit)
        seen.addEventListener("scroll", fit)
        return () => {
            seen.removeEventListener("resize", fit)
            seen.removeEventListener("scroll", fit)
            box.style.top = box.style.bottom = ""
        }
    }, [asking])

    // 押したボタンは面ごと消えるので、焦点を見出しに移す（続きから操作・読み上げできるように）
    useEffect(() => { if (sheet.current?.open) heading.current?.focus({ preventScroll: true }) }, [view])

    const back = (
        <button type="button" onClick={() => setView("list")} className="no-3d -ml-2 inline-flex min-h-12 shrink-0 items-center gap-0.5 pr-3 text-base font-bold text-brand-700">
            <ChevronLeft className="h-5.5 w-5.5" aria-hidden="true" />
            ほかの困りごと
        </button>
    )

    return (
        <>
            <HelpButton />
            <dialog
                ref={sheet}
                aria-label="困ったとき"
                // ★暗い所（窓の外）を押しても閉じる
                onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}
                className="fixed inset-x-0 bottom-0 top-14 m-0 h-auto max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-2xl bg-white p-0 text-slate-900 backdrop:bg-slate-900/50 open:flex sm:mx-auto sm:max-w-2xl"
            >
                {!asking && (
                    <>
                        <div className={`shrink-0 border-b border-slate-200 px-4 pb-3 ${topic ? "pt-1" : "pt-3"}`}>
                            {topic && back}
                            <h2 ref={heading} tabIndex={-1} className="text-xl font-bold leading-snug outline-none">{topic ? topic.question : "何に困っていますか？"}</h2>
                        </div>
                        {/* ★面が替わったら、頭から見せる（key） */}
                        <div key={view} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                            {topic
                                ? <HelpAnswer topic={topic} onLeave={() => sheet.current?.close()} />
                                : <HelpTopicList topics={topics} onPick={setView} />}
                            {/* ★AI に聞きたくない人のために、運営への道も一覧の終わりに置く（使えないときは、下のボタンが「運営に聞く」になる） */}
                            {!topic && canWrite && gate && (
                                <a href={mailto("点検アプリについて")} className="mx-auto my-2 flex min-h-12 w-fit items-center gap-1.5 px-3 text-base font-semibold text-slate-700 underline underline-offset-4">
                                    <Mail className="h-5 w-5" aria-hidden="true" />
                                    運営に聞く（メール）
                                </a>
                            )}
                        </div>
                    </>
                )}
                {/* ★ほかの面を見ている間も、消さずに隠す（書きかけとやり取りが残る）。★ログインの画面に出たら捨てる（次の人に見せない） */}
                {!outside && (
                    <div className={asking ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                        <HelpAsk heading={asking ? heading : undefined} back={back} onClose={() => sheet.current?.close()} gate={gate ?? "ok"} onGate={setGate} />
                    </div>
                )}
                {/* ★ボタンは下に（片手の親指が届く・行をさがす窓と同じ） */}
                {!asking && (
                    <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-slate-200 bg-white px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
                        {canWrite ? (
                            <button type="button" onClick={() => setView("ask")} disabled={!gate} className={`${WIDE} border-brand-600 text-brand-800 disabled:border-slate-300 disabled:text-slate-500`}>
                                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                                文で聞く
                            </button>
                        ) : (
                            <a href={mailto("点検アプリについて")} className={`${WIDE} border-brand-600 text-brand-800`}>
                                <Mail className="h-5 w-5" aria-hidden="true" />
                                運営に聞く
                            </a>
                        )}
                        <button type="button" onClick={() => sheet.current?.close()} className={`${WIDE} border-slate-500 text-slate-900`}>
                            <X className="h-5 w-5" aria-hidden="true" />
                            閉じる
                        </button>
                        {/* ★メールのアプリが無いパソコンでは、押しても何も開かない。アドレスを字でも出す */}
                        {!canWrite && <p className="col-span-2 break-all pb-1 text-center text-sm text-slate-700">運営のメール: {email}</p>}
                    </div>
                )}
            </dialog>
        </>
    )
}
