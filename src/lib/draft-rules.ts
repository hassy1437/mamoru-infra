/**
 * 点検票の入力の控え（この端末に残すもの・src/lib/local-draft.ts）の決まり。画面にも端末の保存先にも触らない。
 *
 * ■ 控えの役目
 *   ①圏外や通信の失敗で、入力を失わない ②保存したあとに「戻る」や圏外で少し前の画面が出たとき、新しい中身に戻す
 *   ★②があるので、サーバーに保存できてもすぐには消さない。「保存済み」の印を付け、画面の写しと同じときに消す
 *     （ログアウト・ログインの画面が出た・別の人に替わった・保存から 24 時間。写しの側は public/sw.js）
 *   ★まだ保存できていない控えは、片付けでは消さない（ログアウトの窓で本人が選ぶ）。
 *     ただし、同じ人が同じ点検票を直せば、1 つの控えを新しい中身で書き直す
 *
 * ■ 名前
 *   「表の名前:点検者一覧の ID@利用者の ID」。同じ報告書を別の人が開いても、前の人の控えを上書きしない。
 *   2026-12 より前の控えには @ から後ろが無い（だれのものか分からない）
 */
export const COPY_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** 控えの中身（サーバーへ送る行と同じ形） */
export type DraftBody = {
    soukatsu_id: string
    itiran_id: string
    property_id: string | null
    payload: unknown
}

export type DraftRecord = {
    payload: unknown
    savedAt: string
    /** 利用者の ID。無ければ、だれのものか分からない */
    owner?: string
    /** サーバーに同じ中身が入ったと分かった時刻。無ければ、まだ送れていないかもしれない */
    syncedAt?: string
}

export type StoredDraft = { key: string; record: DraftRecord }

export function draftKey(table: string, itiranId: string, owner: string | null): string {
    return owner ? `${table}:${itiranId}@${owner}` : `${table}:${itiranId}`
}

export function parseDraftKey(key: string): { table: string; itiranId: string; owner: string | null } | null {
    const m = /^([a-z0-9_]+):([^@]+)(?:@(.+))?$/.exec(key)
    return m ? { table: m[1], itiranId: m[2], owner: m[3] ?? null } : null
}

/** 並びと undefined の違いを無視した JSON の文字（サーバーの jsonb はキーの並びが変わって返る） */
function canonical(value: unknown): string {
    return JSON.stringify(value, (_key, v) =>
        v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
            : v,
    ) ?? "null"
}

export function sameJson(a: unknown, b: unknown): boolean {
    return canonical(a) === canonical(b)
}

/** 控えの中の、点検票の入力そのもの */
export function draftPayload(record: DraftRecord): Record<string, unknown> | null {
    const p = (record.payload as { payload?: unknown } | null)?.payload
    return p && typeof p === "object" ? (p as Record<string, unknown>) : null
}

/**
 * サーバーに payload が入ったときの、控えの書き直し（「保存済み」の印を付ける）。付けてはいけないときは null。
 * ★送っているあいだに入力が増えていたら（いまの控えと中身が違えば）付けない。控えがもう無ければ、作り直さない
 */
export function syncedRecord(record: DraftRecord | undefined, payload: unknown, at: string): DraftRecord | null {
    return record && sameJson(record.payload, payload) ? { ...record, syncedAt: at } : null
}

/**
 * 画面を開いたときに戻す控えを選ぶ。★画面が読んだ保存（serverAt）より新しいものだけ。いちばん新しいもの。
 * ★時刻は値にして比べる（サーバーは「+00:00」、端末は「Z」で書くので、文字のままだと同じ時刻が違って見える）
 */
export function pickDraftToRestore<T extends { record: DraftRecord }>(drafts: readonly T[], serverAt: string | null): T | null {
    const at = (iso: string) => Date.parse(iso) || 0
    const floor = serverAt ? at(serverAt) : -1
    return drafts
        .filter((d) => draftPayload(d.record) && at(d.record.savedAt) > floor)
        .sort((a, b) => at(b.record.savedAt) - at(a.record.savedAt))[0] ?? null
}

/**
 * 保存済みの控えのあとに、ほかの人（またはほかの端末）が直したか。画面が読んだ保存のほうが新しく、中身も違うときだけ。
 * ★残しておくと、あとで圏外で少し前の画面を開いたときに、この古い控えが出てしまう。未送信の控えは捨てない
 */
export function isOutdatedDraft(record: DraftRecord, serverPayload: unknown, serverAt: string | null): boolean {
    if (!record.syncedAt || !serverAt || serverPayload == null) return false
    return Date.parse(serverAt) > Date.parse(record.savedAt) && !sameJson(draftPayload(record), serverPayload)
}

/**
 * 画面を開いたときに片付けてよい控えか（保存済みのものだけ）。
 *   ・保存から 24 時間たった（画面の写しも同じころに消えているので、古い画面から戻す用が無い）
 *   ・いまの利用者のものでない（owner が分かっているときだけ見る）
 */
export function canForgetDraft(record: DraftRecord, owner: string | null, now: number): boolean {
    if (!record.syncedAt) return false
    if (owner && record.owner !== owner) return true
    const age = now - Date.parse(record.syncedAt)
    return !(Math.abs(age) < COPY_MAX_AGE_MS)
}

/** ログアウトの前に見る控え: 自分の未送信のものと、だれのものか分からないもの（★ほかの人の分は入れない） */
export function draftsToReview(drafts: readonly StoredDraft[], owner: string | null): { mine: StoredDraft[]; unknown: StoredDraft[] } {
    const unsent = drafts.filter((d) => !d.record.syncedAt)
    return {
        mine: owner ? unsent.filter((d) => d.record.owner === owner) : [],
        unknown: unsent.filter((d) => !d.record.owner),
    }
}
