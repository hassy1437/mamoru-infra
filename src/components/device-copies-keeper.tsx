"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useAuth } from "@/components/auth-provider"
import { useSendDrafts } from "@/hooks/use-send-drafts"
import { reconcileDrafts, sweepDrafts } from "@/lib/device-copies"
import { hasSessionCookie } from "@/lib/end-session"
import { stopPreparing } from "@/lib/offline-ready"
import { keepResending } from "@/lib/resend"
import { STILL_WRITING_MS, type SendReason } from "@/lib/send-drafts"
import { createClient } from "@/lib/supabase/client"

/** サーバーと比べるのは、タブを開いてから 1 回だけ（画面を移るたびに通信しない） */
const COMPARED_KEY = "mamoru-drafts-compared"
/** 開いた直後の表示や、控えから戻す動きの邪魔をしない */
const COMPARE_DELAY_MS = 3000
/** 点検票の一覧と結果出力。★サーバーの中身を出す画面なので、着いたらすぐ送る */
const SHOWS_FORMS = /^\/inspection\/[^/]+\/itiran\/[^/]+(\/output)?$/

/** この端末に残した写しと控えの片付け（決まりは src/lib/draft-rules.ts）と、まだ送れていない点検票を送るきっかけ（送り方は src/lib/send-drafts.ts） */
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

    // ★どの画面を開いていても送る（最後の点検票だけ電波が戻ると、一覧を通らずに結果出力へ進む）
    const send = useSendDrafts()
    useEffect(() => {
        let left = false
        let next: ReturnType<typeof setTimeout>
        const run = async (reason: SendReason) => {
            clearTimeout(next)
            const later = await send(reason)
            clearTimeout(next)
            // 書いている途中かもしれないと飛ばしたものは、少し待って、もう一度
            if (later && !left) next = setTimeout(run, STILL_WRITING_MS, "soon")
        }
        next = setTimeout(run, COMPARE_DELAY_MS, "arrived")
        const stop = keepResending({ waiting: () => true, resend: (_quiet, back) => run(back ? "arrived" : "waiting") })
        return () => { left = true; clearTimeout(next); stop() }
    }, [send])
    const pathname = usePathname()
    useEffect(() => { if (SHOWS_FORMS.test(pathname)) void send("arrived") }, [pathname, send])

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
