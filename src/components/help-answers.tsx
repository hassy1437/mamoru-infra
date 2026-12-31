"use client"

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowRight, ChevronRight } from "lucide-react"
import { useOnline } from "@/hooks/use-online"
import { helpPlaceOf, NOT_KEPT_ANSWER, splitBold, type HelpPoint, type HelpTopic } from "@/lib/help-answers"
import { isNotKept, subscribeNotKept } from "@/lib/not-kept"
import { hasListCopy } from "@/lib/offline-ready"

/** よくある困りごとの一覧（「困ったとき」を開いた所） */
export function HelpTopicList({ topics, onPick }: { topics: readonly HelpTopic[]; onPick: (id: string) => void }) {
    return (
        <ul>
            {topics.map((topic) => (
                <li key={topic.id} className="border-b border-slate-200">
                    <button type="button" onClick={() => onPick(topic.id)} className="no-3d flex min-h-15 w-full items-center justify-between gap-3 px-4 py-2 text-left text-[17px] font-bold leading-snug active:bg-brand-50">
                        {topic.question}
                        <ChevronRight className="h-5.5 w-5.5 shrink-0 text-slate-600" aria-hidden="true" />
                    </button>
                </li>
            ))}
        </ul>
    )
}

/** 困りごと 1 つの答え。onLeave … 答えの中のリンクで、ほかの画面へ移るとき */
export function HelpAnswer({ topic, onLeave }: { topic: HelpTopic; onLeave: () => void }) {
    const notKept = useSyncExternalStore(subscribeNotKept, isNotKept, () => false)
    const danger = topic.aboutKeeping && notKept
    const { answer, steps, points }: Pick<HelpTopic, "answer" | "steps" | "points"> = danger ? NOT_KEPT_ANSWER : topic
    return (
        <div className="px-4 pb-5 pt-3 text-[17px] leading-relaxed">
            <p className={`text-xl font-bold leading-snug ${danger ? "text-amber-900" : "text-brand-800"}`}>{answer}</p>
            {steps && (
                <ol className="mt-1 divide-y divide-slate-200">
                    {steps.map((step, i) => (
                        <li key={step.text} className="flex gap-3 py-3">
                            <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-600 font-bold text-white">{i + 1}</span>
                            <Point point={step} onLeave={onLeave} />
                        </li>
                    ))}
                </ol>
            )}
            {points && (
                <ul className={`list-disc space-y-2.5 pl-5 marker:text-brand-600 ${steps ? "border-t border-slate-200 pt-3" : "mt-3"}`}>
                    {points.map((point) => (
                        <li key={point.text} className={point.on === "phone" ? "md:hidden" : point.on === "pc" ? "hidden md:list-item" : undefined}>
                            <Point point={point} onLeave={onLeave} />
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

function Point({ point, onLeave }: { point: HelpPoint; onLeave: () => void }) {
    return (
        <div className="min-w-0 flex-1">
            {/* ★太字（ボタンの名前）は、途中で折り返さない */}
            <p>{splitBold(point.text).map((part, i): ReactNode => part.bold ? <strong key={i} className="inline-block">{part.text}</strong> : part.text)}</p>
            {point.caution && <p className="mt-1 font-bold text-amber-900">{point.caution}</p>}
            {point.place && <Place to={point.place} onLeave={onLeave} />}
        </div>
    )
}

/** 「点検票の一覧」「結果出力」へのリンク。★名前だけでは、どの画面か分からない人がいる */
function Place({ to, onLeave }: { to: "list" | "output"; onLeave: () => void }) {
    const place = helpPlaceOf(usePathname(), to)
    const online = useOnline()
    const href = place.kind === "href" ? place.href : null
    /** 圏外でも開ける一覧（端末に写しがある）。★結果出力は、圏外では使えない */
    const [kept, setKept] = useState<string | null>(null)
    const notKept = useSyncExternalStore(subscribeNotKept, isNotKept, () => false)
    useEffect(() => {
        if (online || !href || to !== "list") return
        let gone = false
        void hasListCopy(href).then((has) => { if (!gone && has) setKept(href) })
        return () => { gone = true }
    }, [online, href, to])

    if (place.kind === "here") return <p className="text-base text-slate-700">いま開いている画面です。</p>
    if (!href) return <p className="text-base text-slate-700">ホームの「続きから」（無ければ「すべての報告書」）で、点検を選びます。点検者一覧表がまだのときは、それを入れると出ます。{to === "output" && "点検票を書き終えると、一覧に「結果出力へ」が出ます。"}</p>
    // ★いま書いた分が端末に残っていないときは、離れると消えるので出さない
    if (notKept || (!online && kept !== href)) return null
    return (
        // ★書きかけの確認（src/lib/leave-guard.ts）は、リンクを押したときに出る。ただのボタンにしない
        <Link href={href} onClick={onLeave} className="mt-2 inline-flex min-h-14 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-4 text-base font-bold text-white">
            {to === "list" ? "点検票の一覧を開く" : "結果出力を開く"}
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </Link>
    )
}
