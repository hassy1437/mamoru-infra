/**
 * 「困ったとき」の「文で聞く」で、画面とサーバーの両方が使う形（2027-01-01）。
 *   画面: src/components/help-ask.tsx ／ サーバー: src/app/api/help/ask/route.ts ／ 回数の上限と記録: DB の inspection.help_ask_*
 */

/** 書ける長さ。★DB の決まり（help_ask_begin）と同じ */
export const HELP_QUESTION_MAX = 300

/** 答え。lead … 言い切り／steps … することを順番に／note … 添える 1 文／ask … 「運営に聞く」を出す */
export type HelpReply = { lead: string; steps: string[]; note: string; ask: boolean }

/** 聞けないわけ。off … 使えない／day・month … 本人の上限／total … 全員の上限 */
export type HelpClosed = "off" | "day" | "month" | "total"
export type HelpGate = "ok" | HelpClosed

export type HelpAskResponse =
    | { state: "done"; reply: HelpReply }
    /** 答えを作れなかった。refunded … 本人の回数に数えなかった */
    | { state: "failed"; refunded: boolean }
    /** 同じ番号の答えを、いま作っている */
    | { state: "wait" }
    /** 同じ番号は、もう使えない（新しい番号で聞き直す） */
    | { state: "stale" }
    | { state: "login" }
    | { state: HelpClosed }

const STATES: readonly string[] = ["done", "failed", "wait", "stale", "login", "off", "day", "month", "total"]
export const isHelpAskResponse = (v: unknown): v is HelpAskResponse => {
    const r = v as { state?: unknown; reply?: unknown } | null
    return typeof r?.state === "string" && STATES.includes(r.state) && (r.state !== "done" || toHelpReply(r.reply) !== null)
}
export const isHelpGate = (v: unknown): v is HelpGate => v === "ok" || v === "off" || v === "day" || v === "month" || v === "total"

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\*\*/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "")

/** AI の答えを、画面に出せる形にする。言い切りが無ければ、答えとして使わない */
export function toHelpReply(v: unknown): HelpReply | null {
    const r = v as Partial<Record<keyof HelpReply, unknown>> | null
    if (typeof r !== "object" || r === null) return null
    const lead = line(r.lead, 120)
    if (!lead) return null
    const steps = (Array.isArray(r.steps) ? r.steps : []).map((s) => line(s, 200).replace(/^(\d+|[①-⑨])[.．)）、\s]\s*/, "")).filter(Boolean).slice(0, 5)
    return { lead, steps, note: line(r.note, 200), ask: r.ask === true }
}

/** 「」で囲んだ所（ボタンや画面の名前）で切る */
export const splitNames = (text: string): { text: string; name: boolean }[] =>
    text.split(/(「[^」]+」)/).filter(Boolean).map((part) => ({ text: part, name: part.startsWith("「") && part.endsWith("」") }))

/** 「、」「。」のあとで切る（「」の中では切らない）。★大きい字や短い注意が、言葉の途中で折れないように */
export const splitPhrases = (text: string): string[] => text.match(/(?:「[^」]*」|[^、。])+[、。]*|[、。]+/g) ?? []

/** 聞けないときの言葉 */
export const HELP_CLOSED_WORDS: Record<HelpClosed, { title: string; lines: string[] }> = {
    off: { title: "いまは、文で聞けません。", lines: [] },
    day: { title: "今日は、ここまでです。", lines: ["文で聞けるのは、1 日 20 回までです。", "明日、また聞けます。"] },
    month: { title: "今月は、ここまでです。", lines: ["文で聞けるのは、1 か月 100 回までです。", "来月、また聞けます。"] },
    total: { title: "今月は、ここまでです。", lines: ["みなさんで使える回数が、いっぱいになりました。", "来月、また聞けます。"] },
}

/**
 * 開いている画面の種類（AI に渡す・記録に残す）。★物件や点検の番号は入れない
 *   ★足すときは、DB の決まり（private.help_questions の screen と inspection.help_ask_begin）と、マモルマッチの運営の画面にも足す
 *   右の言葉は、AI に渡すときの呼び名（src/lib/help-manual.ts の説明と同じ字）
 */
export const HELP_SCREENS = {
    home: "ホーム",
    property: "物件の画面",
    summary: "総括表",
    inspector: "点検者一覧表",
    list: "点検票の一覧",
    form: "点検票",
    output: "結果出力",
    other: "そのほかの画面",
} as const
export type HelpScreen = keyof typeof HELP_SCREENS

export function helpScreenOf(pathname: string): HelpScreen {
    const p = pathname.replace(/\/$/, "")
    if (p === "/tool") return "home"
    if (/^\/properties(\/|$)/.test(p)) return "property"
    const itiran = p.match(/^\/inspection\/[^/]+\/itiran(?:\/([^/]+)(?:\/([^/]+))?)?$/)
    if (itiran) {
        const [, id, leaf] = itiran
        if (!id || leaf === "edit") return "inspector"
        return !leaf ? "list" : leaf === "output" ? "output" : "form"
    }
    if (/^\/inspection\/(new|[^/]+\/edit)$/.test(p)) return "summary"
    return "other"
}
export const isHelpScreen = (v: unknown): v is HelpScreen => typeof v === "string" && Object.hasOwn(HELP_SCREENS, v)
