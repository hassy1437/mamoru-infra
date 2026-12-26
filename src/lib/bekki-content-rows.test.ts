import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { bekkiFormNameOfApiRoute } from "@/lib/bekki-bulk-good"
import { BEKKI_LIKELY_ROWS, BEKKI_PRINTED_TEXT_ROWS, BEKKI_UNIT_ROWS, isContentShown, isUnitRow } from "@/lib/bekki-content-rows"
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
    it("共通ベースの 15 様式がそろっている", () => {
        expect(apiPaths).toHaveLength(15)
        expect(Object.keys(BEKKI_UNIT_ROWS).sort()).toEqual([...apiPaths].sort())
    })
    it.each(apiPaths)("★数字を書く行が、ルートの NUMERIC_ROWS と同じ: %s", (apiPath) => {
        expect(BEKKI_UNIT_ROWS[apiPath]).toEqual(numericRowsOf(apiPath))
    })
    it("ほかに開いておく行が、選んだときの行の名前と合っている（行が増減してずれると、違う行が開く）", () => {
        const names = (rows: typeof BEKKI_LIKELY_ROWS) => Object.entries(rows).flatMap(([api, byKey]) =>
            Object.entries(byKey).flatMap(([key, idx]) => idx.map((i) => BEKKI_ROW_LABELS[bekkiFormNameOfApiRoute(api)!][key][i])))
        expect(names(BEKKI_PRINTED_TEXT_ROWS)).toEqual(["水源 / 貯水槽", "加圧送水装置 / 接地", "電動機の制御装置 / 接地"])
        expect(names(BEKKI_LIKELY_ROWS)).toEqual(["放水性能 / 放水圧力", "放水性能 / 放水量", "音響装置・スピーカーの音圧", "※煙感知器等の感度", "地区音響装置の音圧", "呼水装置 / 呼水槽", "種類"])
    })
    it("種別・種接地の行は開いておくが、数字の書き忘れには数えない。ほかの行・知らない様式は畳む", () => {
        const api = "/api/generate-okugai-shokasen-bekki9-pdf"
        expect([isContentShown(api, "page1_rows", 0), isUnitRow(api, "page1_rows", 0)]).toEqual([true, false])
        expect([isContentShown(api, "page1_rows", 1), isUnitRow(api, "page1_rows", 1)]).toEqual([true, true])
        expect(isContentShown(api, "page1_rows", 3)).toBe(false)
        expect(isContentShown("/api/unknown", "page1_rows", 0)).toBe(false)
    })
})
