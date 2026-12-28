"use client"

import { useEffect, useSyncExternalStore } from "react"
import { CheckCircle2, Loader2, WifiOff } from "lucide-react"
import type { EquipmentProgress } from "@/lib/inspection-progress"
import { getReadiness, noReadiness, onReadinessChanged, prepareForms, readinessOf, readyLine, type Readiness } from "@/lib/offline-ready"

/** 一覧を開いたら、点検票を端末に入れ始める。★まだ書いていない・確かめていないものから（先に開くので） */
export function useOfflineReady(steps: readonly EquipmentProgress[]): Readiness {
    useEffect(() => {
        const later = (s: EquipmentProgress) => Number(s.ready && !s.defaulted && !s.unconfirmed)
        prepareForms([...steps].sort((a, b) => later(a) - later(b)).map((s) => ({ path: s.href, version: s.version })))
    }, [steps])
    const now = useSyncExternalStore(onReadinessChanged, getReadiness, noReadiness)
    return readinessOf(now, steps.map((s) => s.href))
}

const onLineChanged = (listener: () => void) => {
    window.addEventListener("online", listener)
    window.addEventListener("offline", listener)
    return () => {
        window.removeEventListener("online", listener)
        window.removeEventListener("offline", listener)
    }
}

const TONE = { ready: "text-emerald-800", busy: "text-slate-600", notice: "text-amber-900" }
/** 降りる前に気づいてほしいものだけ、地の色を付ける */
const GROUND = { ready: "", busy: "", notice: "rounded-lg bg-amber-100" }

/** 圏外でも点検票が開けるかの 1 行（文の決まりは src/lib/offline-ready.ts） */
export default function OfflineReadyLine({ readiness, className = "" }: { readiness: Readiness; className?: string }) {
    const online = useSyncExternalStore(onLineChanged, () => navigator.onLine, () => true)
    const line = readyLine(readiness, online)
    const Icon = line?.tone === "ready" ? CheckCircle2 : line?.tone === "busy" ? Loader2 : WifiOff
    // ★あとから出る・替わるので、高さを 2 行ぶん先に取っておく（下の点検票が動いて、押し間違えないように）
    return (
        <p role="status" className={`flex min-h-12 items-center justify-center gap-2 px-1.5 text-[15px] font-medium leading-snug ${line ? GROUND[line.tone] : ""} ${className}`}>
            {line && (
                <>
                    <Icon className={`h-5 w-5 shrink-0 ${TONE[line.tone]} ${line.tone === "busy" ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
                    <span className={TONE[line.tone]}>
                        <span className="inline-block">{line.text}</span>
                        {line.more && <span className="inline-block">{line.more}</span>}
                    </span>
                </>
            )}
        </p>
    )
}
