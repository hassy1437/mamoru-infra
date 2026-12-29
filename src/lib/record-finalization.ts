import type { Recorded, Why } from "@/lib/report-check"
import { changedNames, finalizedSince, type ReportVersion } from "@/lib/report-version"

/** 確定の記録を探すときに、毎回その前に待つ長さ（返事だけが切れて、あとから届くことがある） */
export const LOOK_WAITS_MS = [2000, 4000, 6000]

export type FinalizeOutcome =
    | { kind: "finalized" }
    /** 画面を開いたあとに直された・先に確定された */
    | { kind: "changed"; names: string[]; taken: boolean }
    | { kind: "refused"; message: string }
    /** 確定していないと、はっきり言える */
    | { kind: "stopped"; why: Why }
    /** 何度か見たが、確定の記録が無い */
    | { kind: "missing" }
    /** できたか分からない。before … 送る前にあった確定（増えたかを見る） */
    | { kind: "unknown"; why: Why; before: string[] }

type Io = {
    check: () => Promise<ReportVersion | Why>
    wait?: (ms: number) => Promise<void>
}

/** いまの中身と、画面の中身が同じか。同じなら、いま効いている確定の番号を返す */
export async function readyToFinalize(shown: ReportVersion, check: Io["check"]): Promise<string[] | Extract<FinalizeOutcome, { kind: "changed" | "stopped" }>> {
    const now = await check()
    if (typeof now === "string") return { kind: "stopped", why: now }
    // ★確定の記録が読めないと、先に確定されたかも、あとで増えたかも分からない
    if (!now.finalized) return { kind: "stopped", why: "server" }
    const names = changedNames(shown, now)
    const taken = finalizedSince(shown, now)
    return names.length > 0 || taken ? { kind: "changed", names, taken } : now.finalized
}

/**
 * 確定を記録する（2026-12-29）。
 * ★確定には納品のような番号が無く、送り直すと 2 回目の確定になる。返事が切れても自動では送り直さず、記録が増えたかを見る
 */
export async function recordFinalization(shown: ReportVersion, io: Io & { send: () => Promise<Recorded>; onUnsure: () => void }): Promise<FinalizeOutcome> {
    const before = await readyToFinalize(shown, io.check)
    if (!Array.isArray(before)) return before
    const sent = await io.send()
    if (sent.kind === "ok") return { kind: "finalized" }
    if (sent.kind === "refused") return sent
    if (sent.kind === "auth") return { kind: "stopped", why: "auth" }
    io.onUnsure()
    return lookForFinalization(before, io)
}

/** 確定の記録が増えたかを見る（「もう一度確かめる」もここから） */
export async function lookForFinalization(before: string[], io: Io): Promise<FinalizeOutcome> {
    const wait = io.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    let failed: Why | null = null
    for (const ms of LOOK_WAITS_MS) {
        await wait(ms)
        const now = await io.check()
        failed = typeof now === "string" ? now : now.finalized ? null : "server"
        if (failed === "auth") break
        if (typeof now !== "string" && now.finalized?.some((id) => !before.includes(id))) return { kind: "finalized" }
    }
    return failed ? { kind: "unknown", why: failed, before } : { kind: "missing" }
}
