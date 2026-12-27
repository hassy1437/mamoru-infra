import { sameJson } from "@/lib/draft-rules"
import type { DraftStore } from "@/lib/draft-saver"

/**
 * いま開いている点検票に、この端末に残せなかった分があるか。
 * ★圏外の帯（src/components/offline-indicator.tsx）が、残せていないのに「この端末に残ります」と言わないように
 */
let notKept = false
const listeners = new Set<() => void>()

export const isNotKept = (): boolean => notKept

export function setNotKept(value: boolean): void {
    if (notKept === value) return
    notKept = value
    listeners.forEach((listener) => listener())
}

export function subscribeNotKept(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

/** 端末に残す所に、残せたかどうかを伝える役を足す。tell … いま画面にある分が、この端末かサーバーに残っているか */
export function tellingKept(store: DraftStore, tell: (kept: boolean) => void): DraftStore {
    /** いちばん新しい、残そうとした中身 */
    let latest: unknown = null
    return {
        ...store,
        save: async (key, body, owner, base, synced = false) => {
            // ★synced は、サーバーにある「ほかの人の分」。書けなければ、画面は自分の分のまま（前の答えを変えない）
            if (!synced) latest = body.payload
            try {
                const kept = await store.save(key, body, owner, base, synced)
                if (synced) latest = null
                tell(kept || synced)
                return kept
            } catch (error) {
                if (!synced) tell(false)
                throw error
            }
        },
        // サーバーに入ったとき。★送っている間に書き足した分は、まだ入っていない
        markSynced: (key, body, updatedAt) => {
            if (latest === null || sameJson(latest, body.payload)) tell(true)
            return store.markSynced(key, body, updatedAt)
        },
    }
}
