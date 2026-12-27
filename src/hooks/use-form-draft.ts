"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/components/auth-provider"
import { DraftSaver, type DraftServer } from "@/lib/draft-saver"
import { deleteDrafts, loadDraftLocal, markDraftClashed, markDraftSynced, saveDraftLocal } from "@/lib/local-draft"
import { setNotKept, tellingKept } from "@/lib/not-kept"
import { sessionOwnerId } from "@/lib/session-owner"
import { supabase } from "@/lib/supabase"

const store = { load: loadDraftLocal, save: saveDraftLocal, markSynced: markDraftSynced, markClashed: markDraftClashed, remove: deleteDrafts }

/** 弱い電波で返事が来ないとき、やめて端末に残したことにする（次に送り直す） */
const WRITE_MS = 30_000
const READ_MS = 15_000
/** 続けて打っている間に、端末へ残す間隔（1 文字目・押した直後はすぐ残す） */
const KEEP_MS = 300

const serverOf = (table: string, itiranId: string, owner: string | null): DraftServer => ({
    online: () => navigator.onLine,
    // ★版（updated_at）が同じときだけ書く。違えば 0 行（決まりは src/lib/draft-saver.ts）
    writeIf: async (row, at) => {
        // ★開いたあとに、別のタブで別の人がログインし直していたら送らない
        const now = sessionOwnerId(document.cookie)
        if (owner && now && now !== owner) return { written: false, error: { message: "invalid session token: signed in as another user" } }
        const form = supabase.from(table)
        const request = at === null
            ? form.upsert(row, { onConflict: "itiran_id", ignoreDuplicates: true })
            : form.update(row).eq("itiran_id", itiranId).eq("updated_at", at)
        const { data, error } = await request.select("updated_at").abortSignal(AbortSignal.timeout(WRITE_MS))
        return { written: (data ?? []).length > 0, error }
    },
    read: async () => {
        const { data, error } = await supabase.from(table).select("payload, updated_at").eq("itiran_id", itiranId)
            .abortSignal(AbortSignal.timeout(READ_MS)).maybeSingle()
        const row = data as { payload: unknown; updated_at: string } | null
        return { saved: row && { payload: row.payload, updatedAt: row.updated_at }, error }
    },
})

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
        tellingKept(store, setKept),
        serverOf(dbTable, itiranId, ownerId),
    ))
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
