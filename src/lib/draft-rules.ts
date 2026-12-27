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
 *
 * ■ ほかの人の分を消さないために、一緒に残すもの（base・2026-12-27）
 *   この中身を書き始めたときの、サーバーの保存。★サーバーがその版のときだけ書き換える（src/lib/draft-saver.ts）
 */
export const COPY_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** 控えの中身（サーバーへ送る行と同じ形） */
export type DraftBody = {
    soukatsu_id: string
    itiran_id: string
    property_id: string | null
    payload: unknown
}

export type DraftBase = {
    /** 知っている版（サーバーの保存の時刻）。まだ行が無ければ null */
    at: string | null
    /**
     * 知っている中身の印（contentMark）。もとになった中身と、自分が送った中身。
     * ★ほかの人の保存を読んで知っただけのものは入れない（入れると、知らせずに上書きしてしまう）
     */
    marks: readonly string[]
    /** ほかの人の保存とぶつかって、どちらを残すか選んでもらう前（一覧の言葉を替える。選ぶ・送れると消える） */
    clash?: true
}

export type DraftRecord = {
    payload: unknown
    savedAt: string
    /** 利用者の ID。無ければ、だれのものか分からない */
    owner?: string
    /** サーバーに同じ中身が入ったと分かった時刻。無ければ、まだ送れていないかもしれない */
    syncedAt?: string
    /** 書いたタブ */
    tab?: string
    /** この中身のもとになったサーバーの保存。syncedAt があれば、この中身そのもの。無ければ、2026-12-27 より前の控え */
    base?: DraftBase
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

export const toTime = (iso: string | null | undefined): number => (iso && Date.parse(iso)) || 0

/** 中身の印。同じ中身かどうかだけが分かればよいので、短い数にする（並びと undefined の違いは無視） */
export function contentMark(payload: unknown): string {
    const text = canonical(payload)
    let a = 0xdeadbeef
    let b = 0x41c6ce57
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        a = Math.imul(a ^ c, 2654435761)
        b = Math.imul(b ^ c, 1597334677)
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
    return [text.length, a >>> 0, b >>> 0].map((n) => n.toString(36)).join("-")
}

/** 覚えておく印の数。弱い電波で送り直すたびに増える（ふだんは 1〜3） */
const MAX_MARKS = 300

export const baseFrom = (at: string | null, payloads: readonly unknown[]): DraftBase => ({ at, marks: [...new Set(payloads.map(contentMark))] })

export const withMark = (base: DraftBase, payload: unknown): DraftBase => {
    const mark = contentMark(payload)
    return base.marks.includes(mark) ? base : { ...base, marks: [...base.marks, mark].slice(-MAX_MARKS) }
}

/** 控えの中の、点検票の入力そのもの */
export function draftPayload(record: DraftRecord): Record<string, unknown> | null {
    const p = (record.payload as { payload?: unknown } | null)?.payload
    return p && typeof p === "object" ? (p as Record<string, unknown>) : null
}

/**
 * サーバーに payload が updatedAt の版で入ったときの、控えの書き直し（「保存済み」の印を付ける）。付けてはいけないときは null。
 * ★送っているあいだに入力が増えていたら（いまの控えと中身が違えば）付けない。控えがもう無ければ、作り直さない
 */
export function syncedRecord(record: DraftRecord | undefined, payload: unknown, updatedAt: string, at: string): DraftRecord | null {
    if (!record || !sameJson(record.payload, payload)) return null
    return { ...record, syncedAt: at, base: baseFrom(updatedAt, [draftPayload(record)]) }
}

/** 送ろうとして、ほかの人の保存とぶつかったときの、控えの書き直し。送れた控え・版の分からない控えには付けない */
export const clashedRecord = (record: DraftRecord | undefined): DraftRecord | null =>
    record?.base && !record.syncedAt ? { ...record, base: { ...record.base, clash: true } } : null

/**
 * いまの控えに上書きしてよいか。控えは 1 つの点検票に 1 つだけ。
 * ★別のタブで書いて、まだ送れていない分は消さない。このタブの分・送れた分・知っている中身（base.marks。画面に戻した分など）・
 *   書いたタブの分からない控え（2026-12-27 より前）には、上書きしてよい
 */
export const canReplaceDraft = (now: DraftRecord | undefined, base: DraftBase, tab: string): boolean =>
    !now || !!now.syncedAt || !now.tab || now.tab === tab || base.marks.includes(contentMark(draftPayload(now)))

/** 控えの版。版の記録（base）が無い控えは、控えを書いた時刻で代える */
export const versionOf = (record: DraftRecord): number => toTime(record.base?.at ?? record.savedAt)

/** まだ送れていない控えで、もとの版が分かるもの（送るときに、ほかの人の分とぶつかったか分かる） */
export const isUnsentWithBase = (record: DraftRecord): boolean => !record.syncedAt && record.base !== undefined

/**
 * 画面を開いたときに戻す控えを選ぶ。
 *   ①まだ送れていない控え（★ほかの人があとから保存していても戻す。隠すと、次に 1 文字直したときに消える）
 *   ②画面が読んだ保存（serverAt）より新しいもの。いちばん新しいもの
 * ★時刻は値にして比べる（サーバーは「+00:00」、端末は「Z」で書くので、文字のままだと同じ時刻が違って見える）
 */
export function pickDraftToRestore<T extends { record: DraftRecord }>(drafts: readonly T[], serverAt: string | null): T | null {
    const floor = serverAt ? toTime(serverAt) : -1
    const usable = drafts.filter((d) => draftPayload(d.record))
    return usable.find((d) => isUnsentWithBase(d.record))
        ?? usable.filter((d) => versionOf(d.record) > floor).sort((a, b) => versionOf(b.record) - versionOf(a.record))[0]
        ?? null
}

/**
 * 保存済みの控えのあとに、ほかの人（またはほかの端末）が直したか。画面が読んだ保存のほうが新しく、中身も違うときだけ。
 * ★残しておくと、あとで圏外で少し前の画面を開いたときに、この古い控えが出てしまう。未送信の控えは捨てない
 */
export function isOutdatedDraft(record: DraftRecord, serverPayload: unknown, serverAt: string | null): boolean {
    if (!record.syncedAt || !serverAt || serverPayload == null) return false
    return toTime(serverAt) > versionOf(record) && !sameJson(draftPayload(record), serverPayload)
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
