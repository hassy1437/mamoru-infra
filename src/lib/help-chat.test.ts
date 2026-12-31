import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { HELP_CHAT_URL } from "@/lib/help-chat"

/**
 * 「困ったとき」（2026-12-31）。右下に浮く丸いボタンをやめて、画面の上の帯から開く。
 * ★部品を描かずにソースで見る（このリポジトリのテストは node で回す）。コメントの中の言葉は数えない。
 */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
const read = (p: string) => strip(readFileSync(join(process.cwd(), p), "utf8"))
const sources = readdirSync(join(process.cwd(), "src"), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => ({ file: f, src: read(join("src", f)) }))
const chat = read("src/components/help-chat.tsx")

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
    it("押すボタンは画面の上の帯に 1 つだけ・浮かせない・高さは 48px", () => {
        expect(read("src/components/app-header.tsx")).toContain("<HelpChat />")
        expect(sources.filter(({ src }) => src.includes("<HelpChat")).length).toBe(1)
        const button = chat.slice(chat.indexOf("<button"), chat.indexOf("<dialog"))
        expect(button).toContain("onClick={open}")
        expect(button).toContain("困ったとき")
        expect(button).toContain("h-12")
        expect(button).not.toMatch(/\bfixed\b|\bsticky\b|\banimate-/)
    })
})

describe("チャットの窓", () => {
    it("★個人の情報を書かないように、いつも出しておく（閉じる × を付けない）", () => {
        const words = chat.replace(/<[^>]+>/g, "")
        expect(words).toContain("お客様のお名前・ご連絡先・物件の住所などの個人の情報は、書かないでください。")
        expect(words).toContain("外部のサービス（Dify）です")
        expect(chat).not.toContain("sessionStorage")
    })
    it("★押すまで、外のサービスとつながない", () => {
        expect(chat).toMatch(/const \[visit, setVisit\] = useState\(0\)/)
        expect(chat).toMatch(/\{visit > 0 && \(online \|\| connected\) && \(\s*<iframe key=\{visit\}/)
        expect(chat.match(/setVisit\(/g)?.length).toBe(1)
        expect(chat.match(/<iframe/g)?.length).toBe(1)
    })
    it("つながらなかったときは、押し直すと読み直す。つながったあとは消さない", () => {
        expect(chat).toContain("if (!connected) setVisit((n) => n + 1)\n")
        expect(chat).toContain('event.source === frame.current?.contentWindow && event.data?.type === "dify-chatbot-iframe-ready"')
    })
    it("待っている間と圏外のときに、次にすることを出す（チャットに重ねない）", () => {
        expect(chat).toContain("チャットを開いています…")
        expect(chat).toContain("閉じて、もう一度押してください。")
        expect(chat).toContain("電波が戻ると、使えます。")
        expect(chat).not.toContain("absolute")
    })
    it("開く先は、外のサービスのチャットの画面", () => {
        expect(HELP_CHAT_URL).toMatch(/^https:\/\/udify\.app\/chatbot\/[A-Za-z0-9]+$/)
    })
})
