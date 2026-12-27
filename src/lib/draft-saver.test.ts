import { beforeEach, describe, expect, it, vi } from "vitest"
import { baseFrom, canReplaceDraft, clashedRecord, contentMark, syncedRecord, toTime, type DraftBase, type DraftBody, type DraftRecord } from "@/lib/draft-rules"
import { DraftSaver } from "@/lib/draft-saver"
import { forgetSaved, onFormsChanged, rememberSaved } from "@/lib/last-saved"
import { isSending } from "@/lib/send-lane"

type P = { memo: string; judgments_defaulted?: boolean; rows?: { judgment: string }[] }
type Row = { payload: P; updatedAt: string }
type Answer = { message: string } | null

const KEY = "t:i@u"
const OLD = "2026-01-01T00:00:00.000Z"
const AUTO = { byUser: false }
const PRESSED = { byUser: true }
const LOST: Answer = { message: "TypeError: Failed to fetch" }

/** 偽の端末とサーバー。★サーバーは本物と同じく、版（保存の時刻）が合うときだけ書き換える */
function setup({ saved = { memo: "前" } }: { saved?: P | null } = {}) {
    const device = new Map<string, DraftRecord>()
    const db = { row: (saved && { payload: saved, updatedAt: OLD }) as Row | null }
    const env = {
        online: true,
        deviceBroken: false,
        /** 端末の控えを読むのにかかる時間 */
        slowLookup: 0,
        /** 端末に書くのにかかる時間（書くたびに前から使う） */
        slowDevice: [] as number[],
        /** 書く前に断る（届かない・権限が無いなど） */
        error: null as Answer,
        /** 届いて書けたのに、返事だけ来ない */
        replyLost: false,
        readError: null as Answer,
        /** 行があるのに見えない */
        hidden: false,
        /** 返事を止めておく */
        slow: false,
        hold: [] as (() => void)[],
        /** 書こうとした中身 */
        asked: [] as string[],
        reads: 0,
        /** 「保存済み」の印を付ける直前に割り込む */
        marking: null as (() => void) | null,
        /** 書く直前に割り込む */
        before: null as (() => void) | null,
    }
    /** tab … どのタブか（端末は 1 つ） */
    const storeOf = (tab: string) => ({
        load: async (key: string) => {
            if (env.slowLookup) await new Promise((resolve) => setTimeout(resolve, env.slowLookup))
            return device.get(key) ?? null
        },
        save: async (key: string, body: DraftBody, owner: string | null, base: DraftBase, synced = false) => {
            if (env.deviceBroken) throw new Error("no storage")
            const wait = env.slowDevice.shift()
            if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
            if (!canReplaceDraft(device.get(key), base, tab)) return false
            const now = new Date().toISOString()
            device.set(key, structuredClone({ payload: body, savedAt: now, base, tab, ...(owner ? { owner } : {}), ...(synced ? { syncedAt: now } : {}) }))
            return true
        },
        markSynced: async (key: string, body: DraftBody, updatedAt: string) => {
            env.marking?.()
            const next = syncedRecord(device.get(key), body, updatedAt, new Date().toISOString())
            if (next) device.set(key, next)
            return !!next
        },
        markClashed: async (key: string) => {
            const next = clashedRecord(device.get(key))
            if (next) device.set(key, next)
        },
        remove: async (keys: readonly string[]) => { for (const key of keys) device.delete(key) },
    })
    const server = {
        online: () => env.online,
        writeIf: async (row: DraftBody & { updated_at: string }, at: string | null) => {
            env.asked.push((row.payload as P).memo)
            if (env.slow) await new Promise<void>((resolve) => env.hold.push(resolve))
            env.before?.()
            if (env.error) return { written: false, error: env.error }
            const same = at === null ? db.row === null : db.row !== null && toTime(db.row.updatedAt) === toTime(at)
            if (same && !env.hidden) db.row = structuredClone({ payload: row.payload as P, updatedAt: row.updated_at })
            return env.replyLost ? { written: false, error: LOST } : { written: same && !env.hidden, error: null }
        },
        read: async () => {
            env.reads++
            return { saved: env.readError || env.hidden ? null : structuredClone(db.row), error: env.readError }
        },
    }
    /** サーバーのいまの中身で画面を開く（old … 前に作られた画面の写しで開く） */
    const open = (payload?: P, old?: Row | null, tab = "tab1") => {
        const from = old === undefined ? db.row : old
        const form = { table: "t", itiranId: "i", soukatsuId: "s", propertyId: null, owner: "u", savedPayload: structuredClone(from?.payload ?? null), savedUpdatedAt: from?.updatedAt ?? null }
        return new DraftSaver<P>(form, payload ?? from?.payload ?? { memo: "" }, storeOf(tab), server)
    }
    /** ほかの人が保存する */
    const colleague = (memo: string) => { db.row = { payload: { memo }, updatedAt: new Date(toTime(db.row?.updatedAt ?? OLD) + 60_000).toISOString().replace("Z", "+00:00") } }
    const memoOn = (key: string) => (device.get(key)?.payload as { payload: P } | undefined)?.payload.memo
    return { env, db, device, open, colleague, memoOn }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
/** 画面で書く（src/hooks/use-form-draft.ts と同じ順に呼ぶ） */
const write = (saver: DraftSaver<P>, payload: P) => { saver.changed(payload); return saver.keep(payload) }

beforeEach(() => forgetSaved())

describe("何も直していないとき", () => {
    it("控えを作らずに 1 回だけ送る（保存の時刻は進む。複製した報告書の「確かめた」に使う）", async () => {
        const { env, db, device, open } = setup()
        expect(await open().save({ memo: "前" }, AUTO)).toEqual({ where: "server" })
        expect(toTime(db.row?.updatedAt)).toBeGreaterThan(toTime(OLD))
        expect(device.size).toBe(0)
        expect([env.asked.length, env.reads]).toEqual([1, 0])
    })
    it("★開いたあとにほかの人が保存していたら、送らない・知らせない", async () => {
        const { db, open, colleague } = setup()
        const saver = open()
        colleague("同僚")
        expect(await saver.save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        expect(db.row?.payload.memo).toBe("同僚")
        expect(saver.waiting).toBe(false)
    })
    it("新しい点検票に自動で入る「良」は、直したに数えない。行は作る", async () => {
        const { db, device, open } = setup({ saved: null })
        const saver = open()
        const filled = { memo: "", judgments_defaulted: true }
        saver.changed(filled)
        expect(await saver.save(filled, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload).toEqual(filled)
        expect(device.size).toBe(0)
    })
    it("圏外・届かない・送っている間は、黙ってやめる。断られたら知らせる", async () => {
        const { env, open } = setup()
        env.online = false
        expect(await open().save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        env.online = true
        env.error = LOST
        expect(await open().save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        env.error = { message: "JWT expired" }
        expect(await open().save({ memo: "前" }, AUTO)).toEqual({ where: "failed", error: env.error })
        env.error = null
        env.slow = true
        const saver = open()
        const first = saver.save({ memo: "後" }, AUTO)
        await tick()
        expect(await open().save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        env.hold[0]()
        await first
    })
    it("本人が押したときは送り、圏外なら控えに残す", async () => {
        const { env, open, memoOn } = setup()
        expect(await open().save({ memo: "前" }, PRESSED)).toEqual({ where: "server" })
        env.online = false
        expect(await open().save({ memo: "前" }, PRESSED)).toEqual({ where: "device" })
        expect(memoOn(KEY)).toBe("前")
    })
})

describe("直したとき", () => {
    it("1 回で送り、控えに保存済みの印と、いま送った版が付く", async () => {
        const { env, db, device, open } = setup()
        expect(await open().save({ memo: "後" }, AUTO)).toEqual({ where: "server" })
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
        expect(device.get(KEY)?.base).toEqual(baseFrom(db.row!.updatedAt, [{ memo: "後" }]))
        expect([env.asked.length, env.reads]).toEqual([1, 0])
    })
    it("★「電波あり」のまま届かなかったときは、端末に残したと返し、送り直しを待つ（端末にも残せなければ、失敗と返す）", async () => {
        const { env, device, open, memoOn } = setup()
        for (const message of ["TypeError: Failed to fetch", "TypeError: Load failed", "NetworkError when attempting to fetch resource.", "TimeoutError: The operation timed out.", "AbortError: The user aborted a request."]) {
            env.error = { message }
            const saver = open()
            expect(await saver.save({ memo: message }, AUTO)).toEqual({ where: "device" })
            expect(saver.waiting).toBe(true)
            expect(memoOn(KEY)).toBe(message)
            expect(device.get(KEY)?.syncedAt).toBeUndefined()
        }
        env.deviceBroken = true
        expect((await open().save({ memo: "後" }, AUTO)).where).toBe("failed")
    })
    it("サーバーが断ったときは、端末に残っていても失敗と返す（待っても入らない）。控えは残る", async () => {
        const { env, device, open } = setup()
        env.error = { message: "new row violates row-level security policy" }
        expect(await open().save({ memo: "後" }, AUTO)).toEqual({ where: "failed", error: env.error })
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        expect(device.has(KEY)).toBe(true)
    })
    it("行が見えなくなっていたら、断られたと扱う（何度も入れようとしない）", async () => {
        const { env, open } = setup()
        env.hidden = true
        const result = await open().save({ memo: "後" }, AUTO)
        expect(result).toMatchObject({ where: "failed", error: { message: expect.stringContaining("row-level security") } })
        expect(env.asked).toHaveLength(1)
    })
    it("★送っている間に書き足したら、端末にはすぐ残す。終わったら、いちばん新しい分だけを送る", async () => {
        const { env, db, device, open, memoOn } = setup()
        const saver = open()
        env.slow = true
        const first = saver.save({ memo: "あ" }, AUTO)
        await tick()
        const second = saver.save({ memo: "あい" }, AUTO)
        const third = saver.save({ memo: "あいう" }, AUTO)
        await tick()
        expect(memoOn(KEY)).toBe("あいう")
        expect(env.asked).toEqual(["あ"])
        env.slow = false
        env.hold[0]()
        expect(await first).toEqual({ where: "server" })
        expect(await second).toEqual({ where: "server" })
        expect(await third).toEqual({ where: "server" })
        expect(env.asked).toEqual(["あ", "あいう"])
        expect(db.row?.payload.memo).toBe("あいう")
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("★送っている間に圏外で書き足したら、印を付けない。次に送る", async () => {
        const { env, db, device, open, memoOn } = setup()
        const saver = open()
        env.slow = true
        const first = saver.save({ memo: "あ" }, AUTO)
        await tick()
        env.online = false
        expect(await saver.save({ memo: "あい" }, AUTO)).toEqual({ where: "device" })
        env.slow = false
        env.hold[0]()
        await first
        expect(memoOn(KEY)).toBe("あい")
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        env.online = true
        expect(saver.waiting).toBe(true)
        await saver.save({ memo: "あい" }, AUTO)
        expect(db.row?.payload.memo).toBe("あい")
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
        expect(saver.waiting).toBe(false)
    })
    it("★圏外で書いたあと元の中身に戻しても、控えに書き足した分を残さない", async () => {
        const { env, open, memoOn } = setup()
        env.online = false
        const saver = open()
        await saver.save({ memo: "後" }, AUTO)
        await saver.save({ memo: "前" }, AUTO)
        expect(memoOn(KEY)).toBe("前")
    })
    it("★圏外で端末にも残せなければ、残したと言わない。電波があればサーバーへは送る", async () => {
        const { env, open } = setup()
        env.deviceBroken = true
        expect(await open().save({ memo: "後" }, AUTO)).toEqual({ where: "server" })
        env.online = false
        expect(await open().save({ memo: "後2" }, AUTO)).toEqual({ where: "failed", error: null })
    })
    it("端末の時計が遅れていても、版は必ず前よりあとになる", async () => {
        const { db, open } = setup()
        const future = "2099-01-01T00:00:00.000Z"
        db.row = { payload: { memo: "前" }, updatedAt: future }
        await open().save({ memo: "後" }, AUTO)
        expect(toTime(db.row.updatedAt)).toBe(toTime(future) + 1)
    })
})

describe("本人が端末から消したとき（ログアウトの窓）", () => {
    it("★自動の保存では、書き直さない・送らない。1 文字でも書けば、新しい入力なので残す", async () => {
        const { env, db, device, open, memoOn } = setup()
        env.online = false
        const saver = open()
        await saver.save({ memo: "後" }, AUTO)
        device.clear()
        env.online = true
        expect(await saver.save({ memo: "後" }, AUTO)).toEqual({ where: "none" })
        expect([device.size, db.row?.payload.memo, saver.waiting]).toEqual([0, "前", false])
        await saver.save({ memo: "後+" }, AUTO)
        expect(memoOn(KEY)).toBe("後+")
    })
    it("★書いてすぐ（自動の保存の前に）消したときも、書き直さない・送らない", async () => {
        const { env, db, device, open } = setup()
        const saver = open()
        await saver.findNewer()
        await saver.keep({ memo: "後" })
        device.clear()
        await saver.keep({ memo: "後" })
        expect(await saver.save({ memo: "後" }, AUTO)).toEqual({ where: "none" })
        expect([device.size, env.asked.length, db.row?.payload.memo]).toEqual([0, 0, "前"])
    })
    it("本人が「保存」を押したら、送る", async () => {
        const { env, db, device, open } = setup()
        env.online = false
        const saver = open()
        await saver.save({ memo: "後" }, AUTO)
        device.clear()
        env.online = true
        expect(await saver.save({ memo: "後" }, PRESSED)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("後")
    })
    it("★端末に一度も残せていないときは、消されたと取り違えない", async () => {
        const { env, db, open } = setup()
        env.deviceBroken = true
        env.error = LOST
        const saver = open()
        await saver.save({ memo: "後" }, AUTO)
        env.error = null
        expect(await saver.save({ memo: "後" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("後")
    })
    it("★送っている間に消えたら、作り直さない", async () => {
        const { env, device, open } = setup()
        env.slow = true
        const saving = open().save({ memo: "後" }, AUTO)
        await tick()
        device.clear()
        env.hold[0]()
        await saving
        expect(device.size).toBe(0)
    })
})

describe("★ほかの人の分を消さない", () => {
    it("開いたあとにほかの人が保存していたら、送らずに止める。端末には残す", async () => {
        const { db, device, open, colleague, memoOn } = setup()
        const saver = open()
        colleague("同僚")
        for (const how of [AUTO, PRESSED]) {
            expect(await saver.save({ memo: "自分" }, how)).toEqual({ where: "newer", newer: { payload: { memo: "同僚" }, updatedAt: db.row!.updatedAt }, onDevice: true })
        }
        expect(db.row?.payload.memo).toBe("同僚")
        expect(memoOn(KEY)).toBe("自分")
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        expect(saver.waiting).toBe(false)
    })
    it("選ぶまでは、書き足しても送らない（端末には残す）", async () => {
        const { env, db, open, colleague, memoOn } = setup()
        const saver = open()
        colleague("同僚")
        await saver.save({ memo: "自分" }, AUTO)
        const asked = env.asked.length
        expect((await saver.save({ memo: "自分+" }, AUTO)).where).toBe("newer")
        expect(env.asked).toHaveLength(asked)
        expect(db.row?.payload.memo).toBe("同僚")
        expect(memoOn(KEY)).toBe("自分+")
    })
    it("2 回目からの自動保存の間に、ほかの人が保存したときも", async () => {
        const { db, open, colleague } = setup()
        const saver = open()
        await saver.save({ memo: "1" }, AUTO)
        await saver.save({ memo: "12" }, AUTO)
        colleague("同僚")
        expect((await saver.save({ memo: "123" }, AUTO)).where).toBe("newer")
        expect(db.row?.payload.memo).toBe("同僚")
    })
    it("まだ行が無いと思っている間に、ほかの人が作っていたときも", async () => {
        const { db, open } = setup({ saved: null })
        const saver = open()
        db.row = { payload: { memo: "同僚" }, updatedAt: OLD }
        expect((await saver.save({ memo: "自分" }, AUTO)).where).toBe("newer")
        expect(db.row.payload.memo).toBe("同僚")
    })
    it("ほかの人が開いて閉じただけ（中身は同じで、時刻だけ進んだ）なら、知らせずに送る", async () => {
        const { db, open, colleague } = setup()
        const saver = open()
        colleague("前")
        expect(await saver.save({ memo: "自分" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("自分")
    })
    it("ほかの人が、同じ中身を先に保存していたら、保存済みにする", async () => {
        const { env, device, open, colleague } = setup()
        const saver = open()
        colleague("自分")
        expect(await saver.save({ memo: "自分" }, AUTO)).toEqual({ where: "server" })
        expect(env.asked).toHaveLength(1)
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("★読んで知っただけの中身は「知っている」に入れない（書く前に閉じて開き直しても、また知らせる）", async () => {
        const { db, open, colleague, memoOn } = setup()
        const saver = open()
        colleague("同僚")
        await saver.save({ memo: "自" }, AUTO)
        await saver.save({ memo: "自分" }, AUTO)
        // 選ばずに閉じた。電波のある所で開き直すと、画面は同僚の中身で作られる
        forgetSaved()
        const again = open()
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "自分" }, unsent: true })
        again.changed({ memo: "自分" })
        expect((await again.save({ memo: "自分!" }, AUTO)).where).toBe("newer")
        expect(db.row?.payload.memo).toBe("同僚")
        expect(memoOn(KEY)).toBe("自分!")
    })
    it("★知らせが出る前に閉じて、そのあとほかの人が保存 → 開き直しても、上書きしない・書いた分を隠さない", async () => {
        const { env, db, open, colleague } = setup()
        env.online = false
        await open().save({ memo: "圏外" }, AUTO)
        forgetSaved()
        colleague("同僚")
        env.online = true
        const again = open()
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "圏外" }, unsent: true })
        again.changed({ memo: "圏外" })
        expect((await again.save({ memo: "圏外" }, AUTO)).where).toBe("newer")
        expect(db.row?.payload.memo).toBe("同僚")
    })
    it("読めないときは届かなかったと扱い、何度も負けたら次の機会に回す", async () => {
        const { env, db, open, colleague } = setup()
        const saver = open()
        colleague("前")
        env.readError = LOST
        expect(await saver.save({ memo: "自分" }, AUTO)).toEqual({ where: "device" })
        env.readError = { message: "JWT expired" }
        expect(await saver.save({ memo: "自分" }, AUTO)).toEqual({ where: "failed", error: env.readError })
        env.readError = null
        env.before = () => colleague("前")
        const asked = env.asked.length
        expect(await saver.save({ memo: "自分" }, AUTO)).toEqual({ where: "device" })
        expect(env.asked.length - asked).toBe(3)
        env.before = null
        expect(await saver.save({ memo: "自分" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("自分")
    })
})

describe("どちらを残すか選んだとき", () => {
    const stopped = async () => {
        const all = setup()
        const saver = all.open()
        all.colleague("同僚")
        await saver.save({ memo: "自分" }, AUTO)
        return { ...all, saver }
    }
    it("「自分の分を残す」→ 送る。そのあとの自動保存もふつうに通る", async () => {
        const { db, saver } = await stopped()
        expect(await saver.keepMine({ memo: "自分" })).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("自分")
        expect(await saver.save({ memo: "自分+" }, AUTO)).toEqual({ where: "server" })
    })
    it("★止めた印を控えに残す（一覧で、電波のせいと言わない）。選ぶ・送れると消える", async () => {
        const { device, saver, colleague } = await stopped()
        expect(device.get(KEY)?.base?.clash).toBe(true)
        // 書き足しても残る
        await saver.save({ memo: "自分+" }, AUTO)
        await saver.keep({ memo: "自分++" })
        expect(device.get(KEY)?.base?.clash).toBe(true)
        colleague("同僚 2")
        expect((await saver.keepMine({ memo: "自分++" })).where).toBe("newer")
        expect(device.get(KEY)?.base?.clash).toBe(true)
        await saver.keepMine({ memo: "自分++" })
        expect(device.get(KEY)?.base?.clash).toBeUndefined()
    })
    it("★選んだあとに電波が切れたら、止めた印は消える（次は電波が戻れば送る）", async () => {
        const { env, device, saver } = await stopped()
        env.online = false
        await saver.keepMine({ memo: "自分" })
        expect(device.get(KEY)?.base?.clash).toBeUndefined()
        const theirs = await stopped()
        await theirs.saver.takeTheirs()
        expect(theirs.device.get(KEY)?.base?.clash).toBeUndefined()
    })
    it("★その間にまた保存されていたら、もう一度知らせる", async () => {
        const { db, saver, colleague } = await stopped()
        colleague("同僚 2")
        expect(await saver.keepMine({ memo: "自分" })).toMatchObject({ where: "newer", newer: { payload: { memo: "同僚 2" } } })
        expect(db.row?.payload.memo).toBe("同僚 2")
    })
    it("★送る途中で電波が切れても、選んだことは残る（次は知らせずに送る）", async () => {
        const { env, db, open, saver } = await stopped()
        env.online = false
        expect(await saver.keepMine({ memo: "自分" })).toEqual({ where: "device" })
        env.online = true
        // 閉じて開き直しても
        forgetSaved()
        const again = open()
        await again.findNewer()
        again.changed({ memo: "自分" })
        expect(await again.save({ memo: "自分" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("自分")
    })
    it("「ほかの人の分を残す」→ その中身を返し、端末もその中身になる", async () => {
        const { env, db, device, saver, memoOn } = await stopped()
        const reads = env.reads
        expect(await saver.takeTheirs()).toEqual({ memo: "同僚" })
        expect(env.reads).toBe(reads)
        expect(memoOn(KEY)).toBe("同僚")
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
        // ★画面に入れたあとの自動保存・離れたときの保存が、消した分を書き戻さない
        saver.changed({ memo: "同僚" })
        await saver.save({ memo: "同僚" }, AUTO)
        expect(db.row?.payload.memo).toBe("同僚")
        expect(saver.waiting).toBe(false)
    })
    it("★「ほかの人の分」にしたあとは、何も直していない画面と同じ（また保存されても、知らせない）", async () => {
        const { db, saver, colleague } = await stopped()
        await saver.takeTheirs()
        colleague("同僚 2")
        saver.changed({ memo: "同僚" })
        expect(await saver.save({ memo: "同僚" }, AUTO)).toEqual({ where: "none" })
        expect(db.row?.payload.memo).toBe("同僚 2")
    })
    it("★端末の控えを替えられなければ、何も変えない", async () => {
        const { env, saver, memoOn } = await stopped()
        env.deviceBroken = true
        await expect(saver.takeTheirs()).rejects.toThrow()
        env.deviceBroken = false
        expect(memoOn(KEY)).toBe("自分")
        expect((await saver.save({ memo: "自分" }, AUTO)).where).toBe("newer")
    })
})

describe("★1 人で使っているときは、知らせを出さない（電波のある所で開く → 地下で読み直し → 書く → 戻る）", () => {
    it("(a) 新しい点検票。写しは「行なし」のまま、サーバーには初期値の「良」が入っている", async () => {
        const { env, db, open } = setup({ saved: null })
        const filled = { memo: "", judgments_defaulted: true }
        const first = open()
        first.changed(filled)
        await first.save(filled, AUTO)
        // 地下で読み直し（タブの中の覚えも消える）
        forgetSaved()
        env.online = false
        const again = open({ memo: "" }, null)
        expect(await again.findNewer()).toBeNull()
        again.changed(filled)
        expect(await again.save({ memo: "地下", judgments_defaulted: true }, AUTO)).toEqual({ where: "device" })
        env.online = true
        expect(await again.save({ memo: "地下", judgments_defaulted: true }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("地下")
    })
    it("(b) 一度保存した点検票。写しは保存の前の版", async () => {
        const { env, db, open } = setup()
        const copy = structuredClone(db.row)
        await open().save({ memo: "地上" }, AUTO)
        forgetSaved()
        env.online = false
        const again = open(undefined, copy)
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "地上" }, unsent: false })
        again.changed({ memo: "地上" })
        await again.save({ memo: "地上+地下" }, AUTO)
        env.online = true
        expect(await again.save({ memo: "地上+地下" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("地上+地下")
    })
    it("(c) 届いたのに返事だけ来ず、そのあと読み直して書き足した", async () => {
        const { env, db, open } = setup()
        const copy = structuredClone(db.row)
        env.replyLost = true
        expect(await open().save({ memo: "届いた" }, AUTO)).toEqual({ where: "device" })
        env.replyLost = false
        forgetSaved()
        env.online = false
        const again = open(undefined, copy)
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "届いた" }, unsent: true })
        again.changed({ memo: "届いた" })
        await again.save({ memo: "届いた+" }, AUTO)
        env.online = true
        expect(await again.save({ memo: "届いた+" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("届いた+")
    })
    it.each([["そのまま書き足す", false], ["閉じて開き直す", true]])("★(d) 送っている間に書き足した分が、届いたのに返事だけ来なかった（%s）", async (_, reopen) => {
        const { env, db, open } = setup()
        const copy = structuredClone(db.row)
        const saver = open()
        env.slow = true
        const first = saver.save({ memo: "1" }, AUTO)
        await tick()
        // 1 本目を待っている間に書き足す。1 本目は届き、2 本目は返事だけ来ない
        const second = saver.save({ memo: "12" }, AUTO)
        let written = 0
        env.before = () => { env.replyLost = ++written === 2 }
        env.slow = false
        env.hold[0]()
        expect(await first).toEqual({ where: "server" })
        expect(await second).toEqual({ where: "device" })
        env.before = null
        env.replyLost = false
        expect(db.row?.payload.memo).toBe("12")
        let now = saver
        if (reopen) {
            await saver.keep({ memo: "123" })
            forgetSaved()
            now = open(undefined, copy)
            expect(await now.findNewer()).toMatchObject({ payload: { memo: "123" }, unsent: true })
            now.changed({ memo: "123" })
        }
        expect(await now.save({ memo: "123" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("123")
    })
    it("同じタブの前の画面の保存が、あとから終わったときも", async () => {
        const { db, open } = setup()
        const saver = open()
        const updatedAt = new Date(toTime(OLD) + 5000).toISOString()
        db.row = { payload: { memo: "前の画面" }, updatedAt }
        rememberSaved(KEY, { payload: { memo: "前の画面" }, updatedAt })
        expect(await saver.save({ memo: "次の画面" }, AUTO)).toEqual({ where: "server" })
    })
})

describe("「戻る」や圏外で、少し前の画面を開いたとき", () => {
    it("★保存した中身に戻し、そのまま離れても古い中身を送らない（控えが先に消えていても）", async () => {
        for (const lost of [false, true]) {
            forgetSaved()
            const { env, db, device, open } = setup()
            const copy = structuredClone(db.row)
            await open().save({ memo: "後" }, PRESSED)
            if (lost) device.clear()
            const again = open(undefined, copy)
            expect(await again.findNewer()).toMatchObject({ payload: { memo: "後" }, unsent: false })
            again.changed({ memo: "後" })
            await again.save({ memo: "後" }, AUTO)
            expect(env.asked).not.toContain("前")
            expect(db.row?.payload.memo).toBe("後")
        }
    })
    it("★保存した中身に戻したあと、ほかの人が直していたら、そのまま離れても送らない", async () => {
        const { db, open, colleague } = setup()
        const copy = structuredClone(db.row)
        await open().save({ memo: "後" }, PRESSED)
        colleague("同僚")
        const again = open(undefined, copy)
        await again.findNewer()
        again.changed({ memo: "後" })
        expect(await again.save({ memo: "後" }, AUTO)).toEqual({ where: "none" })
        expect(db.row?.payload.memo).toBe("同僚")
    })
    it("★まだ送れていない控えは、戻しただけでも次の保存で送る", async () => {
        const { env, db, device, open } = setup()
        env.online = false
        await open().save({ memo: "圏外" }, AUTO)
        env.online = true
        const again = open()
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "圏外" }, unsent: true })
        expect(again.waiting).toBe(true)
        again.changed({ memo: "圏外" })
        expect(await again.save({ memo: "圏外" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("圏外")
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("だれのものか分からない控えは、自分の控えとして書いたら片付ける", async () => {
        const { device, open } = setup()
        device.set("t:i", { payload: { soukatsu_id: "s", itiran_id: "i", property_id: null, payload: { memo: "昔" } }, savedAt: "2026-01-02T00:00:00.000Z" })
        const saver = open()
        expect(await saver.findNewer()).toMatchObject({ payload: { memo: "昔" }, unsent: true })
        saver.changed({ memo: "昔" })
        await saver.save({ memo: "昔" }, AUTO)
        expect([...device.keys()]).toEqual([KEY])
    })
    it("★ほかの人があとで直していたら、保存済みの古い控えは戻さずに片付ける", async () => {
        const { device, open, colleague } = setup()
        await open().save({ memo: "自分" }, AUTO)
        forgetSaved()
        colleague("同僚")
        expect(await open().findNewer()).toBeNull()
        expect(device.size).toBe(0)
    })
    it("前の版が残した控え（版の記録が無い）は、今までの決まりのまま", async () => {
        const { db, device, open, colleague } = setup()
        const old: DraftRecord = { payload: { soukatsu_id: "s", itiran_id: "i", property_id: null, payload: { memo: "前の版" } }, savedAt: new Date(toTime(OLD) + 1000).toISOString(), owner: "u" }
        device.set(KEY, old)
        const saver = open()
        expect(await saver.findNewer()).toMatchObject({ payload: { memo: "前の版" }, unsent: true })
        saver.changed({ memo: "前の版" })
        expect(await saver.save({ memo: "前の版" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("前の版")

        device.set(KEY, old)
        forgetSaved()
        colleague("同僚")
        expect(await open().findNewer()).toBeNull()
        expect(device.has(KEY)).toBe(true)
    })
})

describe("★書いたそばから端末に残す（画面ごと閉じられて、保存が間に合わないことがある）", () => {
    it("送らずに残し、開き直すと戻って、次の保存で送る", async () => {
        const { env, db, open, memoOn } = setup()
        const saver = open()
        await saver.findNewer()
        await saver.keep({ memo: "書きかけ" })
        expect([memoOn(KEY), env.asked.length, saver.waiting]).toEqual(["書きかけ", 0, false])

        const again = open()
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "書きかけ" }, unsent: true })
        again.changed({ memo: "書きかけ" })
        expect(await again.save({ memo: "書きかけ" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("書きかけ")
    })
    it("★書いたあと元に戻したら、途中の分を控えに残さない", async () => {
        const { device, open } = setup()
        const saver = open()
        await saver.findNewer()
        await saver.keep({ memo: "途中" })
        expect(await saver.save({ memo: "前" }, AUTO)).toEqual({ where: "server" })
        expect(device.get(KEY)).toMatchObject({ payload: { payload: { memo: "前" } }, syncedAt: expect.any(String) })
    })
    it("何も直していない・自動で「良」が入っただけなら、書かない", async () => {
        const { device, open } = setup({ saved: null })
        const saver = open()
        await saver.findNewer()
        const filled = { memo: "", judgments_defaulted: true }
        saver.changed(filled)
        await saver.keep(filled)
        expect(device.size).toBe(0)
    })
    it("★控えを画面に戻し終えるまでは、書かない（まだ送れていない控えを、開いたときの中身でつぶさない）", async () => {
        const { env, device, open, memoOn } = setup({ saved: null })
        env.online = false
        await open().save({ memo: "圏外" }, AUTO)
        const saver = open()
        const filled = { memo: "", judgments_defaulted: true }
        const looking = saver.findNewer()
        void write(saver, { memo: "探し終える前" })
        await write(saver, filled)
        await looking
        await saver.keep(filled)
        expect(memoOn(KEY)).toBe("圏外")

        // 保存済みの中身や「ほかの人の分」に替えている途中も
        device.clear()
        env.online = true
        const mine = open()
        await mine.save({ memo: "自分" }, AUTO)
        const back = open(undefined, null)
        expect(await back.findNewer()).toMatchObject({ payload: { memo: "自分" }, unsent: false })
        await back.keep({ memo: "替わる前" })
        expect(memoOn(KEY)).toBe("自分")
    })
    it("★控えを探している間に書いた分も、探し終えたら端末に残す", async () => {
        const { env, open, memoOn } = setup()
        env.slowLookup = 20
        const saver = open()
        const looking = saver.findNewer()
        void write(saver, { memo: "あ" })
        const keeping = write(saver, { memo: "あい" })
        expect(memoOn(KEY)).toBeUndefined()
        expect(await looking).toBeNull()
        await keeping
        expect(memoOn(KEY)).toBe("あい")
    })
    it("★控えを探している間に、書いて離れても、消えない（探し終えてから送る）", async () => {
        const { env, db, open, memoOn } = setup()
        env.slowLookup = 20
        const saver = open()
        const looking = saver.findNewer()
        const saving = saver.save({ memo: "すぐ戻る" }, AUTO)
        await tick()
        expect(env.asked).toEqual([])
        await looking
        expect(await saving).toEqual({ where: "server" })
        expect([memoOn(KEY), db.row?.payload.memo]).toEqual(["すぐ戻る", "すぐ戻る"])
    })
    it("★控えを探している間に離れても、まだ送れていない控えをつぶさない・送らない（「保存」を押しても同じ）", async () => {
        const { env, device, db, open, memoOn } = setup()
        env.online = false
        await open().save({ memo: "圏外" }, AUTO)
        env.online = true
        env.slowLookup = 20
        for (const how of [AUTO, PRESSED]) {
            const saver = open()
            const looking = saver.findNewer()
            expect(await saver.save({ memo: "探し終える前" }, how)).toEqual({ where: "none" })
            expect(await looking).toMatchObject({ payload: { memo: "圏外" }, unsent: true })
        }
        expect([memoOn(KEY), !!device.get(KEY)?.syncedAt, db.row?.payload.memo]).toEqual(["圏外", false, "前"])
    })
    it("控えを探している間に、何も書かずに離れたら、送らない（「保存」を押したら送る）", async () => {
        const { env, open } = setup()
        env.slowLookup = 20
        const saver = open()
        void saver.findNewer()
        expect(await saver.save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        expect(env.asked).toEqual([])
        void saver.findNewer()
        expect(await saver.save({ memo: "前" }, PRESSED)).toEqual({ where: "server" })
    })
    it("★「良」が自動で入るのと同じ瞬間に書いた分も、書いた分として残す（圏外で書いて読み直しても消えない）", async () => {
        const { env, db, device, open, memoOn, colleague } = setup({ saved: null })
        env.online = false
        const saver = open({ memo: "", judgments_defaulted: false, rows: [{ judgment: "" }, { judgment: "" }] })
        await saver.findNewer()
        const typed = { memo: "書いた", judgments_defaulted: true, rows: [{ judgment: "良" }, { judgment: "良" }] }
        await write(saver, typed)
        expect([memoOn(KEY), device.get(KEY)?.syncedAt]).toEqual(["書いた", undefined])
        expect(await saver.save(typed, AUTO)).toEqual({ where: "device" })
        // ほかの人が開いただけの「良」は、知っている中身のまま
        env.online = true
        colleague("")
        db.row!.payload = { memo: "", judgments_defaulted: true, rows: [{ judgment: "良" }, { judgment: "良" }] }
        expect(await saver.save(typed, AUTO)).toEqual({ where: "server" })
    })
    it("★控えを探している間に「良」が自動で入っただけなら、入る前の中身を控えに残さない", async () => {
        const { env, device, open } = setup({ saved: null })
        env.slowLookup = 20
        const before = { memo: "", judgments_defaulted: false, rows: [{ judgment: "" }] }
        const saver = open(before)
        void saver.findNewer()
        const keeping = [write(saver, before), write(saver, { memo: "", judgments_defaulted: true, rows: [{ judgment: "良" }] })]
        await Promise.all(keeping)
        expect(device.size).toBe(0)
        expect(await saver.save({ memo: "", judgments_defaulted: true, rows: [{ judgment: "良" }] }, AUTO)).toEqual({ where: "server" })
        expect(device.size).toBe(0)
    })
    it("控えを 2 回続けて探しても、あとのほうが終わるまで待つ（開発のときの、React の 2 度がけ）", async () => {
        const { env, open, memoOn } = setup()
        const saver = open()
        const first = saver.findNewer()
        env.slowLookup = 20
        void saver.findNewer()
        await first
        const keeping = write(saver, { memo: "後" })
        await tick()
        expect(memoOn(KEY)).toBeUndefined()
        await keeping
        expect(memoOn(KEY)).toBe("後")
    })
    it("★端末には、書いた順に入る（古い中身があとから入らない）", async () => {
        const { db, device, env, open, memoOn } = setup()
        const saver = open()
        await saver.findNewer()
        // 1 つ目だけ、端末に書くのが遅い
        env.slowDevice = [20, 0]
        void saver.keep({ memo: "1" })
        expect(await saver.save({ memo: "12" }, PRESSED)).toEqual({ where: "server" })
        await new Promise((resolve) => setTimeout(resolve, 30))
        expect([memoOn(KEY), db.row?.payload.memo, !!device.get(KEY)?.syncedAt]).toEqual(["12", "12", true])
    })
    it("★送り終わる瞬間に書き足して、元に戻しても、途中の分を控えに残さない", async () => {
        const { env, device, open } = setup()
        const saver = open()
        await saver.findNewer()
        env.marking = () => { env.marking = null; void saver.keep({ memo: "1+" }) }
        expect(await saver.save({ memo: "1" }, PRESSED)).toEqual({ where: "server" })
        await tick()
        await saver.keep({ memo: "1" })
        expect(await saver.save({ memo: "1" }, AUTO)).toEqual({ where: "server" })
        expect(device.get(KEY)).toMatchObject({ payload: { payload: { memo: "1" } }, syncedAt: expect.any(String) })
    })
    it("★たくさん書いても、もとの中身の印が押し出されない（ほかの人が開いただけで、知らせを出さない）", async () => {
        const { db, open, colleague } = setup()
        const saver = open()
        await saver.findNewer()
        for (let i = 0; i < 400; i++) await saver.keep({ memo: `書${i}` })
        colleague("前")
        expect(await saver.save({ memo: "書399" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("書399")
    })
    it("★端末に残した分にも、送る前の印が付いている（届いたのに返事が来ないまま閉じても、ほかの人の分と取り違えない）", async () => {
        const { env, open } = setup()
        const saver = open()
        await saver.findNewer()
        await saver.keep({ memo: "後" })
        env.replyLost = true
        env.readError = LOST
        await saver.save({ memo: "後" }, AUTO)
        env.replyLost = false
        env.readError = null
        const again = open(undefined, { payload: { memo: "前" }, updatedAt: OLD })
        await again.findNewer()
        expect(await again.save({ memo: "後+" }, AUTO)).toEqual({ where: "server" })
    })
    it("送ったあとに書いた分は、まだ送れていない控えになる", async () => {
        const { env, open, device } = setup()
        const saver = open()
        await saver.findNewer()
        env.slow = true
        const first = saver.save({ memo: "1" }, PRESSED)
        await tick()
        await saver.keep({ memo: "12" })
        env.slow = false
        env.hold[0]()
        expect(await first).toEqual({ where: "server" })
        expect(device.get(KEY)).toMatchObject({ payload: { payload: { memo: "12" } } })
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        expect(await saver.save({ memo: "12" }, AUTO)).toEqual({ where: "server" })
        expect(saver.waiting).toBe(false)
    })
})

it("★送れなかったら、開いている一覧に知らせる（送っている間は「まだ送れていません」と出さないため）", async () => {
    const { env, open } = setup()
    env.slow = true
    env.error = LOST
    const saving = open().save({ memo: "後" }, AUTO)
    await tick()
    const seen: boolean[] = []
    const stop = onFormsChanged(() => seen.push(isSending(KEY)))
    env.hold[0]()
    expect(await saving).toEqual({ where: "device" })
    expect(seen).toEqual([false])
    stop()
})

it("控えには、送る前に「自分が送った中身」の印を残す（返事が来なくても分かるように）", async () => {
    const { env, device, open } = setup()
    env.slow = true
    void open().save({ memo: "後" }, AUTO)
    await tick()
    expect(device.get(KEY)?.base).toEqual({ at: OLD, marks: [contentMark({ memo: "前" }), contentMark({ memo: "後" })] })
    env.hold[0]()
})

describe("届かず、端末にも残せなかったとき", () => {
    it("★端末にも残っていないと分かる答えにする（届かなかったわけは付けない）", async () => {
        const { env, open } = setup()
        const saver = open()
        env.deviceBroken = true
        env.error = LOST
        await write(saver, { memo: "書いた" })
        expect(await saver.save({ memo: "書いた" }, PRESSED)).toEqual({ where: "failed", error: null })
    })
    it("★送っている間に書き足した分も残せず、届かなかったら、送り直しを待つ（前の分が届いても、終わりにしない）", async () => {
        const { env, open } = setup()
        const saver = open()
        env.deviceBroken = true
        env.slow = true
        await write(saver, { memo: "甲" })
        const first = saver.save({ memo: "甲" }, AUTO)
        await vi.waitFor(() => expect(env.hold).toHaveLength(1))
        await write(saver, { memo: "甲乙" })
        const second = saver.save({ memo: "甲乙" }, AUTO)
        await new Promise((resolve) => setTimeout(resolve, 5))
        env.hold.shift()?.()
        expect(await first).toEqual({ where: "server" })
        await vi.waitFor(() => expect(env.hold).toHaveLength(1))
        env.error = LOST
        env.hold.shift()?.()
        expect(await second).toEqual({ where: "failed", error: null })
        expect(saver.waiting).toBe(true)
    })
    it("断られたときは、そのわけを伝える", async () => {
        const { env, open } = setup()
        const saver = open()
        env.deviceBroken = true
        env.error = { message: "JWT expired" }
        await write(saver, { memo: "書いた" })
        expect(await saver.save({ memo: "書いた" }, PRESSED)).toEqual({ where: "failed", error: { message: "JWT expired" } })
    })
})

describe("同じ端末の 2 つのタブで、同じ点検票を書いたとき（端末の控えは 1 つしか無い）", () => {
    /** 開いてから、圏外になる */
    const twoTabs = () => {
        const all = setup()
        const [one, two] = [all.open(), all.open(undefined, undefined, "tab2")]
        all.env.online = false
        /** そのタブに戻ったとき（タブの中の覚えは、タブごとに別） */
        const resend = (saver: DraftSaver<P>, memo: string) => { forgetSaved(); return saver.save({ memo }, AUTO) }
        return { ...all, one, two, resend }
    }
    it("★別のタブの、まだ送れていない分に上書きしない。残せなかったほうには、残せないと答える", async () => {
        const { one, two, memoOn } = twoTabs()
        await write(one, { memo: "甲" })
        expect(await one.save({ memo: "甲" }, AUTO)).toEqual({ where: "device" })
        await write(two, { memo: "乙" })
        expect(await two.save({ memo: "乙" }, PRESSED)).toEqual({ where: "failed", error: null })
        expect(memoOn(KEY)).toBe("甲")
    })
    it.each([["残せたほう", "甲"], ["残せなかったほう", "乙"]])("★電波が戻ったら、%sが先に送っても、もう片方は消えない・選べる", async (_, first) => {
        const { env, db, one, two, resend, memoOn } = twoTabs()
        await write(one, { memo: "甲" })
        await one.save({ memo: "甲" }, AUTO)
        await write(two, { memo: "乙" })
        await two.save({ memo: "乙" }, AUTO)
        env.online = true
        const [a, b, later] = first === "甲" ? [one, two, "乙"] : [two, one, "甲"]
        expect(await resend(a, first)).toEqual({ where: "server" })
        expect(a.waiting).toBe(false)
        expect(await resend(b, later)).toMatchObject({ where: "newer", newer: { payload: { memo: first } }, onDevice: true })
        expect(memoOn(KEY)).toBe(later)
        expect(db.row?.payload.memo).toBe(first)
    })
    /** 乙が、甲の控えから戻して書き足した（控えは「甲+」に替わる） */
    const continued = async () => {
        const all = setup()
        const one = all.open()
        all.env.online = false
        await write(one, { memo: "甲" })
        await one.save({ memo: "甲" }, AUTO)
        forgetSaved()
        const two = all.open(undefined, undefined, "tab2")
        expect(await two.findNewer()).toMatchObject({ payload: { memo: "甲" }, unsent: true })
        two.changed({ memo: "甲" })
        await write(two, { memo: "甲+" })
        expect(await two.save({ memo: "甲+" }, AUTO)).toEqual({ where: "device" })
        expect(all.memoOn(KEY)).toBe("甲+")
        return { ...all, one, two }
    }
    it("★控えが別のタブの分に替わっていたら、「端末に残っている」と言わない。その控えに、ぶつかった印も付けない", async () => {
        const { env, device, one, colleague, memoOn } = await continued()
        env.online = true
        colleague("同僚")
        expect(await one.save({ memo: "甲" }, AUTO)).toMatchObject({ where: "newer", onDevice: false })
        expect(memoOn(KEY)).toBe("甲+")
        expect(device.get(KEY)?.base?.clash).toBeUndefined()
        expect(await one.takeTheirs()).toEqual({ memo: "同僚" })
        expect(memoOn(KEY)).toBe("甲+")
    })
    it("★控えが別のタブの分に替わっていても、送れたら終わり（送り直し続けない）。続きを書いたほうは、知らせずに送れる", async () => {
        const { env, db, one, two } = await continued()
        env.online = true
        expect(await one.save({ memo: "甲" }, AUTO)).toEqual({ where: "server" })
        expect(one.waiting).toBe(false)
        forgetSaved()
        expect(await two.save({ memo: "甲+" }, AUTO)).toEqual({ where: "server" })
        expect(db.row?.payload.memo).toBe("甲+")
    })
    it("★送っている間に、別のタブが控えを替えても、送れたほうは終わり", async () => {
        const { env, device, open } = setup()
        const one = open()
        await write(one, { memo: "甲" })
        env.marking = () => {
            const now = device.get(KEY)
            if (now) device.set(KEY, { ...now, payload: { ...(now.payload as DraftBody), payload: { memo: "甲+" } }, tab: "tab2" })
        }
        expect(await one.save({ memo: "甲" }, AUTO)).toEqual({ where: "server" })
        expect(one.waiting).toBe(false)
    })
})
