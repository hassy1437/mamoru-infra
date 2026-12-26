import { beforeEach, describe, expect, it } from "vitest"
import { syncedRecord, type DraftBody, type DraftRecord } from "@/lib/draft-rules"
import { DraftSaver } from "@/lib/draft-saver"
import { forgetSaved } from "@/lib/last-saved"

type P = { memo: string; judgments_defaulted?: boolean }
type Row = DraftBody & { updated_at: string }

const KEY = "t:i@u"
const OLD = "2026-01-01T00:00:00.000Z"
const LATER = "2026-01-02T00:00:00.000Z"
const AUTO = { byUser: false }
const PRESSED = { byUser: true }

function setup({ saved = { memo: "前" }, savedAt = OLD, serverAt = savedAt }: { saved?: P | null; savedAt?: string | null; serverAt?: string | null } = {}) {
    const device = new Map<string, DraftRecord>()
    const env = { online: true, serverAt, deviceBroken: false, readable: true, sent: [] as Row[], hold: [] as ((r: { error: { message: string } | null }) => void)[], slow: false, error: null as { message: string } | null }
    const store = {
        load: async (key: string) => device.get(key) ?? null,
        save: async (key: string, body: DraftBody, owner: string | null) => {
            if (env.deviceBroken) throw new Error("no storage")
            device.set(key, { payload: body, savedAt: new Date().toISOString(), ...(owner ? { owner } : {}) })
        },
        markSynced: async (key: string, body: DraftBody) => {
            const next = syncedRecord(device.get(key), body, new Date().toISOString())
            if (next) device.set(key, next)
            return !!next
        },
        remove: async (keys: readonly string[]) => { for (const key of keys) device.delete(key) },
    }
    const server = {
        online: () => env.online,
        savedAt: async () => (env.readable ? { updatedAt: env.serverAt } : null),
        upsert: (row: Row) => {
            env.sent.push(row)
            if (env.slow) return new Promise<{ error: { message: string } | null }>((resolve) => env.hold.push(resolve))
            return Promise.resolve({ error: env.error })
        },
    }
    const form = { table: "t", itiranId: "i", soukatsuId: "s", propertyId: null, owner: "u", savedPayload: saved, savedUpdatedAt: savedAt }
    const open = (payload: P) => new DraftSaver<P>(form, payload, store, server)
    const memoOn = (key: string) => (device.get(key)?.payload as { payload: P } | undefined)?.payload.memo
    return { env, device, open, memoOn }
}
/** 送信が始まるまで進める */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => forgetSaved())

