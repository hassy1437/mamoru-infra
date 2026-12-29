import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { nextFormFor } from "@/hooks/use-next-form"

const list = "/inspection/s/itiran/i"
const foam = { href: `${list}/foam`, label: "次の様式へ: 泡消火設備" }
const output = { href: `${list}/output`, label: "結果出力へ" }
const at = (over: Partial<Parameters<typeof nextFormFor>[0]>) => nextFormFor({ next: foam, list, notSent: null, opens: null, ...over })
const none = { go: null, note: null }

describe("点検票を入れ終えたあとの「次へ」", () => {
    it("サーバーに届いていれば、次の点検票か結果出力へ", () => {
        expect(at({})).toEqual({ go: { ...foam, text: "次へ進む" }, note: null })
        expect(at({ next: output })).toEqual({ go: { ...output, text: "次へ進む" }, note: null })
    })
    it("★圏外でも、次の点検票が開けるなら出す", () => {
        expect(at({ notSent: "device", opens: { form: true, list: true } })).toEqual({ go: { ...foam, text: "次へ進む" }, note: null })
    })
    it("★開けない・分からないなら、次の点検票へは行かせず、一覧へ（行き止まりにしない）", () => {
        const { go, note } = at({ notSent: "device", opens: { form: false, list: true } })
        expect(go).toEqual({ href: list, label: "点検票の一覧へ", text: "一覧へ" })
        expect(note).toBe("次の点検票は、電波の届く所で開いてください。")
    })
    it("一覧の写しも無ければ、文だけ", () => {
        expect(at({ notSent: "device", opens: { form: false, list: false } })).toEqual({ go: null, note: "次の点検票は、電波の届く所で開いてください。" })
    })
    it("★次が結果出力なら、点検票のことを言わない", () => {
        expect(at({ next: output, notSent: "device", opens: { form: false, list: true } }).note).toBe("結果の出力は、電波の届く所でできます。")
    })
    it("調べている間・残せなかったとき・どちらを残すか選ぶ間は、何も出さない", () => {
        expect(at({ notSent: "device", opens: null })).toEqual(none)
        for (const opens of [{ form: true, list: true }, null]) for (const notSent of ["failed", "newer"] as const) expect(at({ notSent, opens })).toEqual(none)
    })
})

it("★「確かめました」を押しただけでは、上の案内の文を替えない（行数が減って、見ている所がずれる）", () => {
    const src = readFileSync("src/components/bekki-bulk-good-button.tsx", "utf8")
    expect(src).toMatch(/\{resumed\n\s+\? <>前に書いたものが/)
})
