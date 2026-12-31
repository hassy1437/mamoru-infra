import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { isFromActiveMatch } from "@/lib/match-withdrawn"

/** 押したい所に重なるもの・押し間違えやすいものが、戻っていないか（2027-01-01） */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const components = readdirSync(join(process.cwd(), "src/components"), { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"))
/** 直した理由のコメントには、以前の言葉が書いてある */
const code = (p: string) => read(p).replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1")

describe("一覧から消せない", () => {
    it("★一覧のカードに「削除」を置かない（親指で送るときに押しやすい）", () => {
        for (const f of ["property-search", "property-action-buttons", "inspector-list", "instrument-list", "extinguisher-ledger-list", "report-list"]) {
            expect(code(`src/components/${f}.tsx`), f).not.toMatch(/削除|\.delete\(\)|DeleteSection|DeleteFromLedger|bg-red-600/)
        }
    })
    it("消す枠は、それぞれの編集の画面の、入力の欄より下にある", () => {
        for (const [page, form, table] of [
            ["inspectors/[id]", "<InspectorMasterForm", "inspectors"],
            ["instruments/[id]", "<InstrumentMasterForm", "measuring_instruments"],
            ["properties/[id]/extinguishers/[groupId]", "<ExtinguisherGroupForm", "extinguisher_groups"],
        ]) {
            const src = read(`src/app/${page}/edit/page.tsx`)
            const at = src.indexOf(`<DeleteFromLedger table="${table}"`)
            expect(src.indexOf(form), page).toBeGreaterThan(0)
            expect(at, page).toBeGreaterThan(src.indexOf(form))
        }
    })
    it("★消えた件数を確かめる（0 件なら一覧へ戻らない。戻ると、消えていないのに消えたように見える）", () => {
        const section = read("src/components/delete-section.tsx")
        const stop = section.indexOf("if (failed || count === 0) {")
        expect(stop).toBeGreaterThan(0)
        expect(section.indexOf("router.replace(backTo)")).toBeGreaterThan(stop)
        expect(section).toContain('.delete().eq("id", id).select("id")')
        expect(read("src/components/delete-property.tsx")).toMatch(/\.delete\(\)\s*\.eq\("id", propertyId\)\s*\.select\("id"\)/)
    })
    it("★成約から作った物件は消させない。取り消された成約の物件は消してよい", () => {
        expect(isFromActiveMatch({ source_match_id: "m", withdrawn_at: null })).toBe(true)
        expect(isFromActiveMatch({ source_match_id: "m", withdrawn_at: "2026-12-01T00:00:00Z" })).toBe(false)
        expect(isFromActiveMatch({ source_match_id: null, withdrawn_at: null })).toBe(false)
        expect(isFromActiveMatch(null)).toBe(false)
    })
})

describe("重ならない", () => {
    it("★画面いっぱいの窓は、圏外の帯の下から始める（「閉じる」が帯の下に隠れて、圏外では閉じられなかった）", () => {
        // 真ん中に出す確かめの窓（後ろを暗くするもの）は、帯の下に押す所が無い
        const full = components.filter((f) => /fixed inset-0 [^"]*flex-col/.test(code(`src/components/${f}`)))
        expect(full).toEqual([])
        for (const f of ["pdf-preview-host", "nameplate-read-button", "property-location-card"]) {
            expect(read(`src/components/${f}.tsx`), f).toContain("fixed inset-x-0 bottom-0 top-[var(--mamoru-offline-bar,0px)]")
        }
        const bar = read("src/components/offline-indicator.tsx")
        expect(bar).toContain('root.style.setProperty("--mamoru-offline-bar", "3rem")')
        expect(bar).toContain('root.style.removeProperty("--mamoru-offline-bar")')
        // 帯の高さ（h-12 ＝ 3rem）と同じ
        expect(bar).toContain("h-12 ")
    })
    it("★上に出る知らせは、上の帯（48px）より下に出す（「困ったとき」が 3 秒押せなかった）", () => {
        const toaster = read("src/components/ui/toaster.tsx")
        expect(toaster).toContain("const BELOW_HEADER = { top: 56 }")
        expect(toaster).toContain("offset={BELOW_HEADER}")
        expect(toaster).toContain("mobileOffset={BELOW_HEADER}")
        expect(read("src/components/app-header.tsx")).toContain("h-12 ")
    })
    it("アプリとして入れる案内は、浮かせずホームのいちばん下", () => {
        expect(code("src/components/install-prompt.tsx")).not.toContain("fixed")
        const home = read("src/app/tool/page.tsx")
        expect(home.indexOf("<InstallPrompt />")).toBeGreaterThan(home.indexOf("<LogoutButton />"))
    })
    it("★途中の「保存しました」は、スマホでは小さな札だけ・4 秒。押すと消える（下へ素通しにすると「良」「否」が変わる）", () => {
        const notice = read("src/components/save-notice.tsx")
        expect(notice).toContain('const brief = info?.where === "server" && unconfirmed')
        expect(notice).toContain('brief && !window.matchMedia("(min-width: 768px)").matches ? 4_000 : 10_000')
        expect(notice).toMatch(/\{brief && \([\s\S]*?<button type="button" onClick=\{onClose\} className="pointer-events-auto /)
        expect(notice).toContain("{info && !brief && (")
        // 「最後の確かめへ」は、下の帯が出ない幅だけ（帯が出る幅では、同じボタンが 2 つ並ぶ）
        expect(code("src/components/save-notice.tsx").match(/最後の確かめへ/g)).toHaveLength(1)
        expect(notice).toMatch(/onClick=\{onGo\} className="pointer-events-auto hidden [^"]* md:inline-flex"/)
    })
})

describe("同じボタンを 2 つ並べない", () => {
    it("点検票の下の「保存」「プレビュー」は、下の帯が出ない幅だけ", () => {
        for (const f of ["bekki-result-form-base", "shokaki-bekki1-form"]) {
            expect(read(`src/components/${f}.tsx`), f).toMatch(/<div className="hidden items-center gap-3 md:flex">\s*<Button [^\n]*handleSave[^\n]*>[\s\S]{0,220}<\/Button>\s*<Button [^\n]*handlePreview[^\n]*>[\s\S]{0,240}<\/Button>\s*<\/div>\s*<Button [^\n]*handleDownload/)
        }
        expect(read("src/components/form-action-bar.tsx")).toContain("md:hidden")
    })
    it("点検票の一覧の上には、見取り図だけ。点検者の編集と PDF は下にある", () => {
        const hub = read("src/app/inspection/[id]/itiran/[itiranId]/page.tsx")
        const main = hub.indexOf("<ItiranProgress ")
        const [above, below] = [hub.slice(hub.indexOf("<h1 "), main), hub.slice(main)]
        expect(above).toContain("{floorPlansLink}")
        expect(above).not.toMatch(/ItiranPdfButton|点検者を編集\n/)
        for (const label of ["{floorPlansLink}", "<ItiranPdfButton ", "点検者を編集\n"]) expect(below).toContain(label)
    })
    it("ページ送りは 1 つの部品。押す所は 48px", () => {
        for (const f of ["property-search", "report-list"]) {
            const src = read(`src/components/${f}.tsx`)
            expect(src, f).toContain("<Pager page={safePage} total={totalPages} onPage={setPage} top={listTop} />")
            expect(src, f).toContain("<div ref={listTop} ")
        }
        expect(read("src/components/pager.tsx")).toContain("min-h-12 min-w-24")
    })
})
