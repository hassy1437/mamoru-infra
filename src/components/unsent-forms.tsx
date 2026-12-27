import Link from "next/link"
import { ArrowRight, Smartphone } from "lucide-react"
import { buildItiranInputHref, getItiranInputPageTitle, type ItiranInputStepId } from "@/lib/itiran-input-flow"

/** この点検の点検票のうち、端末に書いてあって、まだサーバーに送れていないもの（一覧に出す・2026-12-26） */
export default function UnsentForms({ forms, clashed, soukatsuId, itiranId }: {
    forms: readonly ItiranInputStepId[]
    /** そのうち、ほかの人の分とぶつかって止まっているもの（★電波のせいではないので、言葉を分ける） */
    clashed: ReadonlySet<ItiranInputStepId>
    soukatsuId: string
    itiranId: string
}) {
    if (forms.length === 0) return null
    return (
        <section aria-label="まだ送れていない点検票" className="mx-auto mb-6 max-w-[210mm] rounded-xl border border-amber-500 bg-amber-50 p-4 text-amber-950">
            <h2 className="flex items-start gap-2 text-[17px] font-bold leading-snug">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                {/* ★「あ／ります」のように、言葉の途中で折り返さない（幅 320） */}
                <span>まだ送れていない<span className="inline-block">点検票があります</span></span>
            </h2>
            <p className="mt-1 text-base">書いたものは、この端末に残っています。{forms.some((id) => !clashed.has(id)) && <span className="inline-block">電波の届く所で開くと送ります。</span>}</p>
            <ul className="mt-3 space-y-2">
                {forms.map((id) => (
                    <li key={id}>
                        <Link
                            href={buildItiranInputHref(id, soukatsuId, itiranId)}
                            className="flex min-h-14 items-center justify-between gap-2 rounded-lg border border-amber-500 bg-white px-3 py-2 text-base font-semibold"
                        >
                            <span>
                                {getItiranInputPageTitle(id).replace(/（別記様式.*）$/, "")}
                                {clashed.has(id) && <span className="block font-medium">ほかの人も書いたので、<span className="inline-block">止めています。</span><span className="inline-block">開いて、残すほうを<span className="inline-block">選んでください。</span></span></span>}
                            </span>
                            <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    )
}
