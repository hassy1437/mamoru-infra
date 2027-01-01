import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { HELP_QUESTION_MAX, isHelpGate, isHelpScreen, toHelpReply, type HelpAskResponse, type HelpGate } from "@/lib/help-ask"
import { askHelp, helpAskKey, helpClient, type HelpTurn } from "@/lib/help-ask-server"

/**
 * 「困ったとき」の「文で聞く」（2027-01-01）。
 *   GET  … いま聞けるか（窓を開いたときに見る）
 *   POST … 1 つ聞く。枠を取る（DB）→ Claude → 答えを残す（DB）→ 返す
 * ★上限・動かし方・前のやり取りは、全部 DB が決める。ここでは数えない
 * ★質問の番号（id）は端末が作る。電波が切れて同じ番号でもう一度来たら、DB が残した答えを返す（枠も費用も使わない）
 */
export const maxDuration = 60

const NO_STORE = { headers: { "Cache-Control": "no-store" } }
const reply = (body: HelpAskResponse, status = 200) => NextResponse.json(body, { status, ...NO_STORE })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET() {
    let gate: HelpGate = "off"
    if (helpAskKey(process.env)) {
        const supabase = await createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (user) {
            const { data } = await supabase.rpc("help_ask_status")
            if (isHelpGate(data)) gate = data
        }
    }
    return NextResponse.json({ gate }, NO_STORE)
}

export async function POST(req: Request) {
    const apiKey = helpAskKey(process.env)
    if (!apiKey) return reply({ state: "off" })
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return reply({ state: "login" }, 401)

    const body = (await req.json().catch(() => null)) as Partial<Record<"id" | "thread" | "screen" | "question", unknown>> | null
    const { id, thread, screen, question } = body ?? {}
    if (typeof id !== "string" || !UUID.test(id) || typeof thread !== "string" || !UUID.test(thread) || !isHelpScreen(screen)
        || typeof question !== "string" || !question.trim() || question.length > HELP_QUESTION_MAX) {
        return reply({ state: "failed", refunded: true }, 400)
    }

    const { data: begun, error } = await supabase.rpc("help_ask_begin", { p_id: id, p_thread: thread, p_screen: screen, p_question: question })
    const b = begun as { state?: string; answer?: unknown; history?: { question: string; answer: unknown }[] } | null
    if (error || !b?.state) {
        console.error("[help/ask] 枠を取れない:", error?.code ?? "-")
        return reply({ state: "failed", refunded: true }, 500)
    }
    if (b.state === "done") {
        const kept = toHelpReply(b.answer)
        return kept ? reply({ state: "done", reply: kept }) : reply({ state: "stale" })
    }
    if (b.state === "wait" || b.state === "stale") return reply({ state: b.state })
    if (b.state !== "ok") return reply({ state: isHelpGate(b.state) && b.state !== "ok" ? b.state : "off" })

    const history = (b.history ?? []).flatMap((h): HelpTurn[] => {
        const answer = toHelpReply(h.answer)
        return answer ? [{ question: h.question, answer }] : []
    })
    const result = await askHelp(helpClient(apiKey), { screen, question: question.trim(), history })
    if (result.error) console.error("[help/ask] 答えを作れない:", result.error)
    const { data: refunded, error: saveError } = await supabase.rpc("help_ask_finish", {
        p_id: id, p_answer: result.reply, p_input: result.inputTokens, p_output: result.outputTokens, p_cost_usd: result.costUsd,
    })
    if (saveError) console.error("[help/ask] 答えを残せない:", saveError.code ?? "-")
    return result.reply ? reply({ state: "done", reply: result.reply }) : reply({ state: "failed", refunded: refunded === true })
}
