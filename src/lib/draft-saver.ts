import { withDefaultGood } from "@/lib/bekki-default-good"
import {
    baseFrom,
    contentMark,
    draftKey,
    draftPayload,
    isOutdatedDraft,
    pickDraftToRestore,
    sameJson,
    toTime,
    withMark,
    type DraftBase,
    type DraftBody,
    type DraftRecord,
} from "@/lib/draft-rules"
import { isUnreachable } from "@/lib/error-messages"
import { formsChanged, lastSavedOf, rememberSaved } from "@/lib/last-saved"
import { inTurn, isSending } from "@/lib/send-lane"

/**
 * 1 つの点検票の保存（この端末 → サーバー）と、控えから戻すところ。画面の側は src/hooks/use-form-draft.ts。
 * ★端末の保存先とサーバーは外から渡す（動きは src/lib/draft-saver.test.ts が見張る）
 *
 * ■ save の返す値
 *   server … サーバーに入った
 *   device … 圏外か電波が弱くて届かなかったので、この端末にだけ残した
 *   none   … 送らなかった（何も直していない・本人が端末から消した）
 *   failed … どちらにも残せなかった、またはサーバーが断った（error にその理由。届かず、端末にも残せなければ error は null）
 *   newer  … この画面が知らない保存がサーバーにある。送らずに止めたので、本人に選んでもらう（keepMine・takeTheirs）
 *
 * ■ ほかの人の分を消さない
 *   ★サーバーの保存の時刻（版）が、知っている版と同じときだけ書き換える。同じでなければサーバーを読み、
 *     知っている中身（画面のもとになったもの・自分が送ったもの）なら送り直し、知らない中身なら止める
 */
export type NewerSave = { payload: unknown; updatedAt: string }
export type SaveResult =
    | { where: "server" | "device" | "none" }
    | { where: "failed"; error: { message: string } | null }
    | { where: "newer"; newer: NewerSave; onDevice: boolean }

