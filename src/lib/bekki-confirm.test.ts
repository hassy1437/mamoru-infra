import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { countJudgments, kikiOnlySogo } from "@/lib/bekki-bulk-good"
import { confirmState, isJudgmentsDefaulted, judgmentsConfirmedFor } from "@/lib/bekki-default-good"
import { formatJstShort, formatJstTime } from "@/lib/date-utils"

/** 「確かめ済み」がうそにならないこと（2026-12-26・消火器の点検票から） */
const THIS = "11111111-1111-4111-8111-111111111111"
const PREVIOUS = "99999999-9999-4999-8999-999999999999"
const stateOf = (payload: Record<string, unknown> | null) =>
    confirmState(isJudgmentsDefaulted(payload), judgmentsConfirmedFor(payload), THIS)

describe("確かめの状態", () => {
    it.each([
        ["初期値のまま", { judgments_defaulted: true, judgments_confirmed_for: null }, "todo"],
        ["この点検で押した", { judgments_defaulted: false, judgments_confirmed_for: THIS }, "done"],
        ["★前回の複製（違う点検の ID のまま写る）", { judgments_defaulted: false, judgments_confirmed_for: PREVIOUS }, "unknown"],
        ["この決まりより前の保存（記録が無い）", { judgments_defaulted: false }, "unknown"],
        ["★両方の印があるときは、確かめ済みにしない", { judgments_defaulted: true, judgments_confirmed_for: THIS }, "todo"],
        ["空の ID", { judgments_defaulted: false, judgments_confirmed_for: "" }, "unknown"],
        ["文字でない ID", { judgments_defaulted: false, judgments_confirmed_for: true }, "unknown"],
        ["保存が無い", null, "unknown"],
    ])("%s", (_name, payload, want) => {
        expect(stateOf(payload)).toBe(want)
    })
})

describe("良・否・空欄の行を数える", () => {
    const rows = (...judgments: string[]) => judgments.map((judgment) => ({ judgment }))
    it("表をまたいで数える", () => {
        expect(countJudgments([
            { key: "a", labels: ["本体", "ホース", "安全栓"], rows: rows("良", "否", "") },
            { key: "b", labels: ["本体", "ホース"], rows: rows("良", "良") },
        ])).toEqual({ good: 3, bad: 1, blank: 1 })
    })
    it("見出しの行と、畳んでいる行は数えない。行の値が足りないときは空欄", () => {
        expect(countJudgments([
            { key: "a", labels: ["機器点検（見出し行・通常入力不要）", "本体", "※試験"], rows: rows("", "良", ""), hiddenRow: (label) => label.startsWith("※") },
            { key: "b", labels: ["本体"], rows: [] },
        ])).toEqual({ good: 1, bad: 0, blank: 1 })
    })
    it("0 行", () => {
        expect(countJudgments([])).toEqual({ good: 0, bad: 0, blank: 0 })
    })
})

describe("機器点検だけのときの、総合点検の行", () => {
    const labels = ["外形", "表示", "総合点検（見出し行・通常入力不要）", "放水圧力", "放水量", "※試験"]
    const sections = (...judgments: string[]) => [{ key: "page2_rows", labels, rows: judgments.map((judgment) => ({ judgment })), hiddenRow: (label: string) => label.startsWith("※") }]
    const FORM = "別記様式第10"
    it("空欄のままでよい行は、空欄に数えない（機器・総合なら数える）", () => {
        const s = sections("良", "", "", "", "", "")
        expect(countJudgments(s, FORM, "機器点検")).toEqual({ good: 1, bad: 0, blank: 1 })
        expect(countJudgments(s, FORM, "機器・総合")).toEqual({ good: 1, bad: 0, blank: 3 })
        expect(countJudgments(s, FORM, "")).toEqual({ good: 1, bad: 0, blank: 3 })
    })
    it("空欄の行と、残っている「良」を分けて数える（見出し・畳んでいる行は数えない・「否」は触らない）", () => {
        expect(kikiOnlySogo(FORM, "機器点検", sections("良", "良", "", "良", "", "良"))).toEqual({ blank: 1, good: { page2_rows: [3] }, goodCount: 1 })
        expect(kikiOnlySogo(FORM, "機器点検", sections("良", "良", "", "否", "", ""))).toEqual({ blank: 1, good: { page2_rows: [] }, goodCount: 0 })
    })
    it("総合点検もするとき・総合点検の行が無い様式は、何も言わない", () => {
        expect(kikiOnlySogo(FORM, "機器・総合", sections("良", "良", "", "良", "", ""))).toBeNull()
        expect(kikiOnlySogo("別記様式第13", "機器点検", [{ key: "page1_rows", labels: ["外形"], rows: [{ judgment: "" }] }])).toBeNull()
    })
})

describe("時刻だけの表示", () => {
    it("日本時間で出す（0 時台も 00）", () => {
        expect(formatJstTime("2026-12-26T03:22:09Z")).toBe("12:22")
        expect(formatJstTime("2026-12-25T15:05:00Z")).toBe("00:05")
        expect(formatJstTime("読めない")).toBe("")
    })

    it("帯の保存の時刻は、きょうなら時刻だけ・ほかの日なら日付も（日本時間の日で分ける・去年の同じ日はきょうと書かない）", () => {
        const now = new Date("2026-12-26T07:30:00Z") // 日本時間 16:30
        expect(formatJstShort("2026-12-26T07:04:00Z", now)).toBe("16:04")
        expect(formatJstShort("2026-12-25T15:05:00Z", now)).toBe("00:05")
        expect(formatJstShort("2026-12-25T14:59:00Z", now)).toBe("12/25 23:59")
        expect(formatJstShort("2025-12-26T07:04:00Z", now)).toBe("12/26 16:04")
        expect(formatJstShort("読めない", now)).toBe("")
    })
})

describe("消火器と共通ベースの 15 様式が新しい形（専用フォームの 7 様式は今までどおり）", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
    it("「行をさがす」を渡さない様式は「表へ移動」のまま", () => {
        const bar = read("src/components/form-action-bar.tsx")
        expect(bar).toMatch(/\{finder \? <RowFinderButton /)
        expect(bar).toContain('aria-label="表へ移動"')
        for (const f of ["shokaki-bekki1-form", "bekki-result-form-base"]) expect(read(`src/components/${f}.tsx`), f).toMatch(/<FormActionBar [^\n]*finder=\{finder\}/)
        const old = ["shokasen-bekki2", "sprinkler-bekki3", "water-spray-bekki4", "foam-bekki5", "inert-gas-bekki6", "halogen-bekki7", "powder-bekki8"]
        for (const f of old) expect(read(`src/components/${f}-form.tsx`), f).not.toContain("finder=")
    })
})
