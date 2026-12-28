"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/components/auth-provider"
import { draftServerOf, draftStore } from "@/lib/draft-ports"
import { draftKey } from "@/lib/draft-rules"
import { DraftSaver } from "@/lib/draft-saver"
import { setNotKept, tellingKept } from "@/lib/not-kept"
import { holdForm } from "@/lib/send-drafts"

/** 続けて打っている間に、端末へ残す間隔（1 文字目・押した直後はすぐ残す） */
const KEEP_MS = 300

/**
 * 点検票の保存（この端末 → サーバー）と、控えからの復元。
 * ★保存の順番は src/lib/draft-saver.ts、控えの決まり（名前・いつ消すか）は src/lib/draft-rules.ts
 */
export function useFormDraft<P extends { judgments_defaulted?: boolean }>({
    dbTable,
    itiranId,
    soukatsuId,
    propertyId,
    payload,
    savedPayload,
    savedUpdatedAt,
}: {
    dbTable: string
    itiranId: string
    soukatsuId: string
    propertyId?: string | null
    payload: P
    savedPayload?: unknown
    savedUpdatedAt?: string | null
}) {
    const { ownerId } = useAuth()
    const [kept, setKept] = useState(true)
    useEffect(() => {
        setNotKept(!kept)
        return () => setNotKept(false)
    }, [kept])
    // ★開いたときの利用者・中身で決める（開いている間に別のタブで人が替わっても、混ぜない）
    const [saver] = useState(() => new DraftSaver<P>(
        {
            table: dbTable,
            itiranId,
            soukatsuId,
            propertyId: propertyId ?? null,
            owner: ownerId,
            savedPayload: savedPayload ?? null,
            savedUpdatedAt: savedUpdatedAt ?? null,
        },
        payload,
        tellingKept(draftStore, setKept),
        draftServerOf(dbTable, itiranId, ownerId),
    ))
    // ★開いている間は、まとめて送る所（src/lib/send-drafts.ts）に触らせない
    useEffect(() => holdForm(draftKey(dbTable, itiranId, ownerId)), [dbTable, itiranId, ownerId])
    const keptAt = useRef(0)
    useEffect(() => {
        saver.changed(payload)
        const timer = setTimeout(() => {
            keptAt.current = Date.now()
            void saver.keep(payload)
        }, Math.max(0, keptAt.current + KEEP_MS - Date.now()))
        return () => clearTimeout(timer)
    }, [payload, saver])

    const save = useCallback((options: { byUser: boolean }) => saver.save(payload, options), [payload, saver])
    const findNewer = useCallback(() => saver.findNewer(), [saver])
    /** 「ほかの人が書いた分があります」で、どちらを残すか選んだとき（src/components/newer-save-dialog.tsx） */
    const keepMine = useCallback(() => saver.keepMine(payload), [payload, saver])
    const takeTheirs = useCallback(() => saver.takeTheirs(), [saver])
    const waiting = useCallback(() => saver.waiting, [saver])
    return { save, findNewer, keepMine, takeTheirs, waiting }
}
