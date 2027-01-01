"use client"

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowUp, ChevronRight, Loader2, Mail, X } from "lucide-react"
import { useOnline } from "@/hooks/use-online"
import { useSupportContact } from "@/hooks/use-support-contact"
import {
    HELP_CLOSED_WORDS, HELP_QUESTION_MAX, helpScreenOf, isHelpAskResponse, splitNames, splitPhrases,
    type HelpAskResponse, type HelpClosed, type HelpGate, type HelpReply,
} from "@/lib/help-ask"

/** 例。★「よくある困りごと」の一覧に無いもの・このまま聞けるもの */
const EXAMPLES = ["途中でやめたら消える？", "去年と同じ建物を、また点検する", "若い人にも使ってもらいたい"] as const
/** ★サーバーは 60 秒で打ち切る。それより少し長く待つ */
const WAIT_MS = 65_000

type Turn = {
    id: string
    question: string
    /** asking … 待っている／lost … 届いたか分からない（同じ番号で聞き直す）／wait … サーバーがまだ考えている／login … ログインが切れた */
    status: "asking" | "done" | "failed" | "lost" | "wait" | "login"
    reply?: HelpReply
    refunded?: boolean
}

/**
 * 「文で聞く」（2027-01-01・前は外のチャット Dify を埋め込んでいた）。答えるのは Claude（src/lib/help-ask-server.ts）。
 *
 * ■ 読むのは、現場の人。答えは「よくある困りごと」と同じ形（言い切り → 番号の手順）で出す
 * ■ ★「AI が答えます」と「個人の情報は書かない」は、いつも出しておく（第3編の読み合わせ P3・2026-10-17）
 * ■ 書きかけと、やり取りは、窓を閉じても残る（親が消さずに隠す）。端末には残さない（画面を読み直すと消える）
 * ■ 答えが届かなかったら、同じ番号で聞き直す。サーバーに答えが残っていれば、回数を使わずに返ってくる
 */
