import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { bekkiFormNameOfApiRoute } from "@/lib/bekki-bulk-good"
import { BEKKI_LIKELY_ROWS, BEKKI_PRINTED_TEXT_ROWS, BEKKI_UNIT_NAMES, BEKKI_UNIT_ROWS, isContentShown, isUnitRow, unitFieldName } from "@/lib/bekki-content-rows"
import { BEKKI_ROW_LABELS } from "@/lib/bekki-row-labels"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
/** 共通ベースを使う様式の API のパス */
const apiPaths = readdirSync(join(process.cwd(), "src/components"))
    .filter((f) => f.endsWith("-form.tsx"))
    .map((f) => read(`src/components/${f}`))
    .filter((s) => s.includes("<BekkiResultFormBase"))
    .map((s) => s.match(/apiPath="([^"]+)"/)![1])

/** ルートの NUMERIC_ROWS（紙に単位が刷ってある行） */
const numericRowsOf = (apiPath: string) => {
    const src = read(`src/app${apiPath}/route.ts`)
    const block = src.match(/export const NUMERIC_ROWS[^=]*=\s*\{([\s\S]*?)\}/)
    if (!block) throw new Error(`${apiPath}: NUMERIC_ROWS が見つからない`)
    return Object.fromEntries([...block[1].matchAll(/(page\d_rows)\s*:\s*\[([^\]]*)\]/g)].map((m) => [m[1], [...m[2].matchAll(/\d+/g)].map((d) => Number(d[0]))]))
}

describe("「種別・容量」をはじめから開いておく行", () => {
    it("共通ベースの 22 様式がそろっている（消火器だけが別の作り）", () => {
        expect(apiPaths).toHaveLength(22)
        expect(Object.keys(BEKKI_UNIT_ROWS).sort()).toEqual([...apiPaths].sort())
    })
    it.each(apiPaths)("★数字を書く行が、ルートの NUMERIC_ROWS と同じ: %s", (apiPath) => {
        expect(BEKKI_UNIT_ROWS[apiPath]).toEqual(numericRowsOf(apiPath))
    })
    it("ほかに開いておく行が、選んだときの行の名前と合っている（行が増減してずれると、違う行が開く）", () => {
        const names = (rows: typeof BEKKI_LIKELY_ROWS) => Object.entries(rows).flatMap(([api, byKey]) =>
            Object.entries(byKey).flatMap(([key, idx]) => idx.map((i) => BEKKI_ROW_LABELS[bekkiFormNameOfApiRoute(api)!][key][i])))
        expect(names(BEKKI_PRINTED_TEXT_ROWS)).toEqual([
            "貯水槽 種別", "加圧送水装置 接地", // 屋内消火栓
            "貯水槽 種別", "加圧送水装置 接地", // スプリンクラー
            "貯水槽 種別", // 水噴霧
            "水源 / 貯水槽", "加圧送水装置 / 電動機の制御装置 / 接地", // 泡
            "水源 / 貯水槽", "加圧送水装置 / 接地", "電動機の制御装置 / 接地", // 2026-12-26 の午前に入れた 15 様式
        ])
        expect(names(BEKKI_LIKELY_ROWS)).toEqual([
            "総合点検 ポンプ方式 放射圧力等", "総合点検 高架水槽方式 放射圧力等", // 水噴霧
            "移動式の泡消火設備 / 方式等 / 発泡倍率等", "移動式の泡消火設備 / 高架水槽方式等 / 発泡倍率等", // 泡
            "放水性能 / 放水圧力", "放水性能 / 放水量", "音響装置・スピーカーの音圧", "※煙感知器等の感度", "地区音響装置の音圧", "呼水装置 / 呼水槽", "種類",
        ])
    })
    it("★単位の名前は、数字を書く行にだけ付いている", () => {
        for (const [api, byKey] of Object.entries(BEKKI_UNIT_NAMES)) for (const [key, units] of Object.entries(byKey))
            for (const idx of Object.keys(units).map(Number)) expect(isUnitRow(api, key, idx), `${api} ${key} ${idx}`).toBe(true)
    })
    it("欄の名前: 一覧の単位 → 行の名前の（単位）→ 無ければ付けない。数字を書く行だけ", () => {
        const shokasen = "/api/generate-shokasen-bekki2-pdf"
        expect(unitFieldName(shokasen, "page1_rows", 1, "水源 / 水量")).toBe("数字（ｍ3）")
        expect(unitFieldName(shokasen, "page2_rows", 11, "起動装置 / 起動用圧力スイッチ")).toBe("設定圧力（MPa）")
        expect(unitFieldName(shokasen, "page1_rows", 0, "水源 / 貯水槽")).toBeUndefined()
        const outdoor = "/api/generate-okugai-shokasen-bekki9-pdf"
        expect(unitFieldName(outdoor, "page1_rows", 1, "水源 / 水量（ｍ3）")).toBe("数字（ｍ3）")
        expect(unitFieldName(outdoor, "page1_rows", 1, "水源 / 水量")).toBeUndefined()
    })
    it("種別・種接地の行は開いておくが、数字の書き忘れには数えない。ほかの行・知らない様式は畳む", () => {
        const api = "/api/generate-okugai-shokasen-bekki9-pdf"
        expect([isContentShown(api, "page1_rows", 0), isUnitRow(api, "page1_rows", 0)]).toEqual([true, false])
        expect([isContentShown(api, "page1_rows", 1), isUnitRow(api, "page1_rows", 1)]).toEqual([true, true])
        expect(isContentShown(api, "page1_rows", 3)).toBe(false)
        expect(isContentShown("/api/unknown", "page1_rows", 0)).toBe(false)
    })
})
