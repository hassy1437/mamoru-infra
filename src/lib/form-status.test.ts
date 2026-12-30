import { describe, expect, it } from "vitest"
import { baseFrom, draftKey, type DraftRecord, type StoredDraft } from "@/lib/draft-rules"
import { formsHere, howToSend, isDone, leftOnDevice, nextStep, notShownYet, onlyNeedsSending, overlayStatus, unsentForms, type FormHere } from "@/lib/form-status"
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

describe("結果出力の中身が、このタブで保存した分より古いか", () => {
    const saved = (id: ItiranInputStepId, at: string, owner = "me", itiranId = "i1") =>
        [draftKey(TABLE[id]!, itiranId, owner), { payload: {}, updatedAt: at }] as [string, { payload: unknown; updatedAt: string }]
    it("★書いてすぐ移ると、保存より先に画面ができる。あとの保存に気づく（PDF に、最後に書いた分が入らない）", () => {
        expect(notShownYet([saved("shokaki", T(10))], "me", "i1", { shokaki: T(5) })).toBe(Date.parse(T(10)))
        expect(notShownYet([saved("shokaki", T(10))], "me", "i1", { shokaki: null })).toBe(Date.parse(T(10)))
        expect(notShownYet([saved("shokaki", T(10)), saved("shokasen", T(12))], "me", "i1", { shokaki: null, shokasen: null })).toBe(Date.parse(T(12)))
    })
    it("画面に入っていれば・ほかの人があとから直していれば、読み直さない", () => {
        for (const at of [T(10), T(10).replace("Z", "+00:00"), T(11)]) expect(notShownYet([saved("shokaki", T(10))], "me", "i1", { shokaki: at })).toBe(0)
        expect(notShownYet([], "me", "i1", { shokaki: null })).toBe(0)
    })
    it("★ほかの点検・ほかの人・いまの設備に無い点検票では、読み直さない（読み直しても、ずっと古いままになる）", () => {
        const others = [saved("shokaki", T(10), "other"), saved("shokaki", T(10), "me", "i2"), saved("shokasen", T(10))]
        expect(notShownYet(others, "me", "i1", { shokaki: null })).toBe(0)
        expect(notShownYet([saved("shokaki", T(10))], null, "i1", { shokaki: null })).toBe(0)
    })
})

describe("結果出力を止めておく、端末にだけある点検票", () => {
    const shown = { shokaki: T(5), shokasen: null }
    const left = (drafts: StoredDraft[], sending = false, owner: string | null = "me") => leftOnDevice(drafts, owner, "i1", shown, () => sending)
    it("★まだ送れていない枚数を数える。いま送っているものは分ける（どちらも、画面の中身には入っていない）", () => {
        expect(left([draft("shokaki"), draft("shokasen")])).toEqual({ waiting: 2, sending: false })
        expect(left([draft("shokaki")], true)).toEqual({ waiting: 0, sending: true })
        expect(leftOnDevice([draft("shokaki"), draft("shokasen")], "me", "i1", shown, (key) => key.includes(TABLE.shokasen!))).toEqual({ waiting: 1, sending: true })
    })
    it("送れたもの・ほかの人・ほかの点検・いまの設備に無いものでは止めない", () => {
        const none = { waiting: 0, sending: false }
        expect(left([draft("shokaki", synced(T(30)))])).toEqual(none)
        expect(left([draft("shokaki", {}, false, "other"), draft("shokaki", {}, false, "me", "i2")])).toEqual(none)
        expect(leftOnDevice([draft("shokasen")], "me", "i1", { shokaki: null }, idle)).toEqual(none)
        expect(left([draft("shokaki")], false, null)).toEqual(none)
    })
    it("★開いても戻らない控え（前の版で、サーバーのほうが新しい）では止めない（送りようがなく、ずっと止まる）", () => {
        expect(leftOnDevice([draft("shokaki", { base: undefined })], "me", "i1", { shokaki: T(20) }, idle).waiting).toBe(0)
        expect(leftOnDevice([draft("shokaki", { base: undefined })], "me", "i1", { shokaki: T(5) }, idle).waiting).toBe(1)
    })
})

describe("一覧の印（スマホ … 送るのを待つだけ）", () => {
    const sent = { ...step({ ready: true }), unsent: false, clash: false }
    const waits = { ...sent, unsent: true }
    const how = (h: "wait" | "choose" | "open", id: ItiranInputStepId = "shokaki") => [{ id, how: h }]
    it("★確かめ済みで送れていないものは、「◉ 確かめましたを押す」と分ける（もう一度押すのかと迷う）", () => {
        expect(onlyNeedsSending(waits, how("wait"))).toBe(true)
        // 複製の「要確認」は、送れれば消えるので、待つだけでよい
        expect(onlyNeedsSending({ ...waits, unconfirmed: true }, how("wait"))).toBe(true)
    })
    it("★「確かめました」がまだ・残すほうを選ぶ・開かないと送れないものには付けない（することが残っている）", () => {
        expect(onlyNeedsSending({ ...waits, defaulted: true }, how("wait"))).toBe(false)
        expect(onlyNeedsSending({ ...waits, clash: true }, how("choose"))).toBe(false)
        expect(onlyNeedsSending(waits, how("open"))).toBe(false)
    })
    it("送れたもの・まだ書いていないもの・ほかの設備の分では付けない", () => {
        expect(onlyNeedsSending(sent, [])).toBe(false)
        expect(onlyNeedsSending({ ...sent, ready: false }, [])).toBe(false)
        expect(onlyNeedsSending(waits, how("wait", "shokasen"))).toBe(false)
    })
})

