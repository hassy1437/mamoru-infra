"use client"

import { useEffect, useRef, useState } from "react"
import { CircleHelp, Loader2, X } from "lucide-react"
import { useOnline } from "@/hooks/use-online"
import { HELP_CHAT_URL } from "@/lib/help-chat"

/**
 * 「困ったとき」（画面のいちばん上の帯・2026-12-31）。押すと、下からチャットの窓が出る。
 *
 * ■ なぜここか
 *   前は右下に丸いボタンが浮いていて、点検票では 209 か所のうち 161 か所で、判定などの押す所に重なっていた。
 *   ★浮かせるボタンに戻さない。
 * ■ 外のサービスのプログラムは読まない。チャットの中身も、押したときに初めて読む（画面が軽くなる）
 * ■ ★「個人の情報は書かない」は外さない（第3編の読み合わせ P3・2026-10-17）。書いたものは外のサービスへ送られる。
 */
export default function HelpChat() {
    const online = useOnline()
    const sheet = useRef<HTMLDialogElement>(null)
    const frame = useRef<HTMLIFrameElement>(null)
    /** 読みに行った回数（0 なら、まだ押していない） */
    const [visit, setVisit] = useState(0)
    const [connected, setConnected] = useState(false)

    // ★つながったかは、チャットの画面からの知らせで見る（iframe の onLoad は、つながらなかったときにも来る）
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            if (event.source === frame.current?.contentWindow && event.data?.type === "dify-chatbot-iframe-ready") setConnected(true)
        }
        window.addEventListener("message", onMessage)
        return () => window.removeEventListener("message", onMessage)
    }, [])

    const open = () => {
        // ★つながっていなければ読み直す。つながったあとは、閉じても消さない（書きかけと会話が残る）
        if (!connected) setVisit((n) => n + 1)
        sheet.current?.showModal()
    }

    return (
        <>
            {/* ★反応する範囲は、帯の高さいっぱい（48px）。白い枠はその中に描く */}
            <button type="button" onClick={open} className="-mr-2 flex h-12 shrink-0 items-center px-2">
                <span className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/70 px-3 text-[15px] font-bold">
                    <CircleHelp className="h-4.5 w-4.5" aria-hidden="true" />
                    困ったとき
                </span>
            </button>
            <dialog
                ref={sheet}
                aria-label="困ったとき"
                // ★暗い所（窓の外）を押しても閉じる
                onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}
                className="fixed inset-x-0 bottom-0 top-14 m-0 h-auto max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-2xl bg-white p-0 text-slate-900 backdrop:bg-slate-900/50 open:flex sm:mx-auto sm:max-w-2xl"
            >
                <div className="shrink-0 border-b border-slate-200 px-4 py-2.5">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                        <h2 className="text-xl font-bold">困ったとき</h2>
                        <p className="text-sm text-slate-700">外部のサービス（Dify）です</p>
                    </div>
                    <p className="text-base">聞きたいことを下に書いてください。</p>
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
                        <iframe key={visit} ref={frame} src={HELP_CHAT_URL} title="困ったときのチャット" allow="fullscreen;microphone;clipboard-write" className="block h-full w-full border-0" />
                    )}
                </div>
                {/* ★「閉じる」は下に（片手の親指が届く・行をさがす窓と同じ） */}
                <div className="shrink-0 border-t border-slate-200 bg-white px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
                    <button type="button" onClick={() => sheet.current?.close()} className="inline-flex min-h-14 w-full items-center justify-center gap-1 rounded-md border border-slate-500 bg-white text-base font-semibold text-slate-900">
                        <X className="h-5 w-5" aria-hidden="true" />
                        閉じる
                    </button>
                </div>
            </dialog>
        </>
    )
}
