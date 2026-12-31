"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { ChevronLeft, Loader2, MessageCircle, X } from "lucide-react"
import { HelpAnswer, HelpTopicList } from "@/components/help-answers"
import HelpButton from "@/components/help-button"
import { useOnline } from "@/hooks/use-online"
import { helpTopicsAt } from "@/lib/help-answers"
import { HELP_CHAT_URL } from "@/lib/help-chat"
import { onHelpAsked } from "@/lib/help-open"

/** 窓の下に並ぶボタン */
const WIDE = "inline-flex min-h-14 w-full items-center justify-center gap-1.5 rounded-md border bg-white text-base font-semibold"

/**
 * 「困ったとき」（画面のいちばん上の帯・2026-12-31）。押すと、下から窓が出る。
 *
 * ■ なぜここか
 *   前は右下に丸いボタンが浮いていて、点検票では 209 か所のうち 161 か所で、判定などの押す所に重なっていた。
 *   ★浮かせるボタンに戻さない。
 * ■ 窓の中（2027-01-01）: よくある困りごとの一覧 → 答え（src/lib/help-answers.ts）。一覧に無いことだけ「文で聞く」（外のチャット）
 *   ★前はすぐに外のチャットが出て、何を書けばよいか分からず、圏外では何もできなかった
 *   ★閉じても、見ていた面のまま（1 をして戻り、2 を読む人のため）
 * ■ 外のサービスのプログラムは読まない。チャットの中身も「文で聞く」を押したときに初めて読む
 * ■ ★「個人の情報は書かない」は外さない（第3編の読み合わせ P3・2026-10-17）。書いたものは外のサービスへ送られる。
 */
export default function HelpChat() {
    const online = useOnline()
    const topics = helpTopicsAt(usePathname())
    const sheet = useRef<HTMLDialogElement>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    const frame = useRef<HTMLIFrameElement>(null)
    /** 見ている面。"list" … 一覧／"ask" … 文で聞く／そのほか … 困りごとの id */
    const [view, setView] = useState("list")
    /** 読みに行った回数（0 なら、まだ「文で聞く」を押していない） */
    const [visit, setVisit] = useState(0)
    const [connected, setConnected] = useState(false)
    // ★いまの画面に無い困りごと（ログインの前に見ていた「ログインできない」など）は、一覧に戻す
    const topic = topics.find((t) => t.id === view)
    const asking = view === "ask"

    // ★つながったかは、チャットの画面からの知らせで見る（iframe の onLoad は、つながらなかったときにも来る）
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            if (event.source === frame.current?.contentWindow && event.data?.type === "dify-chatbot-iframe-ready") setConnected(true)
        }
        window.addEventListener("message", onMessage)
        return () => window.removeEventListener("message", onMessage)
    }, [])

    /** ★つながっていなければ読み直す。つながったあとは、閉じても・ほかの面へ移っても消さない（書きかけと会話が残る） */
    const connect = useCallback(() => { if (!connected) setVisit((n) => n + 1) }, [connected, setVisit])
    useEffect(() => onHelpAsked(() => {
        if (asking) connect()
        sheet.current?.showModal()
    }), [asking, connect])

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
                        </div>
                    </>
                )}
                {/* ★ほかの面を見ている間も、消さずに隠す（書きかけと会話が残る） */}
                <div className={asking ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                    <div className="shrink-0 border-b border-slate-200 px-4 pb-2.5 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-x-3">
                            {back}
                            <p className="text-sm text-slate-700">外部のサービス（Dify）です</p>
                        </div>
                        <h2 ref={asking ? heading : undefined} tabIndex={-1} className="text-base font-normal outline-none">聞きたいことを下に書いてください。</h2>
                        <p className="mt-1 text-sm font-bold leading-snug">お客様のお名前・ご連絡先・物件の住所などの<span className="inline-block">個人の情報は、</span><span className="inline-block">書かないでください。</span></p>
                    </div>
                    {/* ★チャットに重ねず、上に並べる（知らせが来なくなっても、書く欄をふさがない） */}
                    <div role="status" className="shrink-0">
                        {!online ? (
                            <p className="bg-amber-50 px-4 py-3 text-base text-amber-950">いまは圏外です。<span className="inline-block">電波が戻ると、使えます。</span></p>
                        ) : visit > 0 && !connected && (
                            <div className="flex items-start gap-3 bg-slate-100 px-4 py-3">
                                <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                                <div>
                                    <p className="text-base font-bold">チャットを開いています…</p>
                                    <p className="text-sm">出てこないときは、<span className="inline-block">閉じて、もう一度押してください。</span></p>
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="min-h-0 flex-1">
                        {visit > 0 && (online || connected) && (
                            <iframe key={visit} ref={frame} src={HELP_CHAT_URL} title="困ったときのチャット" allow="fullscreen;clipboard-write" className="block h-full w-full border-0" />
                        )}
                    </div>
                </div>
                {/* ★ボタンは下に（片手の親指が届く・行をさがす窓と同じ） */}
                <div className={`grid shrink-0 gap-2 border-t border-slate-200 bg-white px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] ${asking ? "" : "grid-cols-2"}`}>
                    {!asking && (
                        <button type="button" onClick={() => { connect(); setView("ask") }} className={`${WIDE} border-brand-600 text-brand-800`}>
                            <MessageCircle className="h-5 w-5" aria-hidden="true" />
                            文で聞く
                        </button>
                    )}
                    <button type="button" onClick={() => sheet.current?.close()} className={`${WIDE} border-slate-500 text-slate-900`}>
                        <X className="h-5 w-5" aria-hidden="true" />
                        閉じる
                    </button>
                </div>
            </dialog>
        </>
    )
}
