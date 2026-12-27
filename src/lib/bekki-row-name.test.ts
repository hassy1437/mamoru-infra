import { describe, expect, it } from "vitest"
import { isBekkiHeadingLabel } from "@/lib/bekki-heading-row"
import { BEKKI_ROW_LABELS } from "@/lib/bekki-row-labels"
import { distinctRowNames, splitRowName } from "@/lib/bekki-row-name"

describe("行の名前を「どこの」と「なに」に分ける", () => {
    it.each([
        ["加圧送水装置 / 起動装置 / 直接操作部 / 外形", "加圧送水装置 / 起動装置 / 直接操作部", "外形"],
        ["感知器 / ※熱感知器 / スポット型（差動・定温（再）・熱アナログ）", "感知器 / ※熱感知器", "スポット型（差動・定温（再）・熱アナログ）"],
        ["周囲の状況：降下空間", "周囲の状況", "降下空間"],
        ["一斉開放弁（電磁弁を含む。） 外形", "一斉開放弁（電磁弁を含む。）", "外形"],
        ["種類", "", "種類"],
        ["終わりが区切り：", "", "終わりが区切り："],
    ])("%s", (label, path, name) => {
        expect(splitRowName(label)).toEqual({ path, name })
    })
    it("★全部の様式の全部の行で、文字を 1 つも落とさない・大きく出す名前が空にならない", () => {
        const labels = Object.values(BEKKI_ROW_LABELS).flatMap((byKey) => Object.values(byKey).flat()).filter((l) => !isBekkiHeadingLabel(l))
        expect(labels.length).toBeGreaterThan(500)
        for (const label of labels) {
            const { path, name } = splitRowName(label)
            expect(name.trim(), label).not.toBe("")
            expect(label.startsWith(path) && label.endsWith(name), label).toBe(true)
            expect(["", " / ", "：", " "], label).toContain(label.slice(path.length, label.length - name.length))
        }
    })
})

describe("1 枚の中で見分けられる名前", () => {
    it("同じ名前の行があるときだけ、どこのかを足す。それでも同じなら、元の名前のまま", () => {
        expect(distinctRowNames(["水源 / 水量", "予備電源 / 外形", "受信機 / 本体 / 外形"])).toEqual(["水量", "予備電源の外形", "本体の外形"])
        expect(distinctRowNames(["高圧式 / 容器弁 / 外形", "低圧式 / 容器弁 / 外形"])).toEqual(["高圧式 / 容器弁 / 外形", "低圧式 / 容器弁 / 外形"])
        expect(distinctRowNames(["外形", "受信機 / 外形"])).toEqual(["外形", "受信機の外形"])
    })
    it("★全部の様式で、元の名前が違う行は、違う名前になる", () => {
        for (const [form, byKey] of Object.entries(BEKKI_ROW_LABELS)) {
            const labels = [...new Set(Object.values(byKey).flat())].filter((l) => !isBekkiHeadingLabel(l))
            expect(new Set(distinctRowNames(labels)).size, form).toBe(labels.length)
        }
    })
})
