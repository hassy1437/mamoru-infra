import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * 「困ったとき」（2026-12-31）。右下に浮く丸いボタンをやめて、画面の上の帯から開く。答えの中身は help-answers.test.ts。
 * ★部品を描かずにソースで見る（このリポジトリのテストは node で回す）。コメントの中の言葉は数えない。
 */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
const read = (p: string) => strip(readFileSync(join(process.cwd(), p), "utf8"))
const sources = readdirSync(join(process.cwd(), "src"), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => ({ file: f, src: read(join("src", f)) }))
const chat = read("src/components/help-chat.tsx")
const button = read("src/components/help-button.tsx")
const offlineBar = read("src/components/offline-indicator.tsx")

describe("右下に浮くボタンに戻さない", () => {
    it("★外のサービスの丸いボタンのプログラムを読まない", () => {
        expect(sources.length).toBeGreaterThan(100)
        const found = sources.filter(({ src }) => /embed\.min\.js|difyChatbotConfig|dify-chatbot-bubble/.test(src)).map(({ file }) => file)
        expect(found).toEqual([])
    })
    it("丸いボタンをよけるための印が残っていない", () => {
        const found = sources.filter(({ src }) => /save-notice-open|pdf-preview-open|chatbot-hint/.test(src)).map(({ file }) => file)
        expect(found).toEqual([])
        expect(existsSync(join(process.cwd(), "src/components/chatbot-hint.tsx"))).toBe(false)
    })
    it("★窓は 1 つだけ。開くボタンは、上の帯と、それに重なる圏外の帯の 2 か所だけ", () => {
        expect(read("src/components/app-header.tsx")).toContain("<HelpChat />")
        expect(sources.filter(({ src }) => src.includes("<HelpChat")).length).toBe(1)
        expect(sources.filter(({ src }) => src.includes("<HelpButton")).map(({ file }) => file.replaceAll("\\", "/")).sort()).toEqual(["components/help-chat.tsx", "components/offline-indicator.tsx"])
        // ★圏外の帯は、電波が戻ると消える。窓をその中に作ると、読んでいる途中で閉じる
        expect(offlineBar).not.toContain("<dialog")
    })
    it("ボタンは浮かせない・押せる高さは 48px", () => {
        expect(button).toContain("onClick={askHelp}")
        expect(button).toContain("困ったとき")
        expect(button).toContain("h-12")
        expect(button).not.toMatch(/\bfixed\b|\bsticky\b|\banimate-/)
    })
    it("★圏外の帯は、上の帯と同じ高さ（それより下を隠さない）", () => {
        const height = (src: string) => src.match(/className="mx-auto flex (h-\S+) max-w-5xl items-center justify-between/)?.[1]
        expect(height(offlineBar)).toBe("h-12")
        expect(height(read("src/components/app-header.tsx"))).toBe("h-12")
    })
})

describe("文で聞く（2027-01-01・外のチャットをやめて、アプリの中で答える）", () => {
    const ask = read("src/components/help-ask.tsx")
    const words = ask.replace(/<[^>]+>/g, "")
    it("★外のチャットを埋め込まない・つながない", () => {
        const found = sources.filter(({ src }) => /udify\.app|dify\.ai|<iframe[^>]*困ったとき/.test(src)).map(({ file }) => file)
        expect(found).toEqual([])
    })
    it("★AI が答えることと、個人の情報を書かないことを、いつも出しておく（閉じる × を付けない）", () => {
        expect(words).toContain("AI が答えます。まちがうこともあります。")
        expect(words).toContain("お客様のお名前・ご連絡先・物件の住所などの個人の情報は、書かないでください。")
        // やり取りの数・上限・圏外で、出したり消したりしない（いちばん上の帯に、条件なしで置く）
        const top = ask.slice(ask.indexOf('<div className="shrink-0 border-b'), ask.indexOf('<div className="min-h-0 flex-1'))
        expect(top).toContain("個人の情報は、")
        expect(top).not.toMatch(/&& \(|\? \(/)
        expect(ask + chat).not.toMatch(/sessionStorage|localStorage/)
    })
    it("★ログインの画面では出さず、やり取りも捨てる（次の人に見せない）", () => {
        expect(chat).toContain('const canWrite = !outside && gate !== "off"')
        expect(chat).toMatch(/\{!outside && \(\s*<div className=\{asking \? "flex min-h-0 flex-1 flex-col" : "hidden"\}>\s*<HelpAsk/)
    })
    it("使えないときは、同じ所に「運営に聞く」を出す", () => {
        expect(chat).toMatch(/\{canWrite \? \([\s\S]*?文で聞く[\s\S]*?\) : \([\s\S]*?href=\{mailto\([\s\S]*?運営に聞く/)
    })
    it("★使えるか分かるまでは押せなくする（押すときに「運営に聞く」へ替わると、押しまちがえる）", () => {
        expect(chat).toContain("useState<HelpGate | null>(null)")
        expect(chat).toMatch(/onClick=\{\(\) => setView\("ask"\)\} disabled=\{!gate\}/)
        // 返事が来ないまま、押せないままにしない
        expect(chat).toContain("AbortSignal.timeout(4000)")
        expect(chat).toContain('now ?? before ?? "ok"')
    })
    it("使えるときも、一覧の終わりから運営に聞ける", () => {
        expect(chat).toMatch(/!topic && canWrite && gate && \([\s\S]*?href=\{mailto\([\s\S]*?運営に聞く（メール）/)
    })
    it("★届いたか分からない回は同じ番号で、答えられなかった回は新しい番号で聞き直す", () => {
        expect(ask).toContain('const id = turn.status === "failed" ? crypto.randomUUID() : turn.id')
        expect(ask).toContain("status: \"lost\"")
    })
    it("★改行では送らない・書いている字は 16px より大きい（iPhone が拡大しない）", () => {
        expect(ask).not.toMatch(/onKeyDown|enterKeyHint/)
        expect(ask).toMatch(/<textarea[\s\S]*?text-\[17px\]/)
    })
    it("プライバシーポリシーに、どこへ何を送るかを書いてある", () => {
        const privacy = read("src/app/privacy/page.tsx").replace(/<[^>]+>/g, "")
        expect(privacy).toContain("「文で聞く」では、AI が答えを作ります。")
        expect(privacy).toContain("本サービスから Anthropic, PBC（米国）へ送ります。")
        expect(privacy).toContain("本サービスに 90 日残し、そのあと自動で消します。")
        expect(privacy).not.toContain("Dify")
    })
})
