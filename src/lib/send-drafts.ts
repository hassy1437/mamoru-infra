import { draftKey, draftPayload, isUnsentWithBase, parseDraftKey, toTime, type DraftBody, type StoredDraft } from "@/lib/draft-rules"
import { DraftSaver, type DraftServer, type DraftStore } from "@/lib/draft-saver"
import { formsChanged } from "@/lib/last-saved"
import { formTableToStep } from "@/lib/pdf-merge-config"
import { isSending } from "@/lib/send-lane"

/**
 * 端末に残っている、まだ送れていない点検票を、まとめて送る（2026-12-28）。
 * ★以前は、書いた点検票をもう一度開かないと送られなかった。地下で何枚か書いて上がると、最後の 1 枚しか届かない。
 *
 *   ・1 枚ずつ、点検票を開いたときと同じ決まり（src/lib/draft-saver.ts）で送る。ほかの人の分とぶつかったら、止めて選んでもらう
 *   ・送るのは、いまの利用者が書いた分だけ。いま開いている点検票は、その画面に任せる。ログアウトの途中は送らない
 *   ・いつ送るかは src/components/device-copies-keeper.tsx、押したときと知らせは src/hooks/use-send-drafts.ts
 */
export type DraftPorts = {
    list: () => Promise<StoredDraft[]>
    store: DraftStore
    serverOf: (table: string, itiranId: string, owner: string | null) => DraftServer
    /** このタブの名前 */
    tab: string
    /** いまログインしている人（いなければ null） */
    signedIn: () => string | null
}
export type SendReport = {
    sent: number
    /** 電波が届かず、途中でやめた */
    cut: boolean
    /** サーバーに断られた（最後のわけ） */
    refused: { message: string } | null
    /** 書いている途中かもしれず、飛ばしたものがある（STILL_WRITING_MS のあとに、もう一度） */
    later: boolean
}
/** asked … 本人が「送る」を押した／arrived … 開いた・電波が戻った／soon … 飛ばしたものを、少し待ってから／waiting … 間をおいて試す（★画面の表示を変えない。弱い電波で、ボタンが入れ替わり続ける） */
export type SendReason = "asked" | "arrived" | "soon" | "waiting"

/** ★待っても送れないもの（消された報告書など）を、画面を開いている間ずっと送り続けない。押したとき・開いたとき・電波が戻ったときは、また試す */
const GIVE_UP_AFTER = 3
/** ★別のタブで書いている途中のものは、そのタブに任せる（途中の中身を送ると、そのタブで「ほかの人も書いた」と出てしまう）。圏外で画面を移ったときも、前の画面は別のタブに見える */
export const STILL_WRITING_MS = 10_000
const LANE_CHECK_MS = 200

const refusals = new Map<string, number>()
const openForms = new Set<string>()
let held = 0
let running: Promise<SendReport> | null = null

// ---- 画面へ知らせる ----
export type Sending = "no" | "quiet" | "shown"
let sending: Sending = "no"
let lastSent = -Infinity
const listeners = new Set<() => void>()

/** まとめて送っている途中か。shown … 画面にも出す */
export const sendingNow = (): Sending => sending
/** このタブで、まとめて送り終えた時刻（performance.now。まだなら -Infinity） */
export const lastSentAt = (): number => lastSent
export function onSendingChanged(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}
function setSending(next: Sending) {
    if (sending === next) return
    sending = next
    listeners.forEach((listener) => listener())
}

// ---- 送らないとき ----
/** 点検票を開いている間。@returns 閉じたとき */
export function holdForm(key: string): () => void {
    openForms.add(key)
    return () => { openForms.delete(key) }
}
/**
 * 送るのを止める（ログアウトを始めてから、終わる・やめる・失敗するまで）。@returns また送れるようにする
 * ★「消す」と選んでいる間に送ってしまわないように
 */
export function holdSending(): () => void {
    held += 1
    let released = false
    return () => {
        if (!released) held -= 1
        released = true
    }
}
/** 途中の 1 枚が終わるのを待つ */
export const sendingEnded = async (): Promise<void> => { await running?.catch(() => {}) }

/** @returns 送っている途中なら、その結果。★本人が押したのに、自動の分が「少し待つ」と飛ばしていたら、続けて送る（押しても何も起きなかった） */
export function sendDrafts(ports: DraftPorts, owner: string, reason: SendReason): Promise<SendReport> {
    if (reason === "asked" || reason === "arrived") refusals.clear()
    if (reason !== "waiting" && sending === "quiet") setSending("shown")
    if (reason === "asked" && running) return running.then((report) => (report.later ? sendDrafts(ports, owner, "asked") : report))
    running ??= sendAll(ports, owner, reason).then((report) => {
        if (report.sent > 0) lastSent = performance.now()
        return report
    }).finally(() => {
        running = null
        if (sending === "no") return
        setSending("no")
        formsChanged()
    })
    return running
}

async function sendAll({ list, store, serverOf, tab, signedIn }: DraftPorts, owner: string, reason: SendReason): Promise<SendReport> {
    const report: SendReport = { sent: 0, cut: false, refused: null, later: false }
    if (held > 0) return report
    if (signedIn() !== owner) return { ...report, refused: { message: "invalid session token: not signed in" } }

    const waiting = (await list().catch(() => [])).flatMap(({ key, record }) => {
        const k = parseDraftKey(key)
        if (!k || key !== draftKey(k.table, k.itiranId, owner) || !formTableToStep(k.table)) return []
        if (!draftPayload(record) || !isUnsentWithBase(record) || record.base?.clash || openForms.has(key)) return []
        if ((refusals.get(key) ?? 0) >= GIVE_UP_AFTER) return []
        if (reason !== "asked" && record.tab !== tab && Math.abs(Date.now() - toTime(record.savedAt)) < STILL_WRITING_MS) {
            report.later = true
            return []
        }
        return [{ key, table: k.table, itiranId: k.itiranId, body: record.payload as DraftBody }]
    })
    if (waiting.length === 0) return report

    setSending(reason === "waiting" ? "quiet" : "shown")
    for (const { key, table, itiranId, body } of waiting) {
        // ★閉じたばかりの点検票が、自分で送っている途中のことがある
        while (isSending(key)) await new Promise((resolve) => setTimeout(resolve, LANE_CHECK_MS))
        const saver = new DraftSaver<Record<string, unknown>>(
            { table, itiranId, soukatsuId: body.soukatsu_id, propertyId: body.property_id, owner, savedPayload: null, savedUpdatedAt: null },
            {},
            // ★だれのものか分からない控えは、送らない
            { ...store, load: async (name) => (name === key ? store.load(name) : null) },
            serverOf(table, itiranId, owner),
        )
        // いまの控えを読み直す（待っている間に、送れた・消した・書き足したことがある）
        const found = await saver.findNewer()
        if (held > 0) break
        if (!found?.unsent || openForms.has(key)) continue
        const result = await saver.save(found.payload, { byUser: false })
        if (result.where === "server") {
            report.sent += 1
            refusals.delete(key)
        } else if (result.where === "failed" && result.error) {
            report.refused = result.error
            refusals.set(key, (refusals.get(key) ?? 0) + 1)
        } else if (result.where === "device" || result.where === "failed") {
            report.cut = true
            break
        }
    }
    return report
}
