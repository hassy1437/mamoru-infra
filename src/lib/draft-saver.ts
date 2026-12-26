import {
    draftKey,
    draftPayload,
    isOutdatedDraft,
    pickDraftToRestore,
    sameJson,
    type DraftBody,
    type DraftRecord,
} from "@/lib/draft-rules"
import { isUnreachable } from "@/lib/error-messages"
import { lastSavedOf, rememberSaved } from "@/lib/last-saved"

/**
 * 1 つの点検票の保存（この端末 → サーバー）と、控えから戻すところ。画面の側は src/hooks/use-form-draft.ts。
 * ★端末の保存先とサーバーは外から渡す（動きは src/lib/draft-saver.test.ts が見張る）
 *
 * ■ save の返す値
 *   server … サーバーに入った
 *   device … 圏外か電波が弱くて届かなかったので、この端末にだけ残した
 *   none   … 何も直していないので、送らなかった（圏外・サーバーのほうが新しい）
 *   failed … どちらにも残せなかった、またはサーバーが断った（error にその理由。圏外で端末にも残せなければ error は null）
 */
export type SaveResult =
    | { where: "server" | "device" | "none" }
    | { where: "failed"; error: { message: string } | null }

export type DraftStore = {
    load: (key: string) => Promise<DraftRecord | null>
    save: (key: string, body: DraftBody, owner: string | null) => Promise<void>
    markSynced: (key: string, body: DraftBody) => Promise<boolean>
    remove: (keys: readonly string[]) => Promise<void>
}
export type DraftServer = {
    online: () => boolean
    /** サーバーの保存の時刻（無ければ updatedAt が null）。読めなければ null */
    savedAt: () => Promise<{ updatedAt: string | null } | null>
    upsert: (row: DraftBody & { updated_at: string }) => Promise<{ error: { message: string } | null }>
}
type Form = {
    table: string
    itiranId: string
    soukatsuId: string
    propertyId: string | null
    owner: string | null
    /** 画面が読んだ、サーバーの中身と時刻 */
    savedPayload: unknown
    savedUpdatedAt: string | null
}
type Payload = { judgments_defaulted?: boolean }

/** 送っている途中の数（同じ点検票。古い送信があとから届くことがあるので、残っている間は「保存済み」にしない） */
const sending = new Map<string, number>()
const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0)

export class DraftSaver<P extends Payload> {
    private readonly key: string
    /** 次に中身が変わったら、それを比べる元にする（人が直したのではない変わり方をしたとき） */
    private rebase = false
    /** 控えから戻した、まだ送れていない中身が入っている */
    private unsent = false
    /** この画面で控えを書いた（元の中身に戻したときも、控えを書き直すため） */
    private wrote = false
    private filled = false
    /** だれのものか分からない控えから戻したとき、その名前（自分の控えとして書いたら消す） */
    private adopted: string | null = null

    constructor(
        private readonly form: Form,
        /** 比べる元（開いたときの中身。保存できたら、保存した中身） */
        private baseline: P,
        private readonly store: DraftStore,
        private readonly server: DraftServer,
    ) {
        this.key = draftKey(form.table, form.itiranId, form.owner)
    }

    /** 画面の中身が変わるたびに呼ぶ */
    changed(payload: P): void {
        // ★新しい点検票では、開いた直後に判定の「良」が自動で入る（src/lib/bekki-default-good.ts）。直したに数えない
        const autoFilled = !this.filled && this.form.savedPayload == null && payload.judgments_defaulted === true
        if (autoFilled) this.filled = true
        if (!autoFilled && !this.rebase) return
        this.rebase = false
        this.baseline = payload
    }

    /** 画面が読んだ保存より新しい控えがあれば返す。unsent … まだサーバーに送れていない中身か */
    async findNewer(): Promise<{ payload: Partial<P>; unsent: boolean; savedAt: string } | null> {
        const { table, itiranId, savedPayload, savedUpdatedAt } = this.form
        const candidates: { key: string | null; record: DraftRecord }[] = []
        for (const key of new Set([this.key, draftKey(table, itiranId, null)])) {
            const record = await this.store.load(key).catch(() => null)
            if (!record) continue
            if (isOutdatedDraft(record, savedPayload, savedUpdatedAt)) await this.store.remove([key]).catch(() => {})
            else candidates.push({ key, record })
        }
        const here = lastSavedOf(this.key)
        if (here) candidates.push({ key: null, record: { payload: { payload: here.payload }, savedAt: here.updatedAt, syncedAt: here.updatedAt } })

        const picked = pickDraftToRestore(candidates, savedUpdatedAt)
        const found = picked && draftPayload(picked.record)
        if (!picked || !found) return null
        const unsent = !picked.record.syncedAt
        if (unsent) this.unsent = true
        else this.rebase = true
        if (picked.key && picked.key !== this.key) this.adopted = picked.key
        return { payload: found as Partial<P>, unsent, savedAt: picked.record.savedAt }
    }

    /** byUser … 本人が「保存」や PDF を押した（自動保存・画面を離れたときと区別する） */
    async save(payload: P, { byUser }: { byUser: boolean }): Promise<SaveResult> {
        const keep = this.unsent || this.wrote || byUser || !sameJson(payload, this.baseline)
        // ★何も直していないときは、この画面が古ければ送らない（端末の写しや「戻る」で出た少し前の画面で、ほかの人の入力を消さない）
        if (!keep && !(await this.isPageCurrent())) return { where: "none" }

        const { itiranId, soukatsuId, propertyId, owner } = this.form
        const body: DraftBody = { soukatsu_id: soukatsuId, itiran_id: itiranId, property_id: propertyId, payload }
        const onDevice = keep && await this.keepOnDevice(body, owner)
        if (!this.server.online()) return onDevice ? { where: "device" } : { where: "failed", error: null }

        const updatedAt = new Date().toISOString()
        sending.set(this.key, (sending.get(this.key) ?? 0) + 1)
        const { error } = await this.server.upsert({ ...body, updated_at: updatedAt })
            .finally(() => sending.set(this.key, (sending.get(this.key) ?? 1) - 1))
        // ★ブラウザが「電波あり」と答えても、電波が弱くて届かないことがある。端末には残っているので、失敗とは言わない
        if (error) return onDevice && isUnreachable(error) ? { where: "device" } : { where: "failed", error }

        rememberSaved(this.key, { payload, updatedAt })
        if (sending.get(this.key) === 0) {
            const synced = await this.store.markSynced(this.key, body).catch(() => false)
            if (synced || !onDevice) {
                this.baseline = payload
                this.unsent = false
                this.wrote = false
            }
        }
        return { where: "server" }
    }

    private async keepOnDevice(body: DraftBody, owner: string | null): Promise<boolean> {
        try {
            await this.store.save(this.key, body, owner)
        } catch {
            return false // 端末の保存先が使えなくても、サーバーへは送る
        }
        this.wrote = true
        if (this.adopted) {
            await this.store.remove([this.adopted]).catch(() => {})
            this.adopted = null
        }
        return true
    }

    /**
     * この画面が読んだ（または、このタブで保存した）中身が、サーバーのいちばん新しい保存か。確かめられなければ false。
     * ★navigator.onLine は、弱い電波や、端末の写しから開いた画面では当てにならないので、サーバーの時刻で決める
     */
    private async isPageCurrent(): Promise<boolean> {
        const saved = this.server.online() ? await this.server.savedAt() : null
        return saved !== null && time(saved.updatedAt) <= Math.max(time(this.form.savedUpdatedAt), time(lastSavedOf(this.key)?.updatedAt))
    }
}
