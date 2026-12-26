"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowRight, Smartphone } from "lucide-react"
import { useAuth } from "@/components/auth-provider"
import { myUnsentForms } from "@/lib/device-copies"
import { buildItiranInputHref, getItiranInputPageTitle, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import { createClient } from "@/lib/supabase/client"

/**
 * この点検の点検票のうち、端末に書いてあって、まだサーバーに送れていないもの（一覧に出す・2026-12-26）。
 * ★一覧の「未入力」はサーバーの中身で決まる。圏外で書いて戻ると「未入力」のままで、消えたのかと思う
 */
export default function UnsentForms({ soukatsuId, itiranId }: { soukatsuId: string; itiranId: string }) {
    const { ownerId } = useAuth()
    const [forms, setForms] = useState<ItiranInputStepId[]>([])

    useEffect(() => {
        let cancelled = false
        myUnsentForms(createClient(), ownerId, itiranId).then((ids) => { if (!cancelled) setForms(ids) }, () => {})
        return () => { cancelled = true }
    }, [ownerId, itiranId])

    if (forms.length === 0) return null
    return (
        <section aria-label="まだ送っていない点検票" className="mx-auto mb-6 max-w-[210mm] rounded-xl border border-amber-500 bg-amber-50 p-4 text-amber-950">
            <h2 className="flex items-start gap-2 text-[17px] font-bold leading-snug">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                まだ送っていない点検票があります
            </h2>
            <p className="mt-1 text-base">書いたものは、この端末に残っています。<span className="inline-block">電波の届く所で開くと送ります。</span></p>
            <ul className="mt-3 space-y-2">
                {forms.map((id) => (
                    <li key={id}>
                        <Link
                            href={buildItiranInputHref(id, soukatsuId, itiranId)}
                            className="flex min-h-14 items-center justify-between gap-2 rounded-lg border border-amber-500 bg-white px-3 py-2 text-base font-semibold"
                        >
                            {getItiranInputPageTitle(id).replace(/（別記様式.*）$/, "")}
                            <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    )
}
