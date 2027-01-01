/**
 * 「文で聞く」の答えを Claude に作らせる（2027-01-01）。★サーバーだけで使う（鍵を読む）。
 *
 * ★鍵は「文で聞く」だけのもの（HELP_ASK_ANTHROPIC_API_KEY）。銘板の読み取りの鍵を使い回さない:
 *   月の費用の上限を別々にかけ、片方が上限に当たっても、もう片方が止まらないようにするため。
 * ★道具は渡さない（アプリの中身を見ることも、変えることもできない）。
 */
import Anthropic from "@anthropic-ai/sdk"
import { HELP_SCREENS, toHelpReply, type HelpReply, type HelpScreen } from "./help-ask.ts"
import { HELP_MANUAL } from "./help-manual.ts"

export const HELP_ASK_MODEL = "claude-sonnet-5-6"
/** 米ドル／100 万トークン（platform.claude.com の料金のページ・2027-01-01 に読んだ） */
export const HELP_ASK_USD = { in: 2, out: 10 }
/** ★答えの長さの上限（考える分を含む）。費用の上限はこの数で決まる */
export const HELP_ASK_MAX_TOKENS = 1500
/** 1 回の待ち時間。★やり直し 1 回と合わせて、口の 60 秒に収める */
export const HELP_ASK_TIMEOUT_MS = 25_000

const REPLY_SHAPE = {
    type: "object",
    properties: {
        lead: { type: "string" },
        steps: { type: "array", items: { type: "string" } },
        note: { type: "string" },
        ask: { type: "boolean" },
    },
    required: ["lead", "steps", "note", "ask"],
    additionalProperties: false,
} as const

export type HelpTurn = { question: string; answer: HelpReply }

export function helpAskKey(env: Record<string, string | undefined>): string | null {
    return (env.HELP_ASK_ANTHROPIC_API_KEY ?? "").trim() || null
}

/** 送る中身。★利用者の名前・メール・点検の中身は入れない（プライバシーポリシーの「8.」） */
export function buildHelpRequest(args: { screen: HelpScreen; question: string; history: readonly HelpTurn[] }) {
    return {
        model: HELP_ASK_MODEL,
        max_tokens: HELP_ASK_MAX_TOKENS,
        system: HELP_MANUAL,
        output_config: { effort: "low" as const, format: { type: "json_schema" as const, schema: REPLY_SHAPE } },
        // ★安全の仕組みが断ったときは、代わりのモデルに答え直させる（どのモデルにするかは Anthropic が決める）
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default" as const,
        messages: [
            ...args.history.flatMap((t) => [
                { role: "user" as const, content: t.question },
                { role: "assistant" as const, content: JSON.stringify(t.answer) },
            ]),
            { role: "user" as const, content: `（開いている画面: ${HELP_SCREENS[args.screen]}）\n${args.question}` },
        ],
    }
}

type HelpMessage = {
    content?: readonly { type: string; text?: string }[]
    stop_reason?: string | null
    usage?: { input_tokens?: number | null; output_tokens?: number | null } | null
}
export type HelpClient = { beta: { messages: { create(req: ReturnType<typeof buildHelpRequest>): Promise<HelpMessage> } } }

export const helpClient = (apiKey: string): HelpClient =>
    new Anthropic({ apiKey, timeout: HELP_ASK_TIMEOUT_MS, maxRetries: 1 }) as unknown as HelpClient

export type HelpResult = { reply: HelpReply | null; inputTokens: number; outputTokens: number; costUsd: number; error: string | null }

/** ★投げない。答えとして使えないときは reply が null */
export async function askHelp(client: HelpClient, args: Parameters<typeof buildHelpRequest>[0]): Promise<HelpResult> {
    let res: HelpMessage
    try {
        res = await client.beta.messages.create(buildHelpRequest(args))
    } catch (e) {
        // ★文には鍵も質問も入れない（種類と番号だけ）
        const err = e as { status?: number; name?: string } | null
        return { reply: null, inputTokens: 0, outputTokens: 0, costUsd: 0, error: `${err?.name ?? "Error"} ${err?.status ?? ""}`.trim() }
    }
    const inputTokens = res.usage?.input_tokens ?? 0
    const outputTokens = res.usage?.output_tokens ?? 0
    const used = { inputTokens, outputTokens, costUsd: (inputTokens * HELP_ASK_USD.in + outputTokens * HELP_ASK_USD.out) / 1_000_000 }
    // ★断られた・途中で切れた・形が合わなかった答えは、使わない
    if (res.stop_reason !== "end_turn") return { reply: null, ...used, error: `stop: ${res.stop_reason ?? "?"}` }
    const text = (res.content ?? []).filter((b) => b.type === "text").at(-1)?.text ?? ""
    let parsed: unknown = null
    try {
        parsed = JSON.parse(text)
    } catch {
        return { reply: null, ...used, error: "JSON でない" }
    }
    const reply = toHelpReply(parsed)
    return { reply, ...used, error: reply ? null : "言い切りが無い" }
}
