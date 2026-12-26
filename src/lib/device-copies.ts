import { canForgetDraft, draftPayload, draftsToReview, parseDraftKey, sameJson, type StoredDraft } from "@/lib/draft-rules"
import { forgetSaved } from "@/lib/last-saved"
import { deleteDrafts, deletePhotos, listDrafts, listPhotoOwners, markDraftSynced } from "@/lib/local-draft"
import { getItiranInputPageTitle, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import { formTableToStep } from "@/lib/pdf-merge-config"
import type { createClient } from "@/lib/supabase/client"

/**
 * この端末に残っているもの（画面の写し・点検票の入力の控え・点検写真）を、数える・片付ける。
 *   ・画面の写しは public/sw.js、控えの決まりは src/lib/draft-rules.ts
 *   ・ログアウトの窓は src/components/logout-flow.tsx
 */
type Client = ReturnType<typeof createClient>

const PAGE_CACHE = /^mamoru-(pages-|infra-)/

/** 画面の写しを消す。★読み込み中の画面があとから書き込まれないよう、写しを作る部品（sw.js）に頼む */
export async function forgetPageCopies(timeoutMs = 2000): Promise<void> {
    try {
        const worker = (await navigator.serviceWorker?.getRegistration())?.active
        if (worker) {
            await new Promise<void>((resolve) => {
                const channel = new MessageChannel()
                const timer = setTimeout(resolve, timeoutMs)
                channel.port1.onmessage = () => { clearTimeout(timer); resolve() }
                worker.postMessage({ type: "forget-pages" }, [channel.port2])
            })
        }
        // ★返事が無くても（前の版の部品が動いている間など）、画面の側からも消す
        if ("caches" in window) {
            for (const name of await caches.keys()) if (PAGE_CACHE.test(name)) await caches.delete(name)
        }
    } catch {
        // 写しを使えない端末では、消すものも無い
    }
}

/** 保存済みの控えを消す（未送信のものは残す） */
export async function forgetSyncedDrafts(): Promise<void> {
    try {
        await deleteDrafts((await listDrafts()).filter((d) => d.record.syncedAt).map((d) => d.key))
    } catch {
        // 端末の保存先を使えないときは、控えも無い
    }
}

/**
 * 画面の写しと保存済みの控え（ログインの画面が出たとき）。
 * ★タブの中の覚え（src/lib/last-saved.ts）は残す。ログインの画面は、通信の失敗でも出ることがあり、
 *   そのまま「戻る」を押すと、保存する前の画面が出るため
 */
export async function forgetCopies(): Promise<void> {
    await Promise.all([forgetPageCopies(), forgetSyncedDrafts()])
}

/** ログアウトしたとき */
export async function forgetAll(): Promise<void> {
    forgetSaved()
    await forgetCopies()
}

/** 表ごとにまとめて、サーバーの中身を読む。complete … 全部の表を読めた（1 つでも失敗したら false） */
async function readServer(client: Client, drafts: readonly StoredDraft[]): Promise<{ found: Map<string, unknown>; complete: boolean }> {
    const idsByTable = new Map<string, Set<string>>()
    for (const d of drafts) {
        const k = parseDraftKey(d.key)
        // ★知っている点検票の表だけ（端末の名前をそのまま表の名前に使わない）
        if (!k || !formTableToStep(k.table)) continue
        idsByTable.set(k.table, (idsByTable.get(k.table) ?? new Set()).add(k.itiranId))
    }
    const found = new Map<string, unknown>()
    let complete = true
    await Promise.all([...idsByTable].map(async ([table, ids]) => {
        const { data, error } = await client.from(table).select("itiran_id, payload").in("itiran_id", [...ids])
        if (error) complete = false
        for (const row of (data ?? []) as { itiran_id: string; payload: unknown }[]) found.set(`${table}:${row.itiran_id}`, row.payload)
    }))
    return { found, complete }
}

/**
 * 未送信のはずの控えをサーバーと比べ、同じ中身がもう入っているものを片付ける。
 *   自分の控え → 「保存済み」の印を付ける（画面の写しと同じときに消える）／だれのものか分からない控え → 消す
 * @returns 全部をサーバーと比べられたか
 */
export async function reconcileDrafts(client: Client, owner: string | null): Promise<boolean> {
    const { mine, unknown } = draftsToReview(await listDrafts(), owner)
    if (mine.length + unknown.length === 0) return true
    const { found: server, complete } = await readServer(client, [...mine, ...unknown])
    const inServer = (d: StoredDraft) => {
        const k = parseDraftKey(d.key)
        const saved = k && server.get(`${k.table}:${k.itiranId}`)
        return Boolean(saved) && sameJson(draftPayload(d.record), saved)
    }
    for (const d of mine) if (inServer(d)) await markDraftSynced(d.key, d.record.payload)
    await deleteDrafts(unknown.filter(inServer).map((d) => d.key))
    return complete
}

/** 自分の、まだ送れていない点検票の控えが、この端末にあるか */
export async function hasMyUnsentForms(owner: string | null): Promise<boolean> {
    return draftsToReview(await listDrafts(), owner).mine.length > 0
}

/**
 * この点検の点検票のうち、自分がこの端末で書いて、まだ送れていないもの。
 * ★あとから別の端末などで新しく保存されたものは入れない（開いてもサーバーの中身が出て、書いたものは戻らない）。
 *   サーバーと比べられないとき（圏外）は入れる
 */
export async function myUnsentForms(client: Client, owner: string | null, itiranId: string): Promise<ItiranInputStepId[]> {
    const mine = draftsToReview(await listDrafts(), owner).mine.flatMap((d) => {
        const k = parseDraftKey(d.key)
        const step = k?.itiranId === itiranId ? formTableToStep(k.table) : null
        return k && step ? [{ step, table: k.table, savedAt: Date.parse(d.record.savedAt) }] : []
    })
    const kept = await Promise.all(mine.map(async (d) => {
        const { data } = await client.from(d.table).select("updated_at").eq("itiran_id", itiranId).maybeSingle()
        const at = (data as { updated_at?: string } | null)?.updated_at
        return at && Date.parse(at) >= d.savedAt ? null : d.step
    }))
    return kept.filter((step) => step !== null)
}

/** アプリを開いたときの片付け（期限の過ぎたもの・ほかの人の保存済みの控え） */
export async function sweepDrafts(owner: string | null, now = Date.now()): Promise<void> {
    await deleteDrafts((await listDrafts()).filter((d) => canForgetDraft(d.record, owner, now)).map((d) => d.key))
}

export type LeftoverGroup = { drafts: { key: string; label: string }[]; photos: string[] }
export type Leftovers = { mine: LeftoverGroup; unknown: LeftoverGroup }

const UNKNOWN_DRAFT_LABEL = "ほかの人の点検票か、いまは名前を確かめられない点検票"

function draftLabel(d: StoredDraft): string {
    const k = parseDraftKey(d.key)
    const step = k && formTableToStep(k.table)
    const building = String(draftPayload(d.record)?.form_name ?? "").trim()
    return [building || "建物名なし", step ? getItiranInputPageTitle(step) : "点検票"].join(" ／ ")
}

/**
 * ログアウトの前に、この端末にしか無いものを集める（ほかの人の分は入れない）。
 * ★だれのものか分からない控えは、この利用者が読める報告書のときだけ建物名を出す（共用の端末で、ほかの会社の建物名を見せない）
 */
export async function collectLeftovers(client: Client | null, owner: string | null): Promise<Leftovers> {
    const [drafts, photos] = await Promise.all([listDrafts(), listPhotoOwners()])
    const { mine, unknown } = draftsToReview(drafts, owner)

    const readable = new Set<string>()
    const ids = [...new Set(unknown.map((d) => parseDraftKey(d.key)?.itiranId).filter((id) => id != null))]
    if (client && ids.length > 0) {
        const { data } = await client.from("inspection_itiran").select("id").in("id", ids)
        for (const row of (data ?? []) as { id: string }[]) readable.add(row.id)
    }
    return {
        mine: {
            drafts: mine.map((d) => ({ key: d.key, label: draftLabel(d) })),
            photos: owner ? photos.filter((p) => p.owner === owner).map((p) => p.id) : [],
        },
        unknown: {
            drafts: unknown.map((d) => ({
                key: d.key,
                label: readable.has(parseDraftKey(d.key)?.itiranId ?? "") ? draftLabel(d) : UNKNOWN_DRAFT_LABEL,
            })),
            photos: photos.filter((p) => !p.owner).map((p) => p.id),
        },
    }
}

export const hasLeftovers = (l: Leftovers) =>
    [l.mine, l.unknown].some((g) => g.drafts.length > 0 || g.photos.length > 0)

export async function deleteLeftovers(target: { drafts: readonly string[]; photos: readonly string[] }): Promise<void> {
    await deleteDrafts(target.drafts)
    await deletePhotos(target.photos)
}
