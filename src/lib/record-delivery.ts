import type { Recorded, Why } from "@/lib/report-check"
import { changedNames, deliveredSince, type ReportVersion } from "@/lib/report-version"

/** 自動で送り直す回数 */
export const RESEND_MAX = 2
/** 送り直す前に待つ長さ（前の分が、少し遅れて届くことがある） */
const RESEND_WAIT_MS = 1500

/** 1 回の納品。★送り直しても番号を変えない（同じ番号の納品は、DB が 2 回は記録しない） */
export type Attempt = {
    id: string
    /** 記録を送って、できたか分からないことがあった */
    unsure: boolean
    /** この納品の PDF を作ったときの中身 */
    shown: ReportVersion
}

export type DeliverOutcome =
    | { kind: "delivered" }
    /** 画面を開いたあとに直された・先に納品された */
    | { kind: "changed"; names: string[]; taken: boolean }
    | { kind: "refused"; message: string }
    /** 納品していないと、はっきり言える */
    | { kind: "stopped"; why: Why }
    /** できたか分からない */
    | { kind: "unknown"; why: Why }

/**
 * 納品を記録する。★送る前に毎回、いちばん新しい中身かと、自分の番号の記録がもう無いかを見る（2026-12-29）。
 *   以前は、返事だけが切れると「失敗」と出し、もう一度押すと番号を変えて 2 回目の納品になっていた。
 */
export async function recordDelivery(attempt: Attempt, type: string, io: {
    check: () => Promise<ReportVersion | Why>
    send: () => Promise<Recorded>
    /** できたか分からなくなった（画面を「確かめています」に替える） */
    onUnsure: () => void
    wait?: (ms: number) => Promise<void>
}): Promise<DeliverOutcome> {
    const wait = io.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    const stuck = (why: Why): DeliverOutcome => ({ kind: attempt.unsure ? "unknown" : "stopped", why })
    let last: Why = "network"
    for (let resent = 0; ; resent++) {
        const now = await io.check()
        if (typeof now === "string") return stuck(now)
        if (now.delivered.some((d) => d.id === attempt.id)) return { kind: "delivered" }
        const names = changedNames(attempt.shown, now)
        const taken = deliveredSince(attempt.shown, now, type)
        if (names.length > 0 || taken) return { kind: "changed", names, taken }
        if (resent > RESEND_MAX) return { kind: "unknown", why: last }

        const sent = await io.send()
        if (sent.kind === "ok") return { kind: "delivered" }
        if (sent.kind === "refused") return sent
        if (sent.kind === "auth") return stuck("auth")
        attempt.unsure = true
        last = sent.why
        io.onUnsure()
        await wait(RESEND_WAIT_MS)
    }
}
