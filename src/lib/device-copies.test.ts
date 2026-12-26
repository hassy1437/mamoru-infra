import { beforeEach, describe, expect, it, vi } from "vitest"
import { draftKey, sameJson, type DraftRecord } from "@/lib/draft-rules"

const drafts = new Map<string, DraftRecord>()
const photos = new Map<string, string | null>()
vi.mock("@/lib/local-draft", () => ({
    listDrafts: async () => [...drafts].map(([key, record]) => ({ key, record })),
    deleteDrafts: async (keys: string[]) => keys.forEach((k) => drafts.delete(k)),
    markDraftSynced: async (key: string, payload: unknown) => {
        const d = drafts.get(key)
        if (!d || !sameJson(d.payload, payload)) return false
        drafts.set(key, { ...d, syncedAt: "2026-12-25T00:00:00.000Z" })
        return true
    },
    listPhotoOwners: async () => [...photos].map(([id, owner]) => ({ id, owner })),
    deletePhotos: async (ids: string[]) => ids.forEach((id) => photos.delete(id)),
}))
const { collectLeftovers, deleteLeftovers, hasLeftovers, hasMyUnsentForms, myUnsentForms, reconcileDrafts, sweepDrafts } = await import("@/lib/device-copies")

const TABLE = "inspection_shokaki_bekki1"
const draft = (owner: string | null, notes: string, extra: Partial<DraftRecord> = {}): DraftRecord => ({
    payload: { payload: { form_name: "見本ビル", notes } },
    savedAt: "2026-12-25T00:00:00.000Z",
    ...(owner ? { owner } : {}),
    ...extra,
})
/** 表ごとの行を返す偽のサーバー */
const server = (tables: Record<string, Record<string, unknown>[]>, asked: string[] = []) =>
    ({ from: (t: string) => { asked.push(t); return { select: () => ({ in: async () => (tables[t] ? { data: tables[t], error: null } : { data: null, error: {} }) }) } } }) as never

beforeEach(() => { drafts.clear(); photos.clear() })

describe("サーバーと比べる", () => {
    it("★同じ中身なら、自分の控えは保存済みに・持ち主の無い控えは消す", async () => {
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "同じ"))
        drafts.set(draftKey(TABLE, "i1", null), draft(null, "同じ"))
        await reconcileDrafts(server({ [TABLE]: [{ itiran_id: "i1", payload: { notes: "同じ", form_name: "見本ビル" } }] }), "me")
        expect([...drafts.keys()]).toEqual([draftKey(TABLE, "i1", "me")])
        expect(drafts.get(draftKey(TABLE, "i1", "me"))?.syncedAt).toBeTruthy()
    })
    it("★違う・読めない・ほかの人の控えには触らない", async () => {
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "違う"))
        drafts.set(draftKey(TABLE, "i2", null), draft(null, "サーバーに無い"))
        drafts.set(draftKey(TABLE, "i1", "other"), draft("other", "同じ"))
        const before = structuredClone([...drafts])
        await reconcileDrafts(server({ [TABLE]: [{ itiran_id: "i1", payload: { notes: "同じ", form_name: "見本ビル" } }] }), "me")
        expect([...drafts]).toEqual(before)
    })
    it("★読めなかったときは「比べられていない」と返す（窓で「違う」と言い切らない）", async () => {
        drafts.set(draftKey(TABLE, "i1", null), draft(null, "x"))
        expect(await reconcileDrafts(server({}), "me")).toBe(false)
        expect(await reconcileDrafts(server({ [TABLE]: [] }), "me")).toBe(true)
        expect(drafts.size).toBe(1)
    })
    it("知らない表の名前は、サーバーに聞かない", async () => {
        drafts.set("profiles:i1", draft(null, "x"))
        const asked: string[] = []
        await reconcileDrafts(server({}, asked), "me")
        expect(asked).toEqual([])
        expect(drafts.size).toBe(1)
    })
})

