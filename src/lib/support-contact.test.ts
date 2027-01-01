import { spawnSync } from "node:child_process"
import { createElement, type ComponentType } from "react"
import { renderToString } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { supportEmail, supportMailto } from "@/lib/support-contact"

const at = vi.hoisted(() => ({ path: "/login" }))
vi.mock("next/navigation", () => ({ usePathname: () => at.path }))

/** ★アドレスの字はここにも書かない（公開のリポジトリ） */
const [name, domain] = supportEmail().split("@")

describe("運営への問い合わせ先", () => {
    it("番号の並びから、正しい形のアドレスに戻る", () => expect(supportEmail()).toMatch(/^[a-z]+@[a-z]+(-[a-z]+)+\.jp$/))
    it("メールの書きかけ", () => {
        expect(supportMailto("件名 & 1", "本文\n2行め")).toBe(`mailto:${supportEmail()}?subject=${encodeURIComponent("件名 & 1")}&body=${encodeURIComponent("本文\n2行め")}`)
        expect(supportMailto("a")).toBe(`mailto:${supportEmail()}?subject=a`)
    })
})

describe("★アドレスを、機械が集められる形で出さない", () => {
    beforeEach(() => { at.path = "/login" })
    /** サーバーが返すページと同じ描き方 */
    const html = async (from: () => Promise<{ default: ComponentType }>) => renderToString(createElement((await from()).default))
    const clean = (page: string) => {
        expect(page).not.toContain(domain)
        expect(page).not.toContain(`${name}@`)
        expect(page).not.toContain("mailto:")
    }

    it.each(["/login", "/signup", "/tool"])("「困ったとき」の窓（%s）", async (path) => {
        at.path = path
        const page = await html(() => import("@/components/help-chat"))
        expect(page).toContain("困ったとき")
        clean(page)
    })
    it("お問い合わせの画面", async () => {
        const page = await html(() => import("@/app/contact/page"))
        expect(page).toContain("お問い合わせ")
        clean(page)
    })
    it("「運営に聞く」のボタン", async () => {
        const { AskOperator } = await import("@/components/help-ask")
        const page = renderToString(createElement(AskOperator))
        expect(page).toContain("運営に聞く")
        expect(page).toContain('href="/contact"')
        clean(page)
    })
    it("リポジトリのどのファイルにも、つながった字で書いていない", () => {
        const grep = (word: string) => spawnSync("git", ["grep", "-lIF", "--untracked", "-e", word], { encoding: "utf8" })
        // ★探せていることを先に見る（git が無いときなどに、素通りさせない）
        expect(grep("SUPPORT_EMAIL_CODE").stdout).toContain("src/lib/support-contact.ts")
        expect(grep(supportEmail())).toMatchObject({ status: 1, stdout: "" })
    })
})
