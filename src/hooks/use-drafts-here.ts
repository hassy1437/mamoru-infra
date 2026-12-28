"use client"

import { useEffect, useState } from "react"
import { useAuth } from "@/components/auth-provider"
import { reconcileDrafts } from "@/lib/device-copies"
import type { StoredDraft } from "@/lib/draft-rules"
import { onFormsChanged } from "@/lib/last-saved"
import { listDrafts } from "@/lib/local-draft"
import { sendingNow } from "@/lib/send-drafts"
import { createClient } from "@/lib/supabase/client"

/**
 * この端末にある点検票の控えを見る（画面を開いたときと、保存が終わるたび）。点検票の一覧と結果出力で使う
 * @param read 控えから、画面に出すものを作る（★useCallback で渡す。変わると見直す）
 * @param unsent まだ送れていないものがあるか（★いつも同じ関数を渡す）
 */
export function useDraftsHere<T>(read: (drafts: readonly StoredDraft[]) => T, unsent: (found: T) => boolean, nothing: T): T {
    const { ownerId } = useAuth()
    const [found, setFound] = useState(nothing)

    useEffect(() => {
        let left = false
        let looked = false
        const look = async () => {
            // ★まとめて送っている間は動かさない（1 枚送れるたびに行がずれて、押し間違える）。終わると、もう一度ここに来る
            if (looked && sendingNow() !== "no") return null
            looked = true
            const now = read(await listDrafts().catch(() => []))
            if (!left) setFound(now)
            return now
        }
        const stop = onFormsChanged(look)
        void look().then(async (now) => {
            // ★サーバーには届いていて、返事だけ来なかったものを「まだ送れていません」と出し続けない
            if (left || !navigator.onLine || now === null || !unsent(now)) return
            await reconcileDrafts(createClient(), ownerId).catch(() => {})
            await look()
        })
        return () => { left = true; stop() }
    }, [ownerId, read, unsent])

    return found
}
