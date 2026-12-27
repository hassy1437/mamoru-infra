import { describe, expect, it } from "vitest"
import {
    COPY_MAX_AGE_MS,
    baseFrom,
    canForgetDraft,
    canReplaceDraft,
    contentMark,
    draftKey,
    draftsToReview,
    isOutdatedDraft,
    parseDraftKey,
    pickDraftToRestore,
    sameJson,
    syncedRecord,
    withMark,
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
    it("★まだ送れていない控えは、ほかの人があとから保存していても戻す（隠すと、次に 1 文字直したときに消える）", () => {
        const unsent = { record: rec({ base: baseFrom(T(1), []) }) }
        const newer = { record: rec({ savedAt: T(30), syncedAt: T(30), base: baseFrom(T(30), []) }) }
        expect(pickDraftToRestore([unsent], T(59))).toBe(unsent)
        expect(pickDraftToRestore([newer, unsent], T(20))).toBe(unsent)
    })
    it("★保存済みの控えは、書いた時刻でなく保存の版で比べる（端末の時計が進んでいても、古い控えを出さない）", () => {
        const fast = { record: rec({ savedAt: T(50), syncedAt: T(50), base: baseFrom(T(10), []) }) }
        expect(pickDraftToRestore([fast], T(11))).toBeNull()
        expect(pickDraftToRestore([fast], T(9))).toBe(fast)
    })
    it("中身の無い控えは戻さない", () => {
        expect(pickDraftToRestore([{ record: rec({ payload: null }) }], null)).toBeNull()
    })
})

describe("中身の印", () => {
    it("同じ中身なら同じ（並びと、値の無い項目の違いは無視）。1 字でも違えば違う", () => {
        expect(contentMark({ a: 1, b: { c: "あ", d: undefined } })).toBe(contentMark({ b: { c: "あ" }, a: 1 }))
        const marks = Array.from({ length: 20_000 }, (_, i) => contentMark({ notes: `${i}`, rows: [i % 7, "良"] }))
        expect(new Set(marks).size).toBe(marks.length)
        expect(contentMark({ notes: "良" })).not.toBe(contentMark({ notes: "否" }))
    })
    it("★中身そのものは残さない（長さは中身によらず短い）", () => {
        expect(contentMark({ notes: "見本ビル".repeat(1000) }).length).toBeLessThan(24)
    })
    it("同じ印は重ねない。増えすぎたら古いものから捨てる", () => {
        const base = baseFrom(null, ["a", "a", "b"])
        expect(base.marks).toHaveLength(2)
        expect(withMark(base, "b")).toBe(base)
        let many = base
        for (let i = 0; i < 400; i++) many = withMark(many, i)
        expect(many.marks).toHaveLength(300)
        expect(many.marks.at(-1)).toBe(contentMark(399))
    })
})

describe("サーバーに入ったときの印", () => {
    const body = { payload: { notes: "端末" } }
    it("同じ中身なら、保存済みと、入った版・中身を残す", () => {
        expect(syncedRecord(rec({ base: baseFrom(T(1), ["前"]) }), body, T(12), T(13))).toEqual({ ...rec(), syncedAt: T(13), base: baseFrom(T(12), [{ notes: "端末" }]) })
    })
    it("★送っているあいだに書き足していたら・控えが無ければ、付けない", () => {
        expect(syncedRecord(rec({ payload: { payload: { notes: "端末+" } } }), body, T(12), T(13))).toBeNull()
        expect(syncedRecord(undefined, body, T(12), T(13))).toBeNull()
    })
})

describe("控えに上書きしてよいか", () => {
    const base = baseFrom(null, [{ memo: "知っている" }])
    const by = (memo: string, more: Partial<DraftRecord> = {}): DraftRecord => ({ payload: { payload: { memo } }, savedAt: "2026-01-01T00:00:00.000Z", tab: "tab1", ...more })
    it("★別のタブで書いて、まだ送れていない分は消さない", () => {
        expect(canReplaceDraft(by("甲"), base, "tab2")).toBe(false)
    })
    it.each([
        ["控えが無い", undefined],
        ["このタブで書いた", by("甲", { tab: "tab2" })],
        ["もう送れた", by("甲", { syncedAt: "2026-01-01T00:00:01.000Z" })],
        ["画面に戻した分（知っている中身）", by("知っている")],
        ["書いたタブの分からない、前の版の控え", by("甲", { tab: undefined })],
    ])("%s なら、上書きしてよい", (_, now) => {
        expect(canReplaceDraft(now, base, "tab2")).toBe(true)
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
