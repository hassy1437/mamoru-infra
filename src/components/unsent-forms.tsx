import Link from "next/link"
import { ArrowRight, CheckCircle2, Loader2, Send, Smartphone } from "lucide-react"
import type { UnsentForm } from "@/lib/form-status"
import { buildItiranInputHref, getItiranInputPageTitle } from "@/lib/itiran-input-flow"

/** この点検の点検票のうち、端末に書いてあって、まだサーバーに送れていないもの（一覧に出す・2026-12-26） */
export default function UnsentForms({ forms, sending, told, soukatsuId, itiranId }: {
    forms: readonly UnsentForm[]
    /** いま送っているところ */
    sending: boolean
    /** 送ることを、すぐ上（SendWaiting）で言っている */
    told: boolean
    soukatsuId: string
    itiranId: string
}) {
    if (forms.length === 0) return null
    const waits = forms.some((f) => f.how === "wait")
    return (
        <section aria-label="まだ送れていない点検票" className="mx-auto mb-6 max-w-[210mm] rounded-xl border border-amber-500 bg-amber-50 p-4 text-amber-950">
            <h2 className="flex items-start gap-2 text-[17px] font-bold leading-snug">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                {/* ★「あ／ります」のように、言葉の途中で折り返さない（幅 320） */}
                <span>まだ送れていない<span className="inline-block">点検票があります</span></span>
            </h2>
            <p className="mt-1 text-base">
                書いたものは、この端末に残っています。
                {waits && !told && (sending
                    ? <span className="inline-block">いま、送っています…</span>
                    : <><span className="inline-block">電波の届く所で、</span><span className="inline-block">このアプリを開くと</span><span className="inline-block">送ります。</span></>)}
            </p>
            <ul className="mt-3 space-y-2">
                {forms.map(({ id, how }) => (
                    <li key={id}>
                        <Link
                            href={buildItiranInputHref(id, soukatsuId, itiranId)}
                            className="flex min-h-14 items-center justify-between gap-2 rounded-lg border border-amber-500 bg-white px-3 py-2 text-base font-semibold"
                        >
                            <span>
                                {getItiranInputPageTitle(id).replace(/（別記様式.*）$/, "")}
                                {how === "choose" && <span className="block font-medium">ほかの人も書いたので、<span className="inline-block">止めています。</span><span className="inline-block">開いて、残すほうを<span className="inline-block">選んでください。</span></span></span>}
                                {how === "out" && <span className="block font-medium">この点検から外した設備です。<span className="inline-block">報告書には入りません。</span></span>}
                                {how === "open" && <span className="block font-medium">電波の届く所で開くと送ります。</span>}
                            </span>
                            <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    )
}

/** 点検票を書き終えて、送るのを待つだけのときの、大きいボタンの代わり。★圏外では押すものを出さない（押しても何も起きない） */
export function SendWaiting({ count, online, sending, onSend }: { count: number; online: boolean; sending: boolean; onSend: () => void }) {
    if (!online && !sending) {
        return (
            <div className="flex items-start gap-3 rounded-xl border-2 border-brand-600 bg-brand-50 p-4 text-brand-900">
                <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0" aria-hidden="true" />
                <p className="min-w-0 text-base">
                    <span className="block text-lg font-bold">点検票は、ぜんぶ書けました</span>
                    <span className="inline-block">電波の届く所で、</span><span className="inline-block">このアプリを開いてください。</span><span className="inline-block">自動で送ります。</span>
                </p>
            </div>
        )
    }
    return (
        <button
            type="button"
            onClick={onSend}
            disabled={sending}
            aria-busy={sending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cta-600 px-6 py-4 text-base font-bold text-white shadow-sm transition-colors enabled:hover:bg-cta-700"
        >
            {sending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}
            {sending ? "送っています…" : `まだ送れていない ${count} 枚を送る`}
        </button>
    )
}
