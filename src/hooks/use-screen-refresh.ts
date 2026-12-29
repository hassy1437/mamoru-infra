"use client"

import { useCallback, useEffect, useRef, useTransition } from "react"
import { useRouter } from "next/navigation"
import { linkLeavesPage } from "@/lib/leave-guard"

/** 押したリンクや「戻る」が、読み直しの終わるのを待つ長さ。ふだんの読み直しは 1 秒ほどで終わり、そのまま移る */
const LEAVE_WAIT_MS = 1500
/**
 * iPhone（WebKit）では、画面ごと移り始めると読み直しが切れ、Next が元の画面を開き直して、押したほうが消える。少しあとに、もう一度移る。
 * ★ほかでは 1 度だけ。読み直しは切れず、2 度移ると、その分待たされて、「戻る」も 2 回要る
 */
const LEAVE_AGAIN_MS = 500
const cutsOnLeave = () => navigator.vendor.startsWith("Apple")
/** リンクや「戻る」を押してから、自動では読み直さない長さ */
const LEAVING_MS = 10_000

/** このクリックで移る先（移らないクリックなら null） */
function leavingTo(event: MouseEvent): string | null {
    const link = event.target instanceof Element ? event.target.closest("a") : null
    if (!link) return null
    const { href, target } = link
    return linkLeavesPage(event, { href, target, download: link.hasAttribute("download") }, window.location.href) ? href : null
}

/**
 * サーバーの中身を読み直す（2026-12-28）。
 * ★読み直しが終わるまで、Next はリンクと「戻る」も待たせる（電波が弱いと、押しても何十秒も画面が変わらない）。
 *   少し待っても移らなければ、画面ごと移る
 */
export function useScreenRefresh() {
    const router = useRouter()
    const [refreshing, start] = useTransition()
    const refresh = useCallback(() => start(() => router.refresh()), [router])

    // ★移り始めたあとに読み直すと、移るのがその分だけ遅れる
    const leftAt = useRef(-Infinity)
    useEffect(() => {
        const leaves = () => { leftAt.current = performance.now() }
        const onClick = (event: MouseEvent) => { if (leavingTo(event)) leaves() }
        document.addEventListener("click", onClick, true)
        window.addEventListener("popstate", leaves)
        return () => {
            document.removeEventListener("click", onClick, true)
            window.removeEventListener("popstate", leaves)
        }
    }, [])
    /** 自動で読み直すとき */
    const refreshUnlessLeaving = useCallback(() => { if (performance.now() - leftAt.current > LEAVING_MS) refresh() }, [refresh])

    useEffect(() => {
        if (!refreshing) return
        let timer: ReturnType<typeof setTimeout>
        const stay = () => clearTimeout(timer)
        const leave = (go: () => void) => {
            stay()
            timer = setTimeout(() => {
                go()
                if (cutsOnLeave()) timer = setTimeout(go, LEAVE_AGAIN_MS)
            }, LEAVE_WAIT_MS)
        }
        const onClick = (event: MouseEvent) => { const href = leavingTo(event); if (href) leave(() => window.location.assign(href)) }
        // ★「戻る」では、アドレスだけ先に変わっている
        const onBack = () => leave(() => window.location.reload())
        document.addEventListener("click", onClick, true)
        window.addEventListener("popstate", onBack)
        // ★移ったあとは止める。「戻る」でこの画面がそのまま戻ると、残りの時計が動いて、また移ってしまう
        window.addEventListener("pagehide", stay)
        return () => {
            stay()
            document.removeEventListener("click", onClick, true)
            window.removeEventListener("popstate", onBack)
            window.removeEventListener("pagehide", stay)
        }
    }, [refreshing])

    return { refreshing, refresh, refreshUnlessLeaving }
}
