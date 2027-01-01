import { describe, expect, it, vi } from "vitest"
import { HELP_CLOSED_WORDS, HELP_QUESTION_MAX, helpScreenOf, isHelpAskResponse, splitNames, splitPhrases, toHelpReply } from "@/lib/help-ask"
import { askHelp, buildHelpRequest, HELP_ASK_MAX_TOKENS, helpAskKey, type HelpClient } from "@/lib/help-ask-server"
import { SUPPORT_EMAIL, supportMailto } from "@/lib/support-contact"

const good = { lead: "消えません。", steps: ["「点検票の一覧」を開く"], note: "", ask: false }
const from = (message: object): HelpClient => ({ beta: { messages: { create: async () => message } } })
const args = { screen: "form" as const, question: "消える？", history: [] }

describe("AI の答えを、画面に出せる形にする", () => {
    it("そのまま使えるもの", () => expect(toHelpReply(good)).toEqual(good))
    it("★言い切りが無い・形が違うものは、答えとして使わない", () => {
        for (const v of [null, "消えません。", {}, { ...good, lead: "  " }, { ...good, lead: 1 }]) expect(toHelpReply(v)).toBeNull()
    })
    it("番号・太字の印・改行を外し、長すぎるものは切る", () => {
        expect(toHelpReply({ lead: "**書けます**\n。", steps: ["1. 開く", "② 待つ", "3）押す", "", 5, "4本を数える"], note: "a".repeat(300), ask: "true" })).toEqual({
            lead: "書けます 。", steps: ["開く", "待つ", "押す", "4本を数える"], note: "a".repeat(200), ask: false,
        })
        expect(toHelpReply({ ...good, steps: Array(9).fill("する") })?.steps).toHaveLength(5)
    })
    it("「」の中を切り出す", () => {
        expect(splitNames("下の「足す」を押す")).toEqual([{ text: "下の", name: false }, { text: "「足す」", name: true }, { text: "を押す", name: false }])
        expect(splitNames("閉じ忘れ「足す")).toEqual([{ text: "閉じ忘れ「足す", name: false }])
    })
    it("「、」「。」のあとで切る。「」の中では切らず、字を落とさない", () => {
        expect(splitPhrases("消えません。電波があれば、保存します")).toEqual(["消えません。", "電波があれば、", "保存します"])
        expect(splitPhrases("「点検票は全部、圏外でも書けます」と出るまで待つ。")).toEqual(["「点検票は全部、圏外でも書けます」と出るまで待つ。"])
        for (const s of ["", "、。あ", "閉じ忘れ「足す、押す。"]) expect(splitPhrases(s).join("")).toBe(s)
    })
    it("サーバーの返事の形を確かめる", () => {
        expect(isHelpAskResponse({ state: "done", reply: good })).toBe(true)
        expect(isHelpAskResponse({ state: "month" })).toBe(true)
        for (const v of [null, {}, { state: "done" }, { state: "ok" }, "<html>"]) expect(isHelpAskResponse(v)).toBe(false)
    })
})

describe("Claude に送る中身", () => {
    it("★送るのは、説明・画面の種類・聞いた文・それまでのやり取りだけ（ポリシーの「8.」と同じ）", () => {
        const req = buildHelpRequest({ ...args, history: [{ question: "写真は？", answer: good }] })
        expect(Object.keys(req).sort()).toEqual(["betas", "fallbacks", "max_tokens", "messages", "model", "output_config", "system"])
        expect(req.messages).toEqual([
            { role: "user", content: "写真は？" },
            { role: "assistant", content: JSON.stringify(good) },
            { role: "user", content: "（開いている画面: 点検票）\n消える？" },
        ])
    })
    it("★費用の上限を決めている数が、案のとおり（答えの長さ 1,500・聞く文 300 字）", () => {
        expect(HELP_ASK_MAX_TOKENS).toBe(1500)
        expect(buildHelpRequest(args).max_tokens).toBe(1500)
        expect(HELP_QUESTION_MAX).toBe(300)
        expect(buildHelpRequest(args).model).toBe("claude-sonnet-5-6")
    })
    it("★鍵は「文で聞く」だけのもの（銘板の鍵を使い回さない）", () => {
        expect(helpAskKey({ ANTHROPIC_API_KEY: "x" })).toBeNull()
        expect(helpAskKey({ HELP_ASK_ANTHROPIC_API_KEY: " y " })).toBe("y")
    })
})

