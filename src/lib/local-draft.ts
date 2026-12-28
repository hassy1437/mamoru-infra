// IndexedDB wrapper for offline draft storage and photo storage
// ★控えの決まり（名前・いつ消すか）は src/lib/draft-rules.ts
import { canReplaceDraft, clashedRecord, syncedRecord, type DraftBase, type DraftRecord, type StoredDraft } from "@/lib/draft-rules"

const DB_NAME = "mamoru-infra"
const DB_VERSION = 1
const DRAFT_STORE = "drafts"
const PHOTO_STORE = "photos"

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
            const db = req.result
            if (!db.objectStoreNames.contains(DRAFT_STORE)) {
                db.createObjectStore(DRAFT_STORE)
            }
            if (!db.objectStoreNames.contains(PHOTO_STORE)) {
                db.createObjectStore(PHOTO_STORE, { keyPath: "id" })
            }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
    })
}

// --- Draft storage ---

/** 1 つの入れ物を 1 回の取引で触る。work が返した値を、取引が終わってから返す */
async function inStore<T>(store: string, mode: IDBTransactionMode, work: (os: IDBObjectStore, done: (value: T) => void) => void): Promise<T | undefined> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        let value: T | undefined
        const tx = db.transaction(store, mode)
        work(tx.objectStore(store), (v) => { value = v })
        tx.oncomplete = () => resolve(value)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
    })
}

/** このタブの名前（読み込み直すと変わる） */
export const THIS_TAB = Math.random().toString(36).slice(2)

/**
 * 控えを残す（まだサーバーに送れていないものとして。synced … サーバーにある中身をそのまま残す）。
 * @returns 残したか。上書きしてはいけない控えがあれば false（決まりは canReplaceDraft）
 */
export async function saveDraftLocal(key: string, payload: unknown, owner: string | null, base: DraftBase, synced = false): Promise<boolean> {
    const now = new Date().toISOString()
    const record: DraftRecord = { payload, savedAt: now, base, tab: THIS_TAB, ...(owner ? { owner } : {}), ...(synced ? { syncedAt: now } : {}) }
    return (await inStore<boolean>(DRAFT_STORE, "readwrite", (os, done) => {
        const req = os.get(key)
        req.onsuccess = () => {
            if (!canReplaceDraft(req.result as DraftRecord | undefined, base, THIS_TAB)) return
            os.put(record, key)
            done(true)
        }
    })) ?? false
}

export async function loadDraftLocal(key: string): Promise<DraftRecord | null> {
    return (await inStore<DraftRecord | null>(DRAFT_STORE, "readonly", (os, done) => {
        const req = os.get(key)
        req.onsuccess = () => done((req.result as DraftRecord | undefined) ?? null)
    })) ?? null
}

/** サーバーに updatedAt の版で入った中身と同じなら「保存済み」の印を付ける。★比べると書くを 1 回の取引で行う（決まりは syncedRecord） */
export async function markDraftSynced(key: string, payload: unknown, updatedAt: string): Promise<boolean> {
    return (await inStore<boolean>(DRAFT_STORE, "readwrite", (os, done) => {
        const req = os.get(key)
        req.onsuccess = () => {
            const next = syncedRecord(req.result as DraftRecord | undefined, payload, updatedAt, new Date().toISOString())
            if (!next) return
            os.put(next, key)
            done(true)
        }
    })) ?? false
}

/** ほかの人の保存とぶつかった印を付ける（決まりは clashedRecord） */
export async function markDraftClashed(key: string): Promise<void> {
    await inStore(DRAFT_STORE, "readwrite", (os) => {
        const req = os.get(key)
        req.onsuccess = () => {
            const next = clashedRecord(req.result as DraftRecord | undefined)
            if (next) os.put(next, key)
        }
    })
}

export async function listDrafts(): Promise<StoredDraft[]> {
    return (await inStore<StoredDraft[]>(DRAFT_STORE, "readonly", (os, done) => {
        const out: StoredDraft[] = []
        const req = os.openCursor()
        req.onsuccess = () => {
            const cursor = req.result
            if (!cursor) return done(out)
            out.push({ key: String(cursor.key), record: cursor.value as DraftRecord })
            cursor.continue()
        }
    })) ?? []
}

export async function deleteDrafts(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return
    await inStore(DRAFT_STORE, "readwrite", (os) => { for (const key of keys) os.delete(key) })
}

// --- Photo storage ---

export interface LocalPhoto {
    id: string
    itiranId: string
    dataUrl: string
    note: string
    createdAt: string
    /** 撮った人（利用者の ID）。無ければ、だれのものか分からない（2026-12 より前の写真） */
    owner?: string
}

export async function savePhoto(photo: LocalPhoto): Promise<void> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        const tx = db.transaction(PHOTO_STORE, "readwrite")
        tx.objectStore(PHOTO_STORE).put(photo)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
    })
}

export async function getPhotos(itiranId: string): Promise<LocalPhoto[]> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        const tx = db.transaction(PHOTO_STORE, "readonly")
        const req = tx.objectStore(PHOTO_STORE).getAll()
        req.onsuccess = () => {
            const all = (req.result ?? []) as LocalPhoto[]
            resolve(all.filter((p) => p.itiranId === itiranId))
        }
        req.onerror = () => reject(req.error)
    })
}

export async function deletePhoto(id: string): Promise<void> {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        const tx = db.transaction(PHOTO_STORE, "readwrite")
        tx.objectStore(PHOTO_STORE).delete(id)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
    })
}

/** 端末にある写真の ID と持ち主（★中身は返さない。ログアウトのときに枚数を数えるため） */
export async function listPhotoOwners(): Promise<{ id: string; owner: string | null }[]> {
    return (await inStore<{ id: string; owner: string | null }[]>(PHOTO_STORE, "readonly", (os, done) => {
        const out: { id: string; owner: string | null }[] = []
        const req = os.openCursor()
        req.onsuccess = () => {
            const cursor = req.result
            if (!cursor) return done(out)
            const p = cursor.value as LocalPhoto
            out.push({ id: p.id, owner: p.owner ?? null })
            cursor.continue()
        }
    })) ?? []
}

export async function deletePhotos(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    await inStore(PHOTO_STORE, "readwrite", (os) => { for (const id of ids) os.delete(id) })
}