describe("何も直していないとき", () => {
    it("画面が最新なら、控えを作らずに送る（保存の時刻は進む）", async () => {
        const { env, device, open } = setup()
        expect(await open({ memo: "前" }).save({ memo: "前" }, AUTO)).toEqual({ where: "server" })
        expect(Date.parse(env.sent[0].updated_at)).toBeGreaterThan(Date.parse(OLD))
        expect(device.size).toBe(0)
    })
    it("★サーバーのほうが新しければ、送らない", async () => {
        const { env, open } = setup({ serverAt: LATER })
        expect(await open({ memo: "前" }).save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        expect(env.sent).toEqual([])
    })
    it("★サーバーの時刻を読めなければ、送らない", async () => {
        const { env, open } = setup()
        env.readable = false
        expect(await open({ memo: "前" }).save({ memo: "前" }, AUTO)).toEqual({ where: "none" })
        expect(env.sent).toEqual([])
    })
    it("★新しい点検票に自動で入る「良」は、直したに数えない", async () => {
        const { device, env, open } = setup({ saved: null, savedAt: null, serverAt: LATER })
        const saver = open({ memo: "" })
        const filled = { memo: "", judgments_defaulted: true }
        saver.changed(filled)
        expect(await saver.save(filled, AUTO)).toEqual({ where: "none" })
        expect(device.size).toBe(0)
        expect(env.sent).toEqual([])
    })
    it("本人が押したときは送り、圏外なら控えに残す", async () => {
        const { env, open, memoOn } = setup({ serverAt: LATER })
        expect(await open({ memo: "前" }).save({ memo: "前" }, PRESSED)).toEqual({ where: "server" })
        env.online = false
        expect(await open({ memo: "前" }).save({ memo: "前" }, PRESSED)).toEqual({ where: "device" })
        expect(memoOn(KEY)).toBe("前")
    })
})

describe("直したとき", () => {
    it("サーバーに入ったら、控えに保存済みの印が付く", async () => {
        const { device, open } = setup()
        expect(await open({ memo: "前" }).save({ memo: "後" }, AUTO)).toEqual({ where: "server" })
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("★「電波あり」のまま届かなかったときは、端末に残したと返す（端末にも残せなければ、失敗と返す）", async () => {
        const { env, open, memoOn, device } = setup()
        for (const message of ["TypeError: Failed to fetch", "TypeError: Load failed", "NetworkError when attempting to fetch resource."]) {
            env.error = { message }
            expect(await open({ memo: "前" }).save({ memo: message }, AUTO)).toEqual({ where: "device" })
            expect(memoOn(KEY)).toBe(message)
            expect(device.get(KEY)?.syncedAt).toBeUndefined()
        }
        env.deviceBroken = true
        expect((await open({ memo: "前" }).save({ memo: "後" }, AUTO)).where).toBe("failed")
    })
    it("サーバーが断ったときは、端末に残っていても失敗と返す（待っても入らない）", async () => {
        const { env, open } = setup()
        env.error = { message: "new row violates row-level security policy" }
        expect(await open({ memo: "前" }).save({ memo: "後" }, AUTO)).toEqual({ where: "failed", error: env.error })
    })
    it("★送っているあいだに入力が増えたら、印を付けない。次の保存で付く", async () => {
        const { env, device, open, memoOn } = setup()
        const saver = open({ memo: "前" })
        env.slow = true
        const first = saver.save({ memo: "あ" }, AUTO)
        await tick()
        env.online = false
        expect(await saver.save({ memo: "あい" }, AUTO)).toEqual({ where: "device" })
        env.hold[0]({ error: null })
        await first
        expect(memoOn(KEY)).toBe("あい")
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        env.online = true
        env.slow = false
        await saver.save({ memo: "あい" }, AUTO)
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("★送っているあいだに増えた入力を、送った中身に戻しても、控えに増えた分を残さない", async () => {
        const { env, open, memoOn } = setup()
        const saver = open({ memo: "前" })
        env.slow = true
        const first = saver.save({ memo: "あ" }, AUTO)
        await tick()
        env.online = false
        await saver.save({ memo: "あい" }, AUTO)
        env.hold[0]({ error: null })
        await first
        await saver.save({ memo: "あ" }, AUTO)
        expect(memoOn(KEY)).toBe("あ")
    })
    it("★送信が 2 本重なり、古いほうがあとに終わったら、印を付けずに次の保存で送り直す", async () => {
        const { env, device, open } = setup()
        const saver = open({ memo: "前" })
        env.slow = true
        const first = saver.save({ memo: "あ" }, AUTO)
        await tick()
        const second = saver.save({ memo: "あい" }, AUTO)
        await tick()
        env.hold[1]({ error: null })
        await second
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        env.hold[0]({ error: null })
        await first
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        env.slow = false
        await saver.save({ memo: "あい" }, AUTO)
        expect(env.sent.map((r) => (r.payload as P).memo)).toEqual(["あ", "あい", "あい"])
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("★送っているあいだに控えが消えたら（ログアウトなど）、作り直さない", async () => {
        const { env, device, open } = setup()
        env.slow = true
        const saving = open({ memo: "前" }).save({ memo: "後" }, AUTO)
        await tick()
        device.clear()
        env.hold[0]({ error: null })
        await saving
        expect(device.size).toBe(0)
    })
    it("サーバーが断ったら、印の無い控えが残る", async () => {
        const { env, device, open } = setup()
        env.error = { message: "x" }
        expect(await open({ memo: "前" }).save({ memo: "後" }, AUTO)).toEqual({ where: "failed", error: { message: "x" } })
        expect(device.get(KEY)?.syncedAt).toBeUndefined()
        expect(device.has(KEY)).toBe(true)
    })
    it("★圏外で端末にも残せなければ、残したと言わない。電波があればサーバーへは送る", async () => {
        const { env, open } = setup()
        env.deviceBroken = true
        expect(await open({ memo: "前" }).save({ memo: "後" }, AUTO)).toEqual({ where: "server" })
        env.online = false
        expect(await open({ memo: "前" }).save({ memo: "後2" }, AUTO)).toEqual({ where: "failed", error: null })
    })
    it("★圏外で書いたあと元の中身に戻しても、控えに書き足した分を残さない", async () => {
        const { env, open, memoOn } = setup()
        env.online = false
        const saver = open({ memo: "前" })
        await saver.save({ memo: "後" }, AUTO)
        await saver.save({ memo: "前" }, AUTO)
        expect(memoOn(KEY)).toBe("前")
    })
})

describe("「戻る」や圏外で、少し前の画面を開いたとき", () => {
    it("★保存した中身に戻し、そのまま離れても古い中身を送らない（控えが先に消えていても）", async () => {
        for (const lost of [false, true]) {
            forgetSaved()
            const { env, device, open } = setup()
            await open({ memo: "前" }).save({ memo: "後" }, PRESSED)
            env.serverAt = env.sent[0].updated_at
            if (lost) device.clear()
            const again = open({ memo: "前" })
            const found = await again.findNewer()
            expect(found).toMatchObject({ payload: { memo: "後" }, unsent: false })
            again.changed({ memo: "後" })
            await again.save({ memo: "後" }, AUTO)
            expect(env.sent.map((r) => (r.payload as P).memo)).not.toContain("前")
        }
    })
    it("★保存した中身に戻したあと、ほかの人が直していたら、そのまま離れても送らない", async () => {
        const { env, open } = setup()
        await open({ memo: "前" }).save({ memo: "後" }, PRESSED)
        env.serverAt = "2099-01-01T00:00:00+00:00"
        const again = open({ memo: "前" })
        await again.findNewer()
        again.changed({ memo: "後" })
        expect(await again.save({ memo: "後" }, AUTO)).toEqual({ where: "none" })
        expect(env.sent).toHaveLength(1)
    })
    it("★まだ送れていない控えを戻したあと、元の中身に直したら、控えもその中身になる", async () => {
        const { env, open, memoOn } = setup()
        env.online = false
        await open({ memo: "前" }).save({ memo: "圏外" }, AUTO)
        const again = open({ memo: "前" })
        await again.findNewer()
        again.changed({ memo: "圏外" })
        await again.save({ memo: "前" }, AUTO)
        expect(memoOn(KEY)).toBe("前")
    })
    it("★まだ送れていない控えは、戻しただけでも次の保存で送る", async () => {
        const { env, device, open } = setup()
        env.online = false
        await open({ memo: "前" }).save({ memo: "圏外" }, AUTO)
        env.online = true
        const again = open({ memo: "前" })
        expect(await again.findNewer()).toMatchObject({ payload: { memo: "圏外" }, unsent: true })
        again.changed({ memo: "圏外" })
        expect(await again.save({ memo: "圏外" }, AUTO)).toEqual({ where: "server" })
        expect((env.sent[0].payload as P).memo).toBe("圏外")
        expect(device.get(KEY)?.syncedAt).toBeTruthy()
    })
    it("だれのものか分からない控えは、自分の控えとして書いたら片付ける", async () => {
        const { device, open } = setup()
        device.set("t:i", { payload: { soukatsu_id: "s", itiran_id: "i", property_id: null, payload: { memo: "昔" } }, savedAt: LATER })
        const saver = open({ memo: "前" })
        expect(await saver.findNewer()).toMatchObject({ payload: { memo: "昔" }, unsent: true })
        saver.changed({ memo: "昔" })
        await saver.save({ memo: "昔" }, AUTO)
        expect([...device.keys()]).toEqual([KEY])
    })
    it("★ほかの人があとで直していたら、保存済みの古い控えは戻さずに片付ける", async () => {
        const { device, open } = setup({ saved: { memo: "同僚" }, savedAt: "2026-03-01T00:00:00+00:00" })
        device.set(KEY, { payload: { soukatsu_id: "s", itiran_id: "i", property_id: null, payload: { memo: "自分" } }, savedAt: LATER, syncedAt: LATER, owner: "u" })
        expect(await open({ memo: "同僚" }).findNewer()).toBeNull()
        expect(device.size).toBe(0)
    })
})
