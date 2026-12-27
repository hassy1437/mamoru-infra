import { describe, expect, it } from "vitest"
import { gistOf } from "@/lib/form-gist"

describe("点検票の中身を 1 行で", () => {
    it("否の行の名前と、備考を出す", () => {
        expect(gistOf(["安全栓", "ホース"], "3階の分は山田が見ました")).toBe("否は 安全栓・ホース／備考「3階の分は山田が見ました」")
    })
    it("無いときは、無いと出す", () => {
        expect(gistOf([], " \n")).toBe("否なし／備考なし")
        expect(gistOf([], undefined)).toBe("否なし／備考なし")
    })
    it("否が多いときは 4 つまで。残りは数だけ", () => {
        expect(gistOf(["1", "2", "3", "4"], "")).toBe("否は 1・2・3・4／備考なし")
        expect(gistOf(["1", "2", "3", "4", "5", "6"], "")).toBe("否は 1・2・3・4 ほか 2 つ／備考なし")
    })
    it("長い備考は途中まで。改行は詰める・絵文字を半分に切らない", () => {
        expect(gistOf([], `${"あ".repeat(12)}\n${"い".repeat(20)}`)).toBe(`否なし／備考「${"あ".repeat(12)} ${"い".repeat(11)}…」`)
        expect(gistOf([], "🔥".repeat(24))).toBe(`否なし／備考「${"🔥".repeat(24)}」`)
        expect(gistOf([], "🔥".repeat(25))).toBe(`否なし／備考「${"🔥".repeat(24)}…」`)
    })
})
