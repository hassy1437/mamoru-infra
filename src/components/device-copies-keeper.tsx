"use client"

import { useEffect } from "react"
import { useAuth } from "@/components/auth-provider"
import { reconcileDrafts, sweepDrafts } from "@/lib/device-copies"
import { hasSessionCookie } from "@/lib/end-session"
import { stopPreparing } from "@/lib/offline-ready"
import { createClient } from "@/lib/supabase/client"

/** サーバーと比べるのは、タブを開いてから 1 回だけ（画面を移るたびに通信しない） */
const COMPARED_KEY = "mamoru-drafts-compared"
/** 開いた直後の表示や、控えから戻す動きの邪魔をしない */
const COMPARE_DELAY_MS = 3000

/** この端末に残した写しと控えの片付け（決まりは src/lib/draft-rules.ts） */
export function DeviceCopiesKeeper() {
    const { ownerId } = useAuth()

    useEffect(() => {
        // ★端末の保存先を使えないときは、控えも無い
        const sweep = () => { if (document.visibilityState === "visible") sweepDrafts(ownerId).catch(() => {}) }
        sweep()
        // ほかのアプリから戻ったときも（スマホでは、開いたまま何日も使うことがある）
        document.addEventListener("visibilitychange", sweep)
        return () => document.removeEventListener("visibilitychange", sweep)
    }, [ownerId])

    useEffect(() => {
        if (!ownerId) return
        const timer = setTimeout(() => {
            if (!navigator.onLine) return
            const mark = `${COMPARED_KEY}:${ownerId}`
            try {
                if (sessionStorage.getItem(mark)) return
                sessionStorage.setItem(mark, "1")
            } catch {
                return
            }
            reconcileDrafts(createClient(), ownerId).catch(() => {})
        }, COMPARE_DELAY_MS)
        return () => clearTimeout(timer)
    }, [ownerId])

    // 利用者が替わったら、前の人の点検票を端末に入れるのをやめる
    useEffect(() => (ownerId ? stopPreparing : undefined), [ownerId])

    // ★ログアウトしたあとの「戻る」で、ブラウザが覚えていた前の画面をそのまま出すことがある。ログインの印が無ければ開き直す
    useEffect(() => {
        if (!ownerId) return
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted && !hasSessionCookie()) window.location.reload()
        }
        window.addEventListener("pageshow", onPageShow)
        return () => window.removeEventListener("pageshow", onPageShow)
    }, [ownerId])

    return null
}
