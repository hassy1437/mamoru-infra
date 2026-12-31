"use client"

import { CircleHelp } from "lucide-react"
import { askHelp } from "@/lib/help-open"

/** 「困ったとき」のボタン。★上の帯と圏外の帯で、同じ所に出る（圏外の帯は、上の帯に重なって出る） */
export default function HelpButton({ offline = false }: { offline?: boolean }) {
    return (
        // ★反応する範囲は、帯の高さいっぱい（48px）。枠はその中に描く
        <button type="button" onClick={askHelp} className="-mr-2 flex h-12 shrink-0 items-center px-2">
            <span className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[15px] font-bold ${offline ? "border-amber-950 bg-amber-50" : "border-white/70"}`}>
                <CircleHelp className={`h-4.5 w-4.5 ${offline ? "max-[359px]:hidden" : ""}`} aria-hidden="true" />
                困ったとき
            </span>
        </button>
    )
}
