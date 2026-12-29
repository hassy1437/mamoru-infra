"use client"

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"
import { toast } from "sonner"
import { useAuth } from "@/components/auth-provider"
import { NOT_REACHED, SENT_LATER, SENT_TOAST } from "@/lib/draft-messages"
import { draftServerOf, draftStore } from "@/lib/draft-ports"
import { friendlyError } from "@/lib/error-messages"
import { listDrafts, THIS_TAB } from "@/lib/local-draft"
import { lastSentAt, onSendingChanged, sendDrafts, sendingNow, type SendReason, type Sending } from "@/lib/send-drafts"
import { sessionOwnerId } from "@/lib/session-owner"

const ports = { list: listDrafts, store: draftStore, serverOf: draftServerOf, tab: THIS_TAB, signedIn: () => sessionOwnerId(document.cookie) }

/** まだ送れていない点検票をまとめて送り、送れたら知らせる（押したときは、送れなかったわけも）。@returns 少し待って、もう一度送るか */
export function useSendDrafts(): (reason: SendReason) => Promise<boolean> {
    const { ownerId } = useAuth()
    return useCallback(async (reason) => {
        if (!ownerId || (reason !== "asked" && !navigator.onLine)) return false
        const { sent, cut, refused, later } = await sendDrafts(ports, ownerId, reason)
        if (sent > 0) toast.success(SENT_LATER, { id: SENT_TOAST })
        if (reason === "asked" && refused) toast.error(friendlyError(refused.message))
        else if (reason === "asked" && cut) toast.error(NOT_REACHED)
        return later
    }, [ownerId])
}

const NOT_SENDING = (): Sending => "no"
export const useSending = (): Sending => useSyncExternalStore(onSendingChanged, sendingNow, NOT_SENDING)

/** 画面を開くほんの少し前に送り終えると、画面の中身はまだ送る前のもの */
const JUST_BEFORE_MS = 10_000

/** まとめて送り終えるたびに呼ぶ（画面を開く直前に送り終えていたときも）。★サーバーの中身を出している画面で、読み直すため */
export function useAfterSending(work: () => void): void {
    const latest = useRef(work)
    useEffect(() => { latest.current = work })
    useEffect(() => {
        let seen = performance.now() - JUST_BEFORE_MS
        const look = () => {
            if (sendingNow() !== "no" || lastSentAt() <= seen) return
            seen = lastSentAt()
            latest.current()
        }
        look()
        return onSendingChanged(look)
    }, [])
}
