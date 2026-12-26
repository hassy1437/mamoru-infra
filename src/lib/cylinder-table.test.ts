import { describe, expect, it } from "vitest"
import { copySpecFromPrevious, cylinderKeys, hydrateCylinders, isCylinderWritten, readCylinderTable, shortMeasureDate, specFromPrevious, writtenCylinderCount, type CylinderTableConfig } from "@/lib/cylinder-table"

const specs = ["全質量", "空質量", "ガス質量"].map((label) => ({ label, placeholder: label }))
const PLAIN: CylinderTableConfig = { rowCount: 20, specs, measureCount: 6, withTemp: false, measureOf: "ガス質量(kg)" }
const GAS: CylinderTableConfig = { rowCount: 29, specs: [...specs, ...specs.slice(0, 2)], measureCount: 4, withTemp: true, measureOf: "ガス質量(kg)" }
const rowsWith = (c: CylinderTableConfig, changes: Record<number, Record<string, string>>) => hydrateCylinders(c, []).map((r, i) => ({ ...r, ...changes[i] }))

describe("保存の形（★3 様式とも前からのまま。PDF を作る側と前の複製が読む）", () => {
    it("名前", () => {
        expect(cylinderKeys(PLAIN)).toHaveLength(2 + 3 + 6 + 12)
        expect(cylinderKeys(GAS)).toHaveLength(2 + 5 + 4 + 12)
        expect(cylinderKeys(GAS)).toEqual(expect.arrayContaining(["no", "cylinder_no", "spec5", "measure4", "measure4_date", "measure4_temp", "measure4_value"]))
        expect(cylinderKeys(PLAIN).filter((k) => k.endsWith("_temp"))).toEqual([])
    })
    it("いつも雛形の行数。番号は上からの順番・保存にあればそれ", () => {
        expect(hydrateCylinders(PLAIN, undefined)).toHaveLength(20)
        expect(hydrateCylinders(GAS, [{ no: "A-1", spec1: "70" }, null])[0]).toMatchObject({ no: "A-1", spec1: "70", cylinder_no: "" })
        expect(hydrateCylinders(GAS, [{ no: "" }])[0].no).toBe("")
        expect(hydrateCylinders(GAS, [])[28].no).toBe("29")
    })
    it("見出しの日付と同じ日付は、行から外す（以前の保存は、容器ごとに同じ日付が入っている）", () => {
        const t = readCylinderTable(PLAIN, { page5_rows: [{ measure1_date: "2026-04-01", measure1_value: "1.2" }, { measure1_date: "2026-04-01", measure1_value: "1.3" }] })
        expect(t.headers).toHaveLength(6)
        expect(t.headers[0].date).toBe("2026-04-01")
        expect(t.rows.slice(0, 2).map((r) => [r.measure1_date, r.measure1_value])).toEqual([["", "1.2"], ["", "1.3"]])
    })
    it("容器の表が無い様式は空", () => expect(readCylinderTable(undefined, { page5_rows: [{ no: "1" }] })).toEqual({ rows: [], headers: [] }))
})

describe("スマホに出す本数", () => {
    it("何も無ければ 1 本・途中が空いていても、最後に書いた容器まで", () => {
        expect(writtenCylinderCount(hydrateCylinders(PLAIN, []))).toBe(1)
        expect(writtenCylinderCount(rowsWith(PLAIN, { 0: { cylinder_no: "1" }, 4: { measure6_value: "1" } }))).toBe(5)
        expect(writtenCylinderCount(rowsWith(PLAIN, { 19: { spec1: "1" } }))).toBe(20)
    })
    it("自動で入る番号だけなら書いていない・番号を直したら書いた（番号も紙に出る）", () => {
        const rows = rowsWith(PLAIN, { 1: { no: "B-2" }, 2: { no: "" }, 3: { spec1: " " } })
        expect(rows.map(isCylinderWritten).slice(0, 4)).toEqual([false, true, false, false])
    })
})

it("前の容器の仕様だけを写す（番号・測定の値は写さない）", () => {
    const rows = rowsWith(GAS, { 0: { cylinder_no: "C1", spec1: "70", spec5: "82.5", measure1_value: "55" }, 1: { cylinder_no: "C2", measure1_value: "54" } })
    const next = copySpecFromPrevious(GAS, rows, 1)
    expect(next[1]).toMatchObject({ no: "2", cylinder_no: "C2", spec1: "70", spec5: "82.5", measure1_value: "54" })
    expect(next[0]).toBe(rows[0])
    expect(copySpecFromPrevious(GAS, rows, 0)).toEqual(rows)
})

it("前の容器の仕様を写せるか（写すものが無ければボタンを出さない・写したあとは「同じです」）", () => {
    const rows = rowsWith(GAS, { 1: { spec1: "70", spec5: "82.5" }, 2: { spec1: "70" } })
    expect([0, 1, 2, 3].map((i) => specFromPrevious(GAS, rows, i))).toEqual(["none", "none", "can", "can"])
    expect(specFromPrevious(GAS, copySpecFromPrevious(GAS, rows, 2), 2)).toBe("same")
})

it("測定の名前に添える日付（保存の書き方がどれでも 月/日・日付と読めなければ添えない）", () => {
    const short = ["2026-12-20", "2026/4/1", "2026年4月1日", "令和8年4月1日", ""].map((date) => shortMeasureDate({ date, temp: "" }))
    expect(short).toEqual(["12/20", "4/1", "4/1", "", ""])
    expect(shortMeasureDate(undefined)).toBe("")
})