describe("Claude の返事", () => {
    const usage = { input_tokens: 2500, output_tokens: 200 }
    it("答えと、使った量", async () => {
        const r = await askHelp(from({ stop_reason: "end_turn", usage, content: [{ type: "thinking" }, { type: "text", text: JSON.stringify(good) }] }), args)
        expect(r).toEqual({ reply: good, inputTokens: 2500, outputTokens: 200, costUsd: 0.007, error: null })
    })
    it("★断られた・途中で切れた・形が違うときは、答えにしない（費用は数える）", async () => {
        for (const m of [
            { stop_reason: "refusal", content: [] },
            { stop_reason: "max_tokens", content: [{ type: "text", text: '{"lead":"途中' }] },
            { stop_reason: "schema_enforcement_failed", content: [{ type: "text", text: JSON.stringify(good) }] },
            { stop_reason: "end_turn", content: [{ type: "text", text: "ただの文" }] },
            { stop_reason: "end_turn", content: [] },
        ]) {
            const r = await askHelp(from({ ...m, usage }), args)
            expect(r.reply, m.stop_reason).toBeNull()
            expect(r.costUsd).toBe(0.007)
            expect(r.error).toBeTruthy()
        }
    })
    it("★つながらなくても投げない。記録に、鍵も質問も出さない", async () => {
        const create = vi.fn(async () => { throw Object.assign(new Error("bad key sk-secret 消える？"), { name: "AuthenticationError", status: 401 }) })
        const r = await askHelp({ beta: { messages: { create } } }, args)
        expect(r).toEqual({ reply: null, inputTokens: 0, outputTokens: 0, costUsd: 0, error: "AuthenticationError 401" })
    })
})

describe("開いている画面の種類", () => {
    it.each([
        ["/tool", "home"], ["/properties", "property"], ["/properties/p1/floor-plans", "property"],
        ["/inspection/new", "summary"], ["/inspection/s1/edit", "summary"], ["/inspection/s1", "other"],
        ["/inspection/s1/itiran", "inspector"], ["/inspection/s1/itiran/i1/edit", "inspector"], ["/inspection/s1/itiran/i1", "list"],
        ["/inspection/s1/itiran/i1/", "list"], ["/inspection/s1/itiran/i1/shokaki", "form"], ["/inspection/s1/itiran/i1/output", "output"],
        ["/company", "other"], ["/properties-x", "other"],
    ])("%s → %s", (path, want) => expect(helpScreenOf(path)).toBe(want))
})

describe("聞けないとき・運営に聞く", () => {
    it("★いつまた聞けるかを言う（今日の上限と今月の上限を取り違えない）", () => {
        expect(HELP_CLOSED_WORDS.day.lines.join("")).toContain("明日、また聞けます。")
        for (const k of ["month", "total"] as const) {
            expect(HELP_CLOSED_WORDS[k].title).toContain("今月")
            expect(HELP_CLOSED_WORDS[k].lines.join("")).toContain("来月、また聞けます。")
            expect(HELP_CLOSED_WORDS[k].lines.join("")).not.toContain("明日")
        }
    })
    it("メールの書きかけ", () => {
        expect(supportMailto("件名 & 1", "本文\n2行め")).toBe(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("件名 & 1")}&body=${encodeURIComponent("本文\n2行め")}`)
        expect(supportMailto("a")).toBe(`mailto:${SUPPORT_EMAIL}?subject=a`)
    })
})
