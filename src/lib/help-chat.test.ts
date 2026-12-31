import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { HELP_CHAT_URL } from "@/lib/help-chat"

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

describe("文で聞く（外のチャット）", () => {
    it("★個人の情報を書かないように、いつも出しておく（閉じる × を付けない）", () => {
        const words = chat.replace(/<[^>]+>/g, "")
        expect(words).toContain("外部のサービス（Dify）です")
        expect(words).toContain("お客様のお名前・ご連絡先・物件の住所などの個人の情報は、書かないでください。")
        expect(chat).not.toContain("sessionStorage")
    })
    it("★「文で聞く」を押すまで、外のサービスとつながない", () => {
        expect(chat).toMatch(/const \[visit, setVisit\] = useState\(0\)/)
        expect(chat).toMatch(/\{visit > 0 && \(online \|\| connected\) && \(\s*<iframe key=\{visit\}/)
        expect(chat.match(/setVisit\(/g)?.length).toBe(1)
        expect(chat.match(/<iframe/g)?.length).toBe(1)
        // つなぐのは、「文で聞く」を押したときと、その面のまま開き直したときだけ
        expect(chat.match(/connect\(\)/g)?.length).toBe(2)
        expect(chat).toContain('onClick={() => { connect(); setView("ask") }}')
        expect(chat).toContain("if (asking) connect()\n")
    })
    it("つながらなかったときは、押し直すと読み直す。つながったあとは消さない", () => {
        expect(chat).toContain("if (!connected) setVisit((n) => n + 1)")
        expect(chat).toContain('event.source === frame.current?.contentWindow && event.data?.type === "dify-chatbot-iframe-ready"')
    })
    it("声の入力は使わないので、マイクを許さない", () => {
        expect(chat).toMatch(/allow="[^"]+"/)
        expect(chat).not.toContain("microphone")
    })
    it("待っている間と圏外のときに、次にすることを出す（チャットに重ねない）", () => {
        expect(chat).toContain("チャットを開いています…")
        expect(chat).toContain("閉じて、もう一度押してください。")
        expect(chat).toContain("電波が戻ると、使えます。")
        expect(chat).not.toContain("absolute")
    })
    it("プライバシーポリシーに、外のサービスのことを書いてある", () => {
        const privacy = read("src/app/privacy/page.tsx")
        expect(privacy).toContain("「困ったとき」の「文で聞く」では、LangGenius, Inc.（米国）のサービス「Dify」を使います。")
        expect(chat).toContain("文で聞く")
    })
    it("開く先は、外のサービスのチャットの画面", () => {
        expect(HELP_CHAT_URL).toMatch(/^https:\/\/udify\.app\/chatbot\/[A-Za-z0-9]+$/)
    })
})
