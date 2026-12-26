"use client"

import { useCallback, useEffect, useState } from "react"
import { useAuth } from "@/components/auth-provider"
import { DraftSaver } from "@/lib/draft-saver"
import { deleteDrafts, loadDraftLocal, markDraftSynced, saveDraftLocal } from "@/lib/local-draft"
import { supabase } from "@/lib/supabase"

const store = { load: loadDraftLocal, save: saveDraftLocal, markSynced: markDraftSynced, remove: deleteDrafts }

const serverOf = (table: string, itiranId: string) => ({
    online: () => navigator.onLine,
    savedAt: async () => {
        const { data, error } = await supabase.from(table).select("updated_at").eq("itiran_id", itiranId).maybeSingle()
        return error ? null : { updatedAt: (data?.updated_at as string | undefined) ?? null }
    },
    upsert: async (row: object) => {
        const { error } = await supabase.from(table).upsert(row, { onConflict: "itiran_id" })
        return { error }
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
        store,
        serverOf(dbTable, itiranId),
    ))
    useEffect(() => { saver.changed(payload) }, [payload, saver])

    const save = useCallback((options: { byUser: boolean }) => saver.save(payload, options), [payload, saver])
    const findNewer = useCallback(() => saver.findNewer(), [saver])
    return { save, findNewer }
}