export default function HelpAsk({ heading, back, onClose, gate, onGate }: {
    heading?: RefObject<HTMLHeadingElement | null>
    back: ReactNode
    onClose: () => void
    gate: HelpGate
    onGate: (gate: HelpGate) => void
}) {
    const online = useOnline()
    const screen = helpScreenOf(usePathname())
    const [turns, setTurns] = useState<Turn[]>([])
    const [text, setText] = useState("")
    const thread = useRef<string | null>(null)
    const latest = useRef<HTMLLIElement>(null)
    const busy = turns.some((t) => t.status === "asking")
    const closed: HelpClosed | null = gate === "ok" ? null : gate
    const canAsk = online && !busy && text.trim() !== ""

    // 聞いたとき・答えが出たとき、その質問を頭に出す
    const latestState = turns.at(-1)?.status
    useEffect(() => { latest.current?.scrollIntoView({ block: "start", behavior: "instant" }) }, [turns.length, latestState])

    const put = (id: string, next: Partial<Turn>) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...next } : t)))

    async function send(id: string, question: string) {
        thread.current ??= crypto.randomUUID()
        const res = await post({ id, thread: thread.current, screen, question })
        if (res?.state === "stale") {
            // ★同じ番号は失敗で終わっていた。新しい番号で、1 回だけ聞き直す
            const again = crypto.randomUUID()
            put(id, { id: again })
            return show(again, question, await post({ id: again, thread: thread.current, screen, question }))
        }
        show(id, question, res)
    }

    function show(id: string, question: string, res: HelpAskResponse | null) {
        if (!res) return put(id, { status: "lost" })
        if (res.state === "done") return put(id, { status: "done", reply: res.reply })
        if (res.state === "failed") return put(id, { status: "failed", refunded: res.refunded })
        if (res.state === "wait") return put(id, { status: "wait" })
        if (res.state === "login") return put(id, { status: "login" })
        if (res.state === "stale") return put(id, { status: "failed", refunded: false })
        // 上限・止めている。★質問は残さず、書いた文を欄に戻す
        setText((typed) => typed || question)
        setTurns((all) => all.filter((t) => t.id !== id))
        onGate(res.state)
    }

    function ask(question: string) {
        const id = crypto.randomUUID()
        setTurns((all) => [...all, { id, question, status: "asking" }])
        setText("")
        void send(id, question)
    }
    function again(turn: Turn) {
        // ★答えられなかった回は、新しい番号で。届いたか分からない回は、同じ番号で
        const id = turn.status === "failed" ? crypto.randomUUID() : turn.id
        put(turn.id, { id, status: "asking", refunded: undefined })
        void send(id, turn.question)
    }

    return (
        <>
            <div className="shrink-0 border-b border-slate-200 px-4 pb-3 pt-1">
                <div className="flex items-center justify-between gap-x-3">
                    {back}
                    <button type="button" onClick={onClose} className="no-3d -mr-2 inline-flex min-h-12 items-center gap-1 px-2 text-base font-semibold">
                        <X className="h-5 w-5" aria-hidden="true" />
                        閉じる
                    </button>
                </div>
                <h2 ref={heading} tabIndex={-1} className="text-[15px] font-normal leading-normal text-slate-700 outline-none">AI が答えます。まちがうこともあります。</h2>
                <p className="text-[15px] font-bold leading-normal">お客様のお名前・ご連絡先・物件の住所などの<span className="inline-block">個人の情報は、</span><span className="inline-block">書かないでください。</span></p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
                {turns.length === 0 && !closed && (
                    <>
                        <p className="pt-3.5 text-[15px] font-bold text-slate-700">たとえば（押すと、そのまま聞けます）</p>
                        <ul>
                            {EXAMPLES.map((example) => (
                                <li key={example} className="border-b border-slate-200">
                                    <button type="button" disabled={!online} onClick={() => ask(example)} className="no-3d flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-[17px] font-semibold leading-snug active:bg-brand-50 disabled:text-slate-500">
                                        {example}
                                        <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <p className="mt-4 hidden text-[15px] leading-relaxed text-slate-700 pointer-coarse:block">字を打つのが大変なら、キーボードの<b className="text-slate-900">マイク</b>を<span className="inline-block">押して話してください。</span></p>
                    </>
                )}
                <ul>
                    {turns.map((turn, i) => (
                        <li key={turn.id} ref={i === turns.length - 1 ? latest : undefined} className="scroll-mt-0 pt-4">
                            <p className="ml-auto w-fit max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-brand-100 px-3.5 py-2.5 text-[17px] leading-normal">{turn.question}</p>
                            <div role="status">
                                <Answer turn={turn} online={online} onAgain={() => again(turn)} />
                            </div>
                        </li>
                    ))}
                </ul>
                {!online && (
                    <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3.5 py-3 text-[17px] leading-relaxed text-amber-950">
                        いまは圏外です。<span className="inline-block">電波が戻ると、聞けます。</span><br />
                        <b>「ほかの困りごと」</b>は、<span className="inline-block">圏外でも読めます。</span>
                    </p>
                )}
                {closed && (
                    <div role="status" className="pt-5">
                        <p className="text-xl font-bold leading-snug text-brand-800">{HELP_CLOSED_WORDS[closed].title}</p>
                        <p className="mt-1.5 text-[17px] leading-relaxed">{HELP_CLOSED_WORDS[closed].lines.map((l) => <span key={l} className="inline-block">{l}</span>)}</p>
                        <p className="mt-3 text-[17px] leading-relaxed">「ほかの困りごと」の答えは、<span className="inline-block">いつでも読めます。</span></p>
                        <AskOperator />
                    </div>
                )}
            </div>

            {!closed && (
                <form
                    onSubmit={(e) => { e.preventDefault(); if (canAsk) ask(text.trim()) }}
                    className="flex shrink-0 items-end gap-2 border-t border-slate-200 bg-white px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]"
                >
                    {/* ★字は 17px（16px より小さいと、iPhone が画面を拡大する）。★改行では送らない（打っている途中で送ってしまう） */}
                    <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        rows={1}
                        maxLength={HELP_QUESTION_MAX}
                        aria-label="聞きたいこと"
                        placeholder={turns.length > 0 ? "続けて聞く" : "聞きたいこと"}
                        className="field-sizing-content max-h-32 min-h-14 min-w-0 flex-1 resize-none rounded-lg border-2 border-slate-400 bg-white px-3 py-3 text-[17px] leading-normal placeholder:text-slate-500 focus:border-brand-600 focus:outline-none"
                    />
                    <button type="submit" disabled={!canAsk} aria-busy={busy} className="inline-flex min-h-14 w-22 shrink-0 items-center justify-center gap-1 rounded-lg bg-brand-600 text-[17px] font-bold text-white disabled:bg-slate-200 disabled:text-slate-600">
                        <ArrowUp className="h-5 w-5" strokeWidth={2.6} aria-hidden="true" />
                        聞く
                    </button>
                </form>
            )}
        </>
    )
}

/** 1 つ聞く。★届いたか分からないとき（圏外・時間切れ・読めない答え）は null */
async function post(body: { id: string; thread: string; screen: string; question: string }): Promise<HelpAskResponse | null> {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), WAIT_MS)
    try {
        const res = await fetch("/api/help/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: stop.signal }) // fetch-ok: PDF ではない
        const json: unknown = await res.json()
        return isHelpAskResponse(json) ? json : null
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

function Answer({ turn, online, onAgain }: { turn: Turn; online: boolean; onAgain: () => void }) {
    const pathname = usePathname()
    if (turn.status === "asking") {
        return (
            <p className="mt-4 flex items-center gap-2.5 text-[17px] text-slate-700">
                <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                考えています…
            </p>
        )
    }
    if (turn.status === "done" && turn.reply) {
        const { lead, steps, note, ask } = turn.reply
        return (
            <div className="mt-3.5 break-words text-[17px] leading-relaxed">
                <p className="text-xl font-bold leading-snug text-brand-800"><Phrases text={lead} /></p>
                {steps.length > 0 && (
                    <ol className="mt-1 divide-y divide-slate-200">
                        {steps.map((step, i) => (
                            <li key={`${i}-${step}`} className="flex gap-3 py-3">
                                <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-600 font-bold text-white">{i + 1}</span>
                                <p className="min-w-0 flex-1"><Names text={step} /></p>
                            </li>
                        ))}
                    </ol>
                )}
                {note && <p className={steps.length > 0 ? "border-t border-slate-200 pt-3 font-bold text-amber-900" : "mt-1.5"}><Phrases text={note} /></p>}
                {ask && <AskOperator question={turn.question} />}
            </div>
        )
    }
    const words = turn.status === "wait" ? { title: "まだ考えています。", more: "少し待って、もう一度押してください。", button: "答えを見る" }
        : turn.status === "login" ? { title: "ログインが切れています。", more: "ログインし直すと、聞けます。", button: null }
            : { title: "答えを受け取れませんでした。", more: turn.refunded ? "この 1 回は、回数に数えません。" : "", button: "もう一度聞く" }
    return (
        <>
            <div className="mt-4 rounded-lg bg-slate-100 p-3.5">
                <p className="text-[17px] font-bold leading-normal">{words.title}</p>
                {words.more && <p className="text-base leading-relaxed text-slate-700">{words.more}</p>}
                {words.button && (
                    <button type="button" onClick={onAgain} disabled={!online} className="mt-2.5 inline-flex min-h-14 w-full items-center justify-center rounded-lg bg-brand-600 text-[17px] font-bold text-white disabled:bg-slate-300 disabled:text-slate-700">
                        {words.button}
                    </button>
                )}
                {turn.status === "login" && (
                    <Link href={`/login?redirectTo=${encodeURIComponent(pathname)}`} className="mt-2.5 inline-flex min-h-14 w-full items-center justify-center rounded-lg bg-brand-600 text-[17px] font-bold text-white">
                        ログインの画面へ
                    </Link>
                )}
            </div>
            {turn.status !== "login" && <AskOperator question={turn.question} />}
        </>
    )
}

/** 「」の中（ボタンや画面の名前）は太字にして、途中で折り返さない（1 行に入らない長い名前は、ふつうに折り返す） */
const Names = ({ text }: { text: string }) => <>{splitNames(text).map((part, i) => (part.name ? <strong key={i} className={part.text.length <= 14 ? "inline-block" : undefined}>{part.text}</strong> : part.text))}</>

/** 「、」「。」の切れ目で折り返す */
const Phrases = ({ text }: { text: string }) => <>{splitPhrases(text).map((part, i) => <span key={i} className="inline-block"><Names text={part} /></span>)}</>

/** 「運営に聞く」。押すと、メールの書きかけが開く（送るのは本人）。★メールのアプリが無いパソコンのために、アドレスも字で出す */
export function AskOperator({ question }: { question?: string }) {
    const { email, mailto } = useSupportContact()
    return (
        <div className="mt-3.5">
            <a href={mailto("点検アプリについて", question ? `聞きたいこと:\n${question}\n` : undefined)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-lg border-2 border-slate-300 bg-white text-base font-bold text-slate-900">
                <Mail className="h-5 w-5" aria-hidden="true" />
                運営に聞く（メール）
            </a>
            <p className="mt-1.5 break-all text-center text-sm text-slate-700">{email}</p>
        </div>
    )
}
