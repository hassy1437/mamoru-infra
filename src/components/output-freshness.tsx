"use client"

import Link from "next/link"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { ArrowRight, Loader2, RotateCw } from "lucide-react"
import { useAuth } from "@/components/auth-provider"
import { useDraftsHere } from "@/hooks/use-drafts-here"
import { useScreenRefresh } from "@/hooks/use-screen-refresh"
import { useSending } from "@/hooks/use-send-drafts"
import type { BekkiSavedAt } from "@/lib/bekki-payloads"
import type { StoredDraft } from "@/lib/draft-rules"
import { leftOnDevice, notShownYet } from "@/lib/form-status"
import { allLastSaved, onFormsChanged } from "@/lib/last-saved"
import { isSending } from "@/lib/send-lane"

/** これより長くかかるときは、わけを添える */
const REFRESH_WAIT_MS = 15_000

type OnDevice = ReturnType<typeof leftOnDevice>
const NONE: OnDevice = { waiting: 0, sending: false }
const anyLeft = (left: OnDevice) => left.waiting > 0

const ACTION = "mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-lg bg-white px-4 text-lg font-bold text-brand-800"

/**
 * 結果出力の中身より新しい点検票があるとき、画面を新しくする（2026-12-28）。
 * ★PDF と納品は、この画面を開いたときの中身で作る。書いてすぐここへ来ると、保存より先に画面ができて、最後に書いた分が PDF に入らなかった。
 *   開いたあとに、圏外で書いた点検票が送れたときも同じ
 * ★中身が古い・足りない間（送っている・まだ送れていない・読み直している・読めなかった）は、確定・PDF・納品のボタンを受け付けない。
 *   前の中身で納品してしまう（納品は取り消せない）。リンクは押せる。開いている窓の中も止めない（閉じられなくなる）
 * ★何か押したあとは、勝手に読み直さない（読み直しに失敗すると画面ごと開き直し、確定・納品ができたのか分からなくなる）。ボタンで読み直してもらう
 */
export default function OutputFreshness({ itiranId, savedAt, unread, list }: {
    itiranId: string
    /** この画面が読んだ、点検票の保存の時刻 */
    savedAt: BekkiSavedAt
    /** 保存してあるか分からない（読み込みに失敗した）点検票がある */
    unread: boolean
    /** 点検票の一覧 */
    list: string
}) {
    const { ownerId } = useAuth()
    const batch = useSending()
    const behind = useSyncExternalStore(onFormsChanged, () => notShownYet(allLastSaved(), ownerId, itiranId, savedAt), () => 0)
    const read = useCallback((drafts: readonly StoredDraft[]) => leftOnDevice(drafts, ownerId, itiranId, savedAt, isSending), [ownerId, itiranId, savedAt])
    const left = useDraftsHere(read, anyLeft, NONE)
    const { refreshing, refresh, refreshUnlessLeaving } = useScreenRefresh()

    const [pressed, setPressed] = useState(false)
    // ★時間がかかっても、途中でボタンを押せるようにしない。読み直しは裏で続いていて、失敗すると画面ごと開き直す（納品の途中で画面が替わる）
    const [slow, setSlow] = useState(false)
    useEffect(() => {
        if (!refreshing) return
        const timer = setTimeout(() => setSlow(true), REFRESH_WAIT_MS)
        return () => {
            clearTimeout(timer)
            setSlow(false)
        }
    }, [refreshing])
    const sending = batch === "shown" || left.sending
    // ★静かに送り直している間も消さない（弱い電波で、出たり消えたりする）
    const stale = behind > 0
    const holds = sending || refreshing || left.waiting > 0 || unread || stale
    const panel = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            const button = event.target instanceof Element ? event.target.closest("button, input, label") : null
            // ★この画面の中のボタンだけ（上のメニュー・ログアウト・チャットは止めない）
            if (!button || panel.current?.contains(button) || !panel.current?.parentElement?.contains(button)) return
            if (!holds) return setPressed(true)
            if (button.closest('[role="dialog"]')) return
            event.preventDefault()
            event.stopPropagation()
        }
        document.addEventListener("click", onClick, true)
        return () => document.removeEventListener("click", onClick, true)
    }, [holds])

    // ★チャットの丸いボタンが、知らせのボタンの角に重なるので、出ている間だけ隠す（app/layout.tsx の CSS）
    useEffect(() => {
        if (!holds) return
        document.body.classList.add("save-notice-open")
        return () => document.body.classList.remove("save-notice-open")
    }, [holds])

    // ★同じ保存のために、2 度は読み直さない（読み直しても古いままなら、ボタンにする）。まとめて送っている間は待つ（1 枚ごとに読み直さない）
    const tried = useRef(0)
    useLayoutEffect(() => {
        if (batch !== "no" || !behind || pressed || tried.current === behind) return
        tried.current = behind
        refreshUnlessLeaving()
    }, [batch, behind, pressed, refreshUnlessLeaving])

    const again = <button type="button" onClick={refresh} className={ACTION}><RotateCw className="h-5 w-5" aria-hidden="true" />画面を新しくする</button>
    let shown: ReactNode = null
    if (sending) shown = <Busy>まだ送れていなかった点検票を<span className="inline-block">送っています…</span></Busy>
    else if (refreshing) shown = <Busy>画面を新しくしています…{slow && <span className="block font-normal">電波が弱いと、時間がかかります。</span>}</Busy>
    else if (left.waiting > 0) shown = (
        <>
            <p className="text-base font-bold">まだ送れていない点検票が{" "}<span className="inline-block">{left.waiting} 枚あります。</span></p>
            <p className="mt-1 text-base">確定・PDF・納品は、<span className="inline-block">送れてからできます。</span></p>
            <Link href={list} className={ACTION}>点検票の一覧へ<ArrowRight className="h-5 w-5" aria-hidden="true" /></Link>
        </>
    )
    else if (unread) shown = (
        <>
            <p className="text-base font-bold">読み込めなかった点検票があります。</p>
            <p className="mt-1 text-base">確定・PDF・納品は、<span className="inline-block">読み込めてからできます。</span></p>
            {again}
        </>
    )
    else if (stale) shown = <><p className="text-base font-bold">点検票を送りました。<span className="inline-block">この画面は、送る前のものです。</span></p>{again}</>

    // ★下に重ねて出す（あとから出るので、流れの中に置くと、押そうとしたボタンがずれる）
    return (
        <div ref={panel} role="status" className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-40 mx-auto max-w-md">
            {shown && <div className="pointer-events-auto rounded-2xl bg-brand-800 p-4 text-white shadow-xl">{shown}</div>}
        </div>
    )
}

function Busy({ children }: { children: ReactNode }) {
    return (
        <p className="flex items-center gap-3 text-base font-bold">
            <Loader2 className="h-6 w-6 shrink-0 animate-spin" aria-hidden="true" />
            <span>{children}</span>
        </p>
    )
}
