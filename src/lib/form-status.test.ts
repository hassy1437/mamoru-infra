import { describe, expect, it } from "vitest"
import { baseFrom, draftKey, type DraftRecord, type StoredDraft } from "@/lib/draft-rules"
import { formsHere, isDone, nextStep, overlayStatus, unsentForms, type FormHere } from "@/lib/form-status"
import type { EquipmentProgress } from "@/lib/inspection-progress"
import type { ItiranInputStepId } from "@/lib/itiran-input-flow"

const TABLE: Partial<Record<ItiranInputStepId, string>> = { shokaki: "inspection_shokaki_bekki1", shokasen: "inspection_shokasen_bekki2" }
const T = (min: number) => new Date(Date.UTC(2026, 11, 27, 0, min)).toISOString()
const step = (over: Partial<EquipmentProgress> = {}): EquipmentProgress =>
    ({ stepId: "shokaki", title: "消火器点検票", ready: false, unconfirmed: false, defaulted: false, updatedAt: null, version: "-", href: "/shokaki", ...over })
const draft = (id: ItiranInputStepId, over: Partial<DraftRecord> = {}, defaulted = false, owner = "me", itiranId = "i1"): StoredDraft =>
    ({ key: draftKey(TABLE[id]!, itiranId, owner), record: { payload: { payload: { judgments_defaulted: defaulted } }, savedAt: T(10), owner, base: baseFrom(T(1), []), ...over } })
const synced = (at: string): Partial<DraftRecord> => ({ syncedAt: at, base: baseFrom(at, []) })
const here = (over: Partial<FormHere> = {}): FormHere => ({ at: Date.parse(T(10)), defaulted: false, unsent: false, kept: false, clash: false, ...over })
const LINKS = { form: (id: string) => `/f/${id}`, output: "/out" }

const idle = () => false

describe("このブラウザにある点検票", () => {
    it("★自分の・この点検のものだけ（ほかの人・ほかの点検・持ち主の分からないものは重ねない）", () => {
        const others = [draft("shokaki", {}, false, "other"), draft("shokaki", {}, false, "me", "i2"), { key: `${TABLE.shokaki}:i1`, record: draft("shokaki").record }, { key: "profiles:i1@me", record: draft("shokaki").record }]
        expect(formsHere(others, [], "me", "i1", idle).size).toBe(0)
        expect([...formsHere([...others, draft("shokaki")], [], "me", "i1", idle).keys()]).toEqual(["shokaki"])
        expect(formsHere([draft("shokaki")], [], null, "i1", idle).size).toBe(0)
    })
    it("控えとタブの中の覚えは、新しいほう。まだ送れていないものは、時刻によらず先", () => {
        const key = draftKey(TABLE.shokaki!, "i1", "me")
        const saved = [[key, { payload: { judgments_defaulted: true }, updatedAt: T(20) }]] as [string, { payload: unknown; updatedAt: string }][]
        expect(formsHere([draft("shokaki", synced(T(5)))], saved, "me", "i1", idle).get("shokaki")).toMatchObject({ at: Date.parse(T(20)), defaulted: true, unsent: false })
        expect(formsHere([draft("shokaki", synced(T(30)))], saved, "me", "i1", idle).get("shokaki")).toMatchObject({ at: Date.parse(T(30)), defaulted: false })
        expect(formsHere([draft("shokaki")], saved, "me", "i1", idle).get("shokaki")).toMatchObject({ unsent: true, kept: true })
    })
    it("★送っている途中のものは、「まだ送れていません」と出さない（「戻る」のすぐあとに、一瞬出てしまう）", () => {
        const found = formsHere([draft("shokaki")], [], "me", "i1", (key) => key === draftKey(TABLE.shokaki!, "i1", "me"))
        expect(overlayStatus(step(), found.get("shokaki"), null)).toMatchObject({ ready: true, unsent: false })
        expect(unsentForms(found, [step()])).toEqual([])
    })
})

