import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const DIR = join(process.cwd(), "src/components")
const FORMS = readdirSync(DIR).filter((f) => /bekki.*-form(-base)?\.tsx$/.test(f))

/**
 * 点検票の画面に、中のファイル名を出さない（2026-11-08・定期テスト 24）。
 * 別記 1〜4 の画面の説明が「s50_kokuji14_bekki1.pdf に転記する項目です。」だった。
 * 「点検票（別記様式N）に印字する項目です。」の文は、文字を減らしたので無い（2026-12-26）
 */
describe("点検票の画面の説明", () => {
    it("23 様式と共通ベースがそろっている", () => expect(FORMS).toHaveLength(24))
    it.each(FORMS)("%s: ファイル名も、読まなくてよい説明の文も無い", (name) => {
        const src = readFileSync(join(DIR, name), "utf8")
        expect(src).not.toContain("に印字する項目です。")
        expect(src).not.toMatch(/<Card(Description|Title)[^>]*>[^<]*\.pdf/)
        expect(src).not.toMatch(/(title|label|Title)=?:? ?"[^"]*\.pdf"/)
    })
})