export type DraftStore = {
    load: (key: string) => Promise<DraftRecord | null>
    /** @returns 残したか（別のタブの、まだ送れていない分があれば false） */
    save: (key: string, body: DraftBody, owner: string | null, base: DraftBase, synced?: boolean) => Promise<boolean>
    markSynced: (key: string, body: DraftBody, updatedAt: string) => Promise<boolean>
    markClashed: (key: string) => Promise<void>
    remove: (keys: readonly string[]) => Promise<void>
}
type Refusal = { message: string }
export type DraftServer = {
    online: () => boolean
    /** サーバーの保存が at の版のとき（null なら、まだ行が無いとき）だけ書く。written … 書けたか */
    writeIf: (row: DraftBody & { updated_at: string }, at: string | null) => Promise<{ written: boolean; error: Refusal | null }>
    read: () => Promise<{ saved: NewerSave | null; error: Refusal | null }>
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

/** 版が違ったときに、読んで送り直す回数 */
const TRIES = 3
const NOT_VISIBLE: Refusal = { message: "row-level security: the saved row is not visible" }

export class DraftSaver<P extends Payload> {
    private readonly key: string
    /** この画面の中身の元になった、サーバーの保存 */
    private base: DraftBase
    /** 次に中身が変わったら、それを比べる元にする（人が直したのではない変わり方をしたとき） */
    private rebase = false
    /** まだ送れていない中身が入っている */
    private unsent = false
    /** 書いたそばから端末に残した分がある（keep）。★書いたあと元に戻しても、控えに途中の分を残さない */
    private touched = false
    /** 控えを探しているところ（true … 戻す控えがあった）。★探し終えるまで、控えに上書きしない */
    private looking: Promise<boolean> | null = null
    private filled = false
    /** 端末に残せた中身（控えが無くなっていたら、本人が消したと分かるように） */
    private kept: string | null = null
    /** いま画面にある中身 */
    private current: P
    /** 端末に残した・送った、いちばん新しい中身 */
    private latest: string | null = null
    /** だれのものか分からない控えから戻したとき、その名前（自分の控えとして書いたら消す） */
    private adopted: string | null = null
    /** 本人が選ぶのを待っている、ほかの保存 */
    private newer: NewerSave | null = null
    /** 端末に書く順番（★古い中身があとから書かれないように） */
    private writes: Promise<unknown> = Promise.resolve()

    constructor(
        private readonly form: Form,
        /** 比べる元（開いたときの中身。保存できたら、保存した中身） */
        private baseline: P,
        private readonly store: DraftStore,
        private readonly server: DraftServer,
    ) {
        this.key = draftKey(form.table, form.itiranId, form.owner)
        this.current = baseline
        this.base = baseFrom(form.savedUpdatedAt, form.savedPayload == null ? [baseline] : [form.savedPayload, baseline])
    }

    /** 送り直すものがあるか（選んでもらっている間と、送っている間は待つ） */
    get waiting(): boolean {
        return this.unsent && !this.newer && !isSending(this.key)
    }

    /** 画面の中身が変わるたびに呼ぶ */
    changed(payload: P): void {
        this.current = payload
        // ★新しい点検票では、開いた直後に判定の「良」が自動で入る（src/lib/bekki-default-good.ts）。直したに数えない
        const autoFilled = !this.filled && this.form.savedPayload == null && payload.judgments_defaulted === true
        if (autoFilled) this.filled = true
        if (!autoFilled && !this.rebase) return
        this.rebase = false
        this.baseline = autoFilled ? withDefaultGood(this.baseline, payload) : payload
        // ★同じ「良」は、ほかの人が開いただけでもサーバーに入る。知っている中身に数える
        this.base = withMark(this.base, this.baseline)
    }

    /**
     * 書いたそばから、端末にだけ残す（送るのは save）。
     * ★電波が弱いと、点検票が画面ごと開き直されることがある。その画面で書いてすぐ「戻る」と画面ごと閉じるので、
     *   閉じるときの保存は間に合わず、書いた分が消えていた（2026-12-27・WebKit で確認）
     */
    async keep(payload: P): Promise<void> {
        // ★待っている間に中身が変わったら、あとから呼ばれたほうに任せる（「良」が入る前の中身を、書いた分と取り違えない）
        if (this.looking && ((await this.looking) || payload !== this.current)) return
        // 控えから戻している途中・元の中身のまま（自動で入る「良」も）なら、書かない
        if (this.rebase || (!this.touched && sameJson(payload, this.baseline))) return
        this.touched = true
        const mark = contentMark(payload)
        this.latest = mark
        // ★送る前の印も付けて残す（save は、もう端末にある中身を書き直さない）。base には足さない（1 文字ごとに増えて、大事な印が押し出される）
        if (this.kept !== mark) this.kept = (await this.keepOnDevice(this.bodyOf(payload), withMark(this.base, payload))) ? mark : null
    }

    /** この画面より新しい控え、またはまだ送れていない控えがあれば返す。unsent … まだサーバーに送れていない中身か */
    async findNewer(): Promise<{ payload: Partial<P>; unsent: boolean; savedAt: string } | null> {
        const finding = this.find()
        const looking = finding.then((found) => found !== null, () => false)
        this.looking = looking
        try {
            return await finding
        } finally {
            if (this.looking === looking) this.looking = null
        }
    }

    private async find(): Promise<{ payload: Partial<P>; unsent: boolean; savedAt: string } | null> {
        const { table, itiranId, savedPayload, savedUpdatedAt } = this.form
        const candidates: { key: string | null; record: DraftRecord }[] = []
        for (const key of new Set([this.key, draftKey(table, itiranId, null)])) {
            const record = await this.store.load(key).catch(() => null)
            if (!record) continue
            if (isOutdatedDraft(record, savedPayload, savedUpdatedAt)) await this.store.remove([key]).catch(() => {})
            else candidates.push({ key, record })
        }
        const here = lastSavedOf(this.key)
        if (here) {
            candidates.push({
                key: null,
                record: { payload: { payload: here.payload }, savedAt: here.updatedAt, syncedAt: here.updatedAt, base: baseFrom(here.updatedAt, [here.payload]) },
            })
        }

        const picked = pickDraftToRestore(candidates, savedUpdatedAt)
        const found = picked && draftPayload(picked.record)
        if (!picked || !found) return null
        // ★画面が読んだ版ではなく、控えの版で比べる（控えを書いたあとの、ほかの人の保存に気づくため）
        if (picked.record.base) this.base = picked.record.base
        const unsent = !picked.record.syncedAt
        if (unsent) this.unsent = true
        else this.rebase = true
        if (picked.key && picked.key !== this.key) this.adopted = picked.key
        return { payload: found as Partial<P>, unsent, savedAt: picked.record.savedAt }
    }

    /** byUser … 本人が「保存」や PDF を押した（自動保存・画面を離れたときと区別する） */
    async save(payload: P, { byUser }: { byUser: boolean }): Promise<SaveResult> {
        // ★控えを探し終える前に書いて離れたら、探し終えてから残す・送る（以前は、どこにも残さなかった）。戻す控えがあれば、そちらを残す
        if (this.looking && ((await this.looking) || (!byUser && sameJson(payload, this.baseline)))) return { where: "none" }
        const body = this.bodyOf(payload)
        if (!this.unsent && !this.touched && !byUser && sameJson(payload, this.baseline)) return this.saveUntouched(body)

        const mark = contentMark(payload)
        this.latest = mark
        const now = !byUser && this.kept === mark ? await this.store.load(this.key).catch(() => undefined) : undefined
        // ★端末に残した控えが無くなっていたら、本人がログアウトの窓で消した。書き直さない・送らない
        if (now === null) {
            this.unsent = false
            this.touched = false
            this.baseline = payload
            return { where: "none" }
        }
        this.unsent = true
        // ★端末が先（送るのを待っている間に閉じても、消えない）。送る中身の印も、送る前に残す（届いたのに返事だけ来ないことがある）
        this.base = withMark(this.base, payload)
        // ★控えが別のタブの分に替わっていることがあるので、中身を見る（「端末に残ります」と言って、残っていないことがあった）
        const onDevice = (now !== undefined && contentMark(draftPayload(now)) === mark) || await this.keepOnDevice(body, this.base)
        this.kept = onDevice ? mark : null

        if (this.newer) return { where: "newer", newer: this.newer, onDevice }
        if (!this.server.online()) return onDevice ? { where: "device" } : { where: "failed", error: null }
        const result = await inTurn(this.key, () => this.send(body, onDevice))
        // 送っている間は「まだ送れていません」と出さないので、送れなかったら一覧に知らせる（src/lib/form-status.ts）
        if (result.where !== "server") formsChanged()
        return result
    }

    /** 「自分の分を残す」。見せた版のときだけ書き換える（その間にまた保存されていたら、もう一度知らせる） */
    async keepMine(payload: P): Promise<SaveResult> {
        if (this.newer) this.base = { marks: this.base.marks, at: this.newer.updatedAt }
        this.newer = null
        return this.save(payload, { byUser: true })
    }

    /** 「ほかの人の分を残す」。画面に入れる中身を返す。★端末の控えを替えられなければ、何も変えずに失敗する */
    async takeTheirs(): Promise<Partial<P> | null> {
        const { newer } = this
        if (!newer) return null
        const base = baseFrom(newer.updatedAt, [newer.payload])
        await this.writes
        await this.store.save(this.key, this.bodyOf(newer.payload), this.form.owner, base, true)
        rememberSaved(this.key, newer)
        this.base = base
        this.newer = null
        this.unsent = false
        this.touched = false
        this.rebase = true
        this.kept = null
        this.latest = null
        return newer.payload as Partial<P>
    }

    private bodyOf(payload: unknown): DraftBody {
        const { itiranId, soukatsuId, propertyId } = this.form
        return { soukatsu_id: soukatsuId, itiran_id: itiranId, property_id: propertyId, payload }
    }

    /** 何も直していない画面の保存（新しい点検票の行を作る・複製した点検票を見たことを残す）。知っている版でなければ、黙ってやめる */
    private async saveUntouched(body: DraftBody): Promise<SaveResult> {
        if (!this.server.online() || isSending(this.key)) return { where: "none" }
        return inTurn(this.key, async () => {
            const { at } = this.known()
            const updatedAt = nextVersion(at)
            const { written, error } = await this.server.writeIf({ ...body, updated_at: updatedAt }, at)
            if (error && !isUnreachable(error)) return { where: "failed", error }
            return written ? this.sent(body, updatedAt, false) : { where: "none" }
        })
    }

    private async send(body: DraftBody, onDevice: boolean): Promise<SaveResult> {
        // ★ブラウザが「電波あり」と答えても、電波が弱くて届かないことがある。端末には残っているので、失敗とは言わない
        const refused = (error: Refusal): SaveResult => {
            if (!isUnreachable(error)) return { where: "failed", error }
            return onDevice ? { where: "device" } : { where: "failed", error: null }
        }
        // ★順番を待っている間に前の分が届くと、印がその分だけになる。送る中身の印を、送る前に足し直す
        this.base = withMark(this.base, body.payload)
        const { marks } = this.known()
        let { at } = this.base
        for (let i = 0; i < TRIES; i++) {
            const updatedAt = nextVersion(at)
            const { written, error } = await this.server.writeIf({ ...body, updated_at: updatedAt }, at)
            if (error) return refused(error)
            if (written) return this.sent(body, updatedAt, onDevice)

            const { saved, error: unread } = await this.server.read()
            if (unread) return refused(unread)
            if (!saved) return refused(NOT_VISIBLE)
            if (sameJson(saved.payload, body.payload)) return this.sent(body, saved.updatedAt, onDevice)
            if (!marks.includes(contentMark(saved.payload))) {
                this.newer = saved
                // ★一覧で「電波の届く所で開くと送ります」と言わない（送れないわけが違う）
                this.base = { ...this.base, clash: true }
                if (onDevice) this.writes = this.writes.then(() => this.store.markClashed(this.key)).catch(() => {})
                await this.writes
                return { where: "newer", newer: saved, onDevice }
            }
            at = saved.updatedAt
        }
        return onDevice ? { where: "device" } : { where: "failed", error: null }
    }

    private async sent(body: DraftBody, updatedAt: string, onDevice: boolean): Promise<SaveResult> {
        const payload = body.payload as P
        const synced = await this.store.markSynced(this.key, body, updatedAt).catch(() => false)
        this.base = baseFrom(updatedAt, [payload])
        /** 送っている間・印を付けている間に書き足した分があるか */
        const more = this.latest !== null && this.latest !== contentMark(payload)
        // ★書き足した分が控えにあれば、まだ送れていない（控えが別のタブの分に替わっただけなら、送れたら終わり）
        if (synced || !onDevice || !more) {
            this.baseline = payload
            // ★端末に残せない画面では、書き足した分はここにしか無い。届くまで送り直す
            this.unsent = more && !onDevice
            this.touched = more
        }
        rememberSaved(this.key, { payload, updatedAt })
        return { where: "server" }
    }

    /** 知っている版。同じタブの別の画面（「戻る」の前の画面など）が、あとから保存し終えていることがある */
    private known(): DraftBase {
        const here = lastSavedOf(this.key)
        if (here && toTime(here.updatedAt) > toTime(this.base.at)) this.base = withMark({ ...this.base, at: here.updatedAt }, here.payload)
        return this.base
    }

    private async keepOnDevice(body: DraftBody, base: DraftBase): Promise<boolean> {
        const write = this.writes.then(() => this.store.save(this.key, body, this.form.owner, base))
        this.writes = write.catch(() => {})
        // 端末の保存先が使えない・別のタブの分があるときも、サーバーへは送る
        if (!(await write.catch(() => false))) return false
        if (this.adopted) {
            await this.store.remove([this.adopted]).catch(() => {})
            this.adopted = null
        }
        formsChanged()
        return true
    }
}

/** 次の版の時刻。★端末の時計が遅れていても、前の版より必ずあとにする（新しい・古いを時刻で比べる所があるため） */
const nextVersion = (at: string | null) => new Date(Math.max(Date.now(), toTime(at) + 1)).toISOString()