describe("一覧の札", () => {
    it("★保存したあとに「戻る」で出た前の一覧でも、未入力と出さない", () => {
        expect(overlayStatus(step(), here(), null)).toMatchObject({ ready: true, defaulted: false, unsent: false })
        expect(isDone(overlayStatus(step(), here(), null))).toBe(true)
        expect(overlayStatus(step(), here({ defaulted: true }), null)).toMatchObject({ ready: true, defaulted: true })
    })
    it("サーバーのほうが新しければ・同じなら、サーバーのまま（あとからほかの人が直した）", () => {
        for (const at of [T(10), T(11), T(10).replace("Z", "+00:00")]) {
            const s = step({ ready: true, defaulted: true, updatedAt: at })
            expect(overlayStatus(s, here(), null)).toEqual({ ...s, unsent: false, clash: false })
        }
    })
    it("★まだ送れていないものは、あとからの保存があっても「まだ送れていません」。完了に数えない", () => {
        const s = overlayStatus(step({ ready: true, updatedAt: T(59) }), here({ unsent: true, kept: true }), null)
        expect(s.unsent).toBe(true)
        expect(isDone(s)).toBe(false)
    })
    it("★ほかの人の分とぶつかって止まっているものは、電波のせいと分ける。保存できた控えには付けない", () => {
        const clashed = { base: { ...baseFrom(T(1), []), clash: true as const } }
        const found = (over: Partial<DraftRecord>) => formsHere([draft("shokaki", { ...clashed, ...over })], [], "me", "i1", idle).get("shokaki")
        expect(overlayStatus(step({ ready: true, updatedAt: T(59) }), found({}), null)).toMatchObject({ unsent: true, clash: true })
        expect(found({ syncedAt: T(5) })?.clash).toBe(false)
        expect(formsHere([draft("shokaki")], [], "me", "i1", idle).get("shokaki")?.clash).toBe(false)
    })
    it("前の版の控え（版の記録が無い）は、開いても戻らないので、あとからの保存があれば出さない", () => {
        const old = formsHere([draft("shokaki", { base: undefined })], [], "me", "i1", idle).get("shokaki")!
        expect(overlayStatus(step({ ready: true, updatedAt: T(11) }), old, null).unsent).toBe(false)
        expect(overlayStatus(step({ ready: true, updatedAt: T(9) }), old, null).unsent).toBe(true)
    })
    it("複製した報告書の「要確認」は、複製のあとに保存したら消える", () => {
        const cloned = step({ ready: true, unconfirmed: true, updatedAt: T(5) })
        expect(overlayStatus(cloned, here(), T(5)).unconfirmed).toBe(false)
        expect(overlayStatus(cloned, here(), T(10)).unconfirmed).toBe(true)
        expect(overlayStatus(cloned, undefined, T(5)).unconfirmed).toBe(true)
    })
})

describe("次に押す大きいボタン", () => {
    const done = { ...step({ ready: true, href: "/done" }), unsent: false, clash: false }
    const unsent = { ...step({ ready: true, href: "/unsent" }), unsent: true, clash: false }
    const todo = { ...step({ stepId: "shokasen", title: "屋内消火栓", href: "/todo" }), unsent: false, clash: false }
    it("まだ書いていないもの → 送れていないもの → 結果出力", () => {
        expect(nextStep([unsent, done, todo], ["shokaki"], LINKS)).toEqual({ href: "/todo", label: "次の様式を入力: 屋内消火栓", complete: false })
        expect(nextStep([{ ...todo, ready: true, defaulted: true }], [], LINKS).label).toBe("次の様式を確認: 屋内消火栓")
        expect(nextStep([{ ...todo, ready: true, unconfirmed: true }], [], LINKS).label).toBe("次の様式を確認: 屋内消火栓")
        expect(nextStep([unsent, done], ["shokaki"], LINKS)).toMatchObject({ href: "/f/shokaki", label: expect.stringContaining("まだ送れていない点検票を開く"), complete: false })
        expect(nextStep([done], [], LINKS)).toEqual({ href: "/out", label: "結果出力へ", complete: true })
    })
    it("★一覧に無い設備の点検票でも、送れていないうちは「結果出力へ」と言わない", () => {
        const forms = unsentForms(new Map([["shokasen", here({ unsent: true, kept: true })]] as const), [step({ ready: true, updatedAt: T(1) })])
        expect(forms).toEqual(["shokasen"])
        expect(nextStep([done], forms, LINKS).complete).toBe(false)
    })
})
