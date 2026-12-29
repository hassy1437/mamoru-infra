import { describe, expect, it } from "vitest"
import { changedNames, deliveredSince, finalizedSince, formName, reportVersion, type ReportVersion } from "@/lib/report-version"

const property = { equipment_types: ["消火器"], fire_manager_name: "山田", withdrawn_at: null }
const make = (over: Partial<Parameters<typeof reportVersion>[0]> = {}): ReportVersion => reportVersion({
    soukatsu: { updated_at: "s1" },
    itiran: { updated_at: "i1" },
    property,
    forms: { shokaki: "f1", shokasen: null },
    deliveries: [{ id: "d1", inspection_type: "機器点検" }],
    finalized: [{ id: "k1" }],
    ...over,
})

describe("changedNames（画面を開いたあとに直されたもの）", () => {
    it("同じなら空", () => {
        expect(changedNames(make(), make())).toEqual([])
    })

    it.each([
        ["総括表", { soukatsu: { updated_at: "s2" } }],
        ["点検者一覧表", { itiran: { updated_at: "i2" } }],
        ["物件の登録内容", { property: { ...property, fire_manager_name: "佐藤" } }],
        ["物件の登録内容", { property: { ...property, equipment_types: ["消火器", "誘導灯"] } }],
        ["消火器点検票", { forms: { shokaki: "f2", shokasen: null } }],
        ["屋内消火栓設備点検票", { forms: { shokaki: "f1", shokasen: "はじめて書いた" } }],
    ] as const)("%s だけが変わったら、それだけを言う", (name, over) => {
        expect(changedNames(make(), make(over))).toEqual([name])
    })

    it("消された（行が無い）ときも、変わったとみる", () => {
        expect(changedNames(make(), make({ soukatsu: null, itiran: null }))).toEqual(["総括表", "点検者一覧表"])
    })

    it("★報告書に出ない直し（物件のほかの列）では止めない", () => {
        const moved = { ...property, latitude: 1, updated_at: "p2" }
        expect(changedNames(make(), make({ property: moved }))).toEqual([])
    })

    it("★設備を足した・外した分は、点検票の名前では言わない", () => {
        const now = make({ property: { ...property, equipment_types: [] }, forms: { shokaki: "f1" } })
        expect(changedNames(make(), now)).toEqual(["物件の登録内容"])
    })

    it("納品・確定が増えただけなら、直されたとは言わない", () => {
        expect(changedNames(make(), make({ deliveries: [], finalized: [] }))).toEqual([])
    })
})

describe("deliveredSince・finalizedSince", () => {
    it("★同じ点検種別だけを見る（1 年分の依頼では、機器点検と総合点検を別々に納品する）", () => {
        const now = make({ deliveries: [{ id: "d1", inspection_type: "機器点検" }, { id: "d2", inspection_type: "総合点検" }] })
        expect(deliveredSince(make(), now, "総合点検")).toBe(true)
        expect(deliveredSince(make(), now, "機器点検")).toBe(false)
    })

    it("新しい番号が増えたら、確定されたとみる。読めなかったときは言わない", () => {
        expect(finalizedSince(make(), make())).toBe(false)
        expect(finalizedSince(make(), make({ finalized: [{ id: "k1" }, { id: "k2" }] }))).toBe(true)
        expect(finalizedSince(make(), make({ finalized: null }))).toBe(false)
    })
})

it("formName は「（別記様式…）」を落とす", () => {
    expect(formName("shokasen")).toBe("屋内消火栓設備点検票")
    expect(formName("jidou-kasai-houchi")).toBe("自動火災報知設備点検票")
})