describe("ログアウトの窓に出すもの", () => {
    it("自分の分と、持ち主の分からない分だけ。ほかの人の分は出さない", async () => {
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "a"))
        drafts.set(draftKey(TABLE, "i1", "other"), draft("other", "b"))
        drafts.set(draftKey(TABLE, "i2", null), draft(null, "c"))
        photos.set("p1", "me").set("p2", "other").set("p3", null)
        const found = await collectLeftovers(server({ inspection_itiran: [{ id: "i2" }] }), "me")
        expect(found.mine).toEqual({ drafts: [{ key: draftKey(TABLE, "i1", "me"), label: "見本ビル ／ 消火器点検票（別記様式1）" }], photos: ["p1"] })
        expect(found.unknown.drafts.map((d) => d.label)).toEqual(["見本ビル ／ 消火器点検票（別記様式1）"])
        expect(found.unknown.photos).toEqual(["p3"])
    })
    it("★持ち主が分からず、この利用者が読めない報告書の控えは、建物名を出さない（圏外も）", async () => {
        drafts.set(draftKey(TABLE, "i2", null), draft(null, "c"))
        for (const client of [server({ inspection_itiran: [] }), null]) {
            const [d] = (await collectLeftovers(client, "me")).unknown.drafts
            expect(d.label).not.toContain("見本ビル")
        }
    })
    it("保存済みの控えだけなら、聞くものは無い", async () => {
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "a", { syncedAt: "2026-12-25T00:00:00.000Z" }))
        expect(hasLeftovers(await collectLeftovers(null, "me"))).toBe(false)
    })
    it("選んだものだけ消える", async () => {
        drafts.set("a", draft("me", "a")).set("b", draft("me", "b"))
        photos.set("p1", "me")
        await deleteLeftovers({ drafts: ["a"], photos: [] })
        expect([...drafts.keys()]).toEqual(["b"])
        expect(photos.size).toBe(1)
    })
})

describe("一覧と「オフラインです」の画面に出す、まだ送っていない点検票", () => {
    /** サーバーの保存の時刻（null … 行が無い・undefined … 読めない） */
    const savedAt = (at: string | null | undefined) =>
        ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (at === undefined ? { data: null, error: {} } : { data: at && { updated_at: at }, error: null }) }) }) }) }) as never
    it("この点検の、自分の、送れていない分だけ（ほかの点検・ほかの人・保存済みは出さない）", async () => {
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "a"))
        drafts.set(draftKey("inspection_shokasen_bekki2", "i1", "me"), draft("me", "a", { syncedAt: "2026-12-25T00:00:00.000Z" }))
        drafts.set(draftKey("inspection_foam_bekki5", "i1", "other"), draft("other", "b"))
        drafts.set(draftKey("inspection_powder_bekki8", "i2", "me"), draft("me", "c"))
        expect(await myUnsentForms(savedAt(null), "me", "i1")).toEqual(["shokaki"])
        expect(await myUnsentForms(savedAt(null), null, "i1")).toEqual([])
    })
    it("★あとから新しく保存されていたら出さない（開いても、書いたものは戻らない）。読めないときは出す", async () => {
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "a"))
        expect(await myUnsentForms(savedAt("2026-12-25T00:00:01.000Z"), "me", "i1")).toEqual([])
        expect(await myUnsentForms(savedAt("2026-12-24T23:59:59.000Z"), "me", "i1")).toEqual(["shokaki"])
        expect(await myUnsentForms(savedAt(undefined), "me", "i1")).toEqual(["shokaki"])
    })
    it("「書いた点検票は、この端末に残っています」は、自分の送れていない分があるときだけ", async () => {
        drafts.set(draftKey(TABLE, "i1", "other"), draft("other", "b"))
        drafts.set(draftKey(TABLE, "i2", "me"), draft("me", "a", { syncedAt: "2026-12-25T00:00:00.000Z" }))
        expect(await hasMyUnsentForms("me")).toBe(false)
        drafts.set(draftKey(TABLE, "i1", "me"), draft("me", "a"))
        expect(await hasMyUnsentForms("me")).toBe(true)
        expect(await hasMyUnsentForms(null)).toBe(false)
    })
})

it("アプリを開いたときの片付けは、期限の過ぎた保存済みと、ほかの人の保存済みだけ", async () => {
    const now = Date.parse("2026-12-26T01:00:00.000Z")
    drafts.set("old", draft("me", "a", { syncedAt: "2026-12-25T00:00:00.000Z" }))
    drafts.set("new", draft("me", "a", { syncedAt: "2026-12-26T00:00:00.000Z" }))
    drafts.set("other", draft("other", "a", { syncedAt: "2026-12-26T00:00:00.000Z" }))
    drafts.set("unsent", draft("other", "a"))
    await sweepDrafts("me", now)
    expect([...drafts.keys()]).toEqual(["new", "unsent"])
})
