import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
    addedAfterFinalize, addedFeeNote, canDownloadPdf, finalizeBlockedGateMessage, finalizedNoticeText, needsFinalizeOnOutput, pdfGateMessage, readEquipmentStatus,
    type FinalizationRow, type FinalizationState,
} from "@/lib/finalization"
import { ALL_EQUIPMENT_TYPES, equipmentCode } from "@/lib/equipment-config"
import { selectedSteps } from "@/lib/itiran-input-flow"
import { equipmentNames } from "@/lib/soukatsu-equipment"

/**
 * 点検の設備は、総括表の 1 か所から決める（2026-12-30）。
 * ★点検票の画面・総括表の紙・確定が、同じ設備の一覧（総括表）を見ること
 */
const read = (path: string) => readFileSync(path, "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "")
const filesIn = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [`${dir}/${e.name}`] : []))

const LIST = "src/app/inspection/[id]/itiran/[itiranId]/page.tsx"

describe("設備の一覧のもと", () => {
    it("★点検の画面は、物件の設備を読まない（一覧の「物件に登録あり」だけ）", () => {
        const found = [...filesIn("src/app/inspection/[id]"), "src/lib/load-report-version.ts", "src/lib/report-version.ts"].filter((path) => read(path).includes("equipment_types"))
        expect(found).toEqual([LIST])
        expect(read(LIST).match(/property\??\.equipment_types/g)).toHaveLength(2)
        expect(read(LIST)).toContain("registered: Array.isArray(property?.equipment_types)")
    })

    it("★点検票の画面は 23 枚とも、総括表の設備で開けるかを決め、入っていなければ「入っていません」を出す", () => {
        const forms = filesIn("src/app/inspection/[id]/itiran/[itiranId]").filter((path) => read(path).includes("CURRENT_STEP_ID"))
        expect(forms).toHaveLength(23)
        for (const path of forms) {
            const src = read(path)
            expect(src, path).toContain("const equipmentTypes = equipmentNames(soukatsu.equipment_results)")
            expect(src, path).toMatch(/if \(!hasItiranInputStep\(CURRENT_STEP_ID, equipmentTypes\)\) \{\s*return <FormNotInReport /)
        }
    })

    it("名前の無い行は数えない。読めなければ空", () => {
        expect(equipmentNames([{ name: "消火器", result: "指摘なし" }, { name: "" }, { result: "指摘なし" }, null, { name: 1 }])).toEqual(["消火器"])
        expect(equipmentNames(null)).toEqual([])
        expect(equipmentNames({ name: "消火器" })).toEqual([])
    })

    it("前の名前は、いまの名前と同じ設備とみる", () => {
        expect(equipmentCode("非常警報器具")).toBe("非常警報器具・設備")
        expect(selectedSteps(["非常警報器具"]).map((s) => s.id)).toEqual(selectedSteps(["非常警報器具・設備"]).map((s) => s.id))
        expect(ALL_EQUIPMENT_TYPES.map(equipmentCode)).toEqual([...ALL_EQUIPMENT_TYPES])
        for (const name of ALL_EQUIPMENT_TYPES) expect(selectedSteps([name]), name).toHaveLength(1)
    })
})

describe("確定したあとに設備を足したとき", () => {
    const row = { id: "k1", billable_codes: ["消火器"], unit_price_yen: 500, acted_at: "2026-12-30T00:00:00Z" } as unknown as FinalizationRow
    const state = (over: Partial<Extract<FinalizationState, { available: true }>> = {}): FinalizationState => ({
        available: true, preview: null, finalized: [row], blockedSince: null, notContracted: false, identityChanged: false,
        equipment: { unfinalized: ["避難器具"], addable: true }, ...over,
    })
    const settled = { unfinalized: [], addable: true }

    it("増えた分を確定するまで、PDF と納品を待ってもらい、結果出力で確定できる", () => {
        expect(addedAfterFinalize(state())).toEqual(["避難器具"])
        expect(canDownloadPdf(state())).toBe(false)
        expect(needsFinalizeOnOutput(state())).toBe(true)
        expect(finalizedNoticeText(state(), String)).toBeNull()
        for (const text of [pdfGateMessage(state()), finalizeBlockedGateMessage(state())]) {
            expect(text).toContain("避難器具")
            expect(text).toContain("増えた分を確定する")
        }
    })

    it("済んだら、いままでと同じ", () => {
        expect(canDownloadPdf(state({ equipment: settled }))).toBe(true)
        expect(needsFinalizeOnOutput(state({ equipment: settled }))).toBe(false)
        expect(finalizedNoticeText(state({ equipment: settled }), String)).toContain("確定")
        expect(finalizeBlockedGateMessage(state({ equipment: settled }))).toBeNull()
    })

    it("★いま確定できない業者には、「確定してください」と言わず、外せば出せると言う", () => {
        for (const over of [{ blockedSince: "2026-12-01" }, { notContracted: true }]) {
            expect(needsFinalizeOnOutput(state(over))).toBe(false)
            for (const text of [pdfGateMessage(state(over)), finalizeBlockedGateMessage(state(over))]) {
                expect(text).toContain("外すと、PDF の出力と納品ができます")
                expect(text).not.toContain("増えた分を確定する")
            }
        }
    })

    it("まだ 1 回も確定していなければ、いままでの「この点検を確定する」", () => {
        expect(addedAfterFinalize(state({ finalized: [] }))).toEqual([])
        expect(needsFinalizeOnOutput(state({ finalized: [] }))).toBe(true)
        expect(finalizeBlockedGateMessage(state({ finalized: [] }))).toBeNull()
    })

    it("読めなかったときは、いままでと同じ", () => {
        expect(canDownloadPdf(state({ equipment: null }))).toBe(true)
        expect(readEquipmentStatus({ data: null, error: { code: "PGRST202", message: "x" } })).toBeNull()
        expect(readEquipmentStatus({ data: [], error: null })).toBeNull()
        expect(readEquipmentStatus({ data: [{ finalized: true, unfinalized: ["避難器具"], addable: true }], error: null })).toEqual({ unfinalized: ["避難器具"], addable: true })
    })

    it("金額は、増えた分だけ。0 円もはっきり書く", () => {
        expect(addedFeeNote(1, 500)).toMatch(/^足した 1 項目だけ、利用料がかかります（.*500.*・税抜）。/)
        expect(addedFeeNote(0, 0)).toMatch(/^利用料は増えません。/)
    })

    it("★確定したら、PDF のボタンの下の「まだ確定していません」を消す（押したあとに確定すると、「確定済みです」と並んで残っていた）", () => {
        for (const name of ["combined", "itiran", "soukatsu"]) {
            expect(read(`src/components/${name}-pdf-button.tsx`), name).toContain("{!canDownload && gateMsg && (")
        }
    })
})
