import type { DraftServer, DraftStore } from "@/lib/draft-saver"
import { deleteDrafts, loadDraftLocal, markDraftClashed, markDraftSynced, saveDraftLocal } from "@/lib/local-draft"
import { sessionOwnerId } from "@/lib/session-owner"
import { supabase } from "@/lib/supabase"

/** 点検票の保存で使う、本物の端末とサーバー（決まりは src/lib/draft-saver.ts）。開いている点検票と、まとめて送る所で同じものを使う */
export const draftStore: DraftStore = { load: loadDraftLocal, save: saveDraftLocal, markSynced: markDraftSynced, markClashed: markDraftClashed, remove: deleteDrafts }

/** 弱い電波で返事が来ないとき、やめて端末に残したことにする（次に送り直す） */
const WRITE_MS = 30_000
const READ_MS = 15_000

export const draftServerOf = (table: string, itiranId: string, owner: string | null): DraftServer => ({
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