describe("次に押す大きいボタン", () => {
    const done = { ...step({ ready: true, href: "/done" }), unsent: false, clash: false }
    const unsent = { ...step({ ready: true, href: "/unsent" }), unsent: true, clash: false }
    const todo = { ...step({ stepId: "shokasen", title: "屋内消火栓", href: "/todo" }), unsent: false, clash: false }
    const forms = (how: "wait" | "choose" | "open", id: ItiranInputStepId = "shokaki") => ({ id, how })
    it("まだ書いていないもの → 送れていないもの → 結果出力", () => {
        expect(nextStep([unsent, done, todo], [forms("wait")], LINKS)).toEqual({ href: "/todo", label: "次の様式を入力: 屋内消火栓", complete: false })
        expect(nextStep([{ ...todo, ready: true, defaulted: true }], [], LINKS)).toMatchObject({ label: "次の様式を確認: 屋内消火栓" })
        expect(nextStep([{ ...todo, ready: true, unconfirmed: true }], [], LINKS)).toMatchObject({ label: "次の様式を確認: 屋内消火栓" })
        expect(nextStep([done], [], LINKS)).toEqual({ href: "/out", label: "結果出力へ", complete: true })
    })
    it("★端末にだけある点検票でも、「確かめました」がまだなら、先に開いてもらう（「ぜんぶ書けました」と言わない）", () => {
        const forgot = { ...step({ stepId: "shokasen", title: "屋内消火栓", ready: true, defaulted: true, href: "/forgot" }), unsent: true, clash: false }
        expect(nextStep([unsent, forgot], [forms("wait"), forms("wait", "shokasen")], LINKS)).toEqual({ href: "/forgot", label: "次の様式を確認: 屋内消火栓", complete: false })
        // ほかの人とぶつかっているものは、残すほうを選ぶのが先
        expect(nextStep([unsent, { ...forgot, clash: true }], [forms("wait"), forms("choose", "shokasen")], LINKS)).toMatchObject({ href: "/f/shokasen", label: expect.stringContaining("残すほうを選ぶ") })
        // 複製の「要確認」は、送れれば消えるので、待つだけでよい
        expect(nextStep([{ ...unsent, unconfirmed: true }], [forms("wait")], LINKS)).toEqual({ send: 1, complete: false })
    })
    it("★書き終えて送るだけなら、点検票を開かせずに、送る枚数を言う（開いても何も終わらず、点検票をぐるぐる回る）", () => {
        expect(nextStep([unsent, done], [forms("wait"), forms("wait", "shokasen")], LINKS)).toEqual({ send: 2, complete: false })
    })
    it("★本人が選ぶもの・開かないと送れないものは、先に開いてもらう", () => {
        expect(nextStep([unsent, done], [forms("wait", "shokasen"), forms("choose")], LINKS)).toEqual({ href: "/f/shokaki", label: "残すほうを選ぶ: 消火器点検票（別記様式1）", complete: false })
        expect(nextStep([unsent, done], [forms("open")], LINKS)).toMatchObject({ href: "/f/shokaki", label: expect.stringContaining("まだ送れていない点検票を開く") })
    })
    it("送り方: ぶつかったもの・版の記録が無い控え・そのほか", () => {
        const map = new Map([["shokaki", here({ unsent: true, kept: true, clash: true })], ["shokasen", here({ unsent: true, kept: true })], ["foam", here({ unsent: true })]] as const)
        const ids = ["shokaki", "shokasen", "foam"] as const
        const steps = ids.map((stepId) => ({ stepId }))
        expect(howToSend(map, ids, steps).map((f) => f.how)).toEqual(["choose", "wait", "open"])
        // ★この点検から外した設備は開けない。開かないと送れないものは、次へ進むのを止めない
        expect(howToSend(map, ids, []).map((f) => f.how)).toEqual(["out", "wait", "out"])
        expect(nextStep([done], howToSend(map, ["shokaki", "foam"], []), LINKS)).toMatchObject({ href: LINKS.output, complete: true })
    })
    it("★一覧に無い設備の点検票でも、送れていないうちは「結果出力へ」と言わない", () => {
        const map = new Map([["shokasen", here({ unsent: true, kept: true })]] as const)
        const forms = unsentForms(map, [step({ ready: true, updatedAt: T(1) })])
        expect(forms).toEqual(["shokasen"])
        expect(nextStep([done], howToSend(map, forms, []), LINKS)).toEqual({ send: 1, complete: false })
    })
})
