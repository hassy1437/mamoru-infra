import type { PdfFailed } from "@/lib/build-merged-report"
import type { Why } from "@/lib/report-check"

/** ★短く、することだけ。使う人は機械に疎い（わからないと、そこでやめてしまう） */
export const AGAIN: Record<Why, string> = {
    network: "電波の届く所で、もう一度押してください。",
    server: "少し待ってから、もう一度押してください。続くときは、お問い合わせください。",
    auth: "ログインし直してから、もう一度お試しください。",
}

/** できたか分からないとき（「もう一度確かめる」の上に出す） */
export const CHECK_AGAIN: Record<Why, string> = {
    network: "電波の届く所で、下のボタンを押してください。",
    server: "少し待ってから、下のボタンを押してください。続くときは、お問い合わせください。",
    auth: "ログインし直すと、ここで確かめられます。",
}

/** 名前を並べる長さ */
const NAMES_SHOWN = 3

/** 作れなかった PDF の名前と、次にすること。all … 1 枚も作れなかった */
export function pdfFailedWords(failures: readonly PdfFailed[], all = false): { why: Why | "fit"; text: string } {
    // ★わけが混ざったら、押し直しても直らないほうを言う
    const why = (["auth", "fit", "server", "network"] as const).find((w) => failures.some((f) => f.why === w)) ?? "network"
    if (all && why === "network") return { why, text: AGAIN.network }
    const names = failures.map((f) => f.name)
    const which = all ? "" : `${names.slice(0, NAMES_SHOWN).join("・")}${names.length > NAMES_SHOWN ? ` ほか ${names.length - NAMES_SHOWN} 枚` : ""}の `
    const next = {
        auth: AGAIN.auth,
        fit: "文字が長すぎて、枠に入りません。長い項目を短くしてください。",
        server: "入力の間違いではありません。続くときは、お問い合わせください。",
        network: AGAIN.network,
    }[why]
    return { why, text: `${which}PDF を作れませんでした。${next}` }
}
