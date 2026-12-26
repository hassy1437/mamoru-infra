import { describe, expect, it } from "vitest"
import {
    COPY_MAX_AGE_MS,
    canForgetDraft,
    draftKey,
    draftsToReview,
    isOutdatedDraft,
    parseDraftKey,
    pickDraftToRestore,
    sameJson,
    type DraftRecord,
} from "@/lib/draft-rules"

const T = (min: number) => new Date(Date.UTC(2026, 11, 25, 0, min)).toISOString()
const rec = (over: Partial<DraftRecord> = {}): DraftRecord => ({ payload: { payload: { notes: "端末" } }, savedAt: T(10), owner: "me", ...over })

describe("控えの名前", () => {
    it("利用者ごとに分かれ、読み戻せる", () => {
        const key = draftKey("inspection_shokasen", "it-1", "user-a")
        expect(key).not.toBe(draftKey("inspection_shokasen", "it-1", "user-b"))
        expect(parseDraftKey(key)).toEqual({ table: "inspection_shokasen", itiranId: "it-1", owner: "user-a" })
    })
    it("前の版の名前（利用者の印が無い）も読める", () => {
        expect(parseDraftKey(draftKey("inspection_shokasen", "it-1", null))).toEqual({ table: "inspection_shokasen", itiranId: "it-1", owner: null })
    })
})

describe("中身が同じか", () => {
    it("★項目の並びと、値の無い項目の違いは無視する（サーバーの jsonb は並びが変わって返る）", () => {
        expect(sameJson({ a: 1, b: { c: [1, { x: 1, y: 2 }], d: undefined } }, { b: { c: [1, { y: 2, x: 1 }] }, a: 1 })).toBe(true)
    })
    it("値・配列の順番が違えば、違う", () => {
        expect(sameJson({ a: "1" }, { a: "2" })).toBe(false)
        expect(sameJson([1, 2], [2, 1])).toBe(false)
        expect(sameJson({ a: 1 }, null)).toBe(false)
    })
})

describe("画面を開いたときに戻す控え", () => {
    it("画面が読んだ保存より新しいものだけ", () => {
        expect(pickDraftToRestore([{ record: rec() }], T(11))).toBeNull()
        expect(pickDraftToRestore([{ record: rec() }], T(9))?.record.savedAt).toBe(T(10))
        expect(pickDraftToRestore([{ record: rec() }], null)?.record.savedAt).toBe(T(10))
    })
    it("★時刻の書き方が違っても、同じ時刻なら新しいと見なさない（サーバーは +00:00）", () => {
        expect(pickDraftToRestore([{ record: rec() }], T(10).replace("Z", "+00:00"))).toBeNull()
    })
    it("★保存したあとに圏外で書き足した分が、保存した中身より先に出る", () => {
        const saved = { record: rec({ syncedAt: T(10) }) }
        const added = { record: rec({ savedAt: T(12), payload: { payload: { notes: "書き足し" } } }) }
        expect(pickDraftToRestore([saved, added], T(5))).toBe(added)
    })
    it("中身の無い控えは戻さない", () => {
        expect(pickDraftToRestore([{ record: rec({ payload: null }) }], null)).toBeNull()
    })
})

describe("控えを捨ててよいか", () => {
    const now = Date.parse(T(20))
    it("★まだ保存できていない控えは、いつまでたっても・だれのものでも捨てない", () => {
        expect(canForgetDraft(rec(), "me", now + 365 * COPY_MAX_AGE_MS)).toBe(false)
        expect(canForgetDraft(rec({ owner: "other" }), "me", now)).toBe(false)
        expect(isOutdatedDraft(rec(), { notes: "サーバー" }, T(15))).toBe(false)
    })
    it("保存済みは、24 時間・別の人のもので捨てる", () => {
        const synced = rec({ syncedAt: T(10) })
        expect(canForgetDraft(synced, "me", now)).toBe(false)
        expect(canForgetDraft(synced, "me", Date.parse(T(10)) + COPY_MAX_AGE_MS)).toBe(true)
        expect(canForgetDraft(synced, "other", now)).toBe(true)
        expect(canForgetDraft(synced, null, now)).toBe(false)
    })
    it("端末の時計が戻されても、長く残さない", () => {
        expect(canForgetDraft(rec({ syncedAt: T(10) }), "me", Date.parse(T(10)) - COPY_MAX_AGE_MS)).toBe(true)
        expect(canForgetDraft(rec({ syncedAt: "こわれた時刻" }), "me", now)).toBe(true)
    })
    it("保存のあとにほかの人が直していたら捨てる（中身が同じなら残す）", () => {
        const synced = rec({ syncedAt: T(10) })
        expect(isOutdatedDraft(synced, { notes: "ほかの人" }, T(15))).toBe(true)
        expect(isOutdatedDraft(synced, { notes: "端末" }, T(15))).toBe(false)
        expect(isOutdatedDraft(synced, { notes: "ほかの人" }, T(5))).toBe(false)
    })
})

describe("ログアウトの前に見る控え", () => {
    it("★自分の未送信と、持ち主の分からないものだけ。ほかの人の分と保存済みは入れない", () => {
        const mine = { key: "a", record: rec() }
        const other = { key: "b", record: rec({ owner: "other" }) }
        const unknown = { key: "c", record: rec({ owner: undefined }) }
        const synced = { key: "d", record: rec({ syncedAt: T(10) }) }
        expect(draftsToReview([mine, other, unknown, synced], "me")).toEqual({ mine: [mine], unknown: [unknown] })
        expect(draftsToReview([mine, other, unknown, synced], null)).toEqual({ mine: [], unknown: [unknown] })
    })
})
