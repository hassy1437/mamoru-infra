import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { baseFrom, canReplaceDraft, clashedRecord, draftKey, syncedRecord, toTime, type DraftBase, type DraftBody, type DraftRecord } from "@/lib/draft-rules"
import { forgetSaved, onFormsChanged } from "@/lib/last-saved"
import { inTurn } from "@/lib/send-lane"
import { holdForm, holdSending, lastSentAt, onSendingChanged, sendDrafts, sendingEnded, sendingNow, type DraftPorts, type SendReason } from "@/lib/send-drafts"

/** 端末に残った点検票を、まとめて送る。★偽のサーバーは本物と同じく、版（保存の時刻）が合うときだけ書き換える */
const SHOKAKI = "inspection_shokaki_bekki1"
const SHOKASEN = "inspection_shokasen_bekki2"
const FOAM = "inspection_foam_bekki5"
const OLD = "2026-01-01T00:00:00.000Z"
const LATER = "2026-01-02T00:00:00.000Z"
const LOST = { message: "TypeError: Failed to fetch" }
const DENIED = { message: "permission denied for table" }
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

/** 試すたびに点検を替える（断られた回数を、画面を開いている間おぼえているため） */
let trial = 0

function setup() {
    const itiran = `i${++trial}`
    const device = new Map<string, DraftRecord>()
    const db = new Map<string, { payload: unknown; updatedAt: string }>()
    const env = { online: true, signedIn: "me" as string | null, errors: {} as Record<string, { message: string } | undefined>, asked: [] as string[], beforeWrite: null as ((table: string) => void) | null }
    const key = (table: string, owner: string | null = "me", i = itiran) => draftKey(table, i, owner)
    const store = {
        load: async (k: string) => device.get(k) ?? null,
        save: async (k: string, body: DraftBody, owner: string | null, base: DraftBase, synced = false) => {
            if (!canReplaceDraft(device.get(k), base, "here")) return false
            const now = new Date().toISOString()
            device.set(k, structuredClone({ payload: body, savedAt: now, base, tab: "here", ...(owner ? { owner } : {}), ...(synced ? { syncedAt: now } : {}) }))
            return true
        },
        markSynced: async (k: string, body: DraftBody, updatedAt: string) => {
            const next = syncedRecord(device.get(k), body, updatedAt, new Date().toISOString())
            if (next) device.set(k, next)
            return !!next
        },
        markClashed: async (k: string) => {
            const next = clashedRecord(device.get(k))
            if (next) device.set(k, next)
        },
        remove: async (keys: readonly string[]) => { for (const k of keys) device.delete(k) },
    }
    const ports: DraftPorts = {
        list: async () => [...device].map(([k, record]) => ({ key: k, record: structuredClone(record) })),
        store,
        tab: "here",
        signedIn: () => env.signedIn,
        serverOf: (table, i) => ({
            online: () => env.online,
            writeIf: async (row, at) => {
                env.asked.push(table)
                env.beforeWrite?.(table)
                const error = env.errors[table]
                if (error) return { written: false, error }
                const now = db.get(`${table}:${i}`)
                const same = at === null ? !now : !!now && toTime(now.updatedAt) === toTime(at)
                if (same) db.set(`${table}:${i}`, structuredClone({ payload: row.payload, updatedAt: row.updated_at }))
                return { written: same, error: null }
            },
            read: async () => ({ saved: structuredClone(db.get(`${table}:${i}`) ?? null), error: null }),
        }),
    }
    /** 圏外で書いた控え（サーバーの版 at をもとに書いた） */
    const wrote = (table: string, memo: string, over: Partial<DraftRecord> = {}, owner: string | null = "me", i = itiran) => {
        const body: DraftBody = { soukatsu_id: "s", itiran_id: i, property_id: "p", payload: { memo } }
        device.set(key(table, owner, i), { payload: body, savedAt: minutesAgo(5), tab: "before", ...(owner ? { owner } : {}), base: baseFrom(null, [{ memo: "" }]), ...over })
    }
    const inDb = (table: string, i = itiran) => (db.get(`${table}:${i}`)?.payload as { memo: string } | undefined)?.memo ?? null
    const send = (reason: SendReason = "arrived") => sendDrafts(ports, "me", reason)
    return { itiran, device, db, env, key, ports, wrote, inDb, send }
}

beforeEach(() => forgetSaved())

describe("まとめて送る", () => {
    it("★開き直さなくても、書いた点検票が全部サーバーに入り、「保存済み」になる", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.db.set(`${SHOKASEN}:${t.itiran}`, { payload: { memo: "前" }, updatedAt: OLD })
        t.wrote(SHOKASEN, "二枚目", { base: baseFrom(OLD, [{ memo: "前" }]) })
        t.wrote(FOAM, "ほかの点検", {}, "me", `${t.itiran}x`)
        expect(await t.send()).toEqual({ sent: 3, cut: false, refused: null, later: false })
        expect([t.inDb(SHOKAKI), t.inDb(SHOKASEN), t.inDb(FOAM, `${t.itiran}x`)]).toEqual(["一枚目", "二枚目", "ほかの点検"])
        expect([...t.device.values()].every((r) => r.syncedAt)).toBe(true)
        // もう送るものが無い
        t.env.asked.length = 0
        expect(await t.send()).toEqual({ sent: 0, cut: false, refused: null, later: false })
        expect(t.env.asked).toEqual([])
    })
    it("送る行に、点検・総括表・物件の ID が入る", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        await t.send()
        expect(t.device.get(t.key(SHOKAKI))?.payload).toMatchObject({ soukatsu_id: "s", itiran_id: t.itiran, property_id: "p" })
    })
    it("★ほかの人の分・だれのものか分からない分・知らない表は送らない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "別の人", {}, "other")
        t.wrote(SHOKASEN, "不明", {}, null)
        t.wrote("users", "表でない")
        expect(await t.send("asked")).toEqual({ sent: 0, cut: false, refused: null, later: false })
        expect(t.env.asked).toEqual([])
        expect(sendingNow()).toBe("no")
    })
    it("★ほかの人があとから保存していたら、消さずに止める。次からは送らない（選ぶのは本人）", async () => {
        const t = setup()
        t.db.set(`${SHOKAKI}:${t.itiran}`, { payload: { memo: "同僚" }, updatedAt: LATER })
        t.wrote(SHOKAKI, "自分", { base: baseFrom(OLD, [{ memo: "前" }]) })
        t.wrote(FOAM, "二枚目")
        expect(await t.send()).toEqual({ sent: 1, cut: false, refused: null, later: false })
        expect([t.inDb(SHOKAKI), t.inDb(FOAM)]).toEqual(["同僚", "二枚目"])
        expect(t.device.get(t.key(SHOKAKI))).toMatchObject({ payload: { payload: { memo: "自分" } }, base: { clash: true } })
        t.env.asked.length = 0
        await t.send("asked")
        expect(t.env.asked).toEqual([])
    })
    it("前に届いていて返事だけ来なかった分は、書き直さずに「保存済み」にする", async () => {
        const t = setup()
        t.db.set(`${SHOKAKI}:${t.itiran}`, { payload: { memo: "自分" }, updatedAt: LATER })
        t.wrote(SHOKAKI, "自分", { base: baseFrom(OLD, [{ memo: "前" }]) })
        expect((await t.send()).sent).toBe(1)
        expect(t.db.get(`${SHOKAKI}:${t.itiran}`)?.updatedAt).toBe(LATER)
        expect(t.device.get(t.key(SHOKAKI))?.syncedAt).toBeTruthy()
    })
    it("版の記録が無い、前の版の控えは送らない（開いて確かめてもらう）", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "前の版", { base: undefined })
        await t.send("asked")
        expect(t.env.asked).toEqual([])
    })
})

describe("送れないとき", () => {
    it("★届かなければ、そこでやめる。控えは残る", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.wrote(SHOKASEN, "二枚目")
        t.env.errors[SHOKAKI] = LOST
        expect(await t.send()).toEqual({ sent: 0, cut: true, refused: null, later: false })
        expect(t.env.asked).toEqual([SHOKAKI])
        expect([...t.device.values()].some((r) => r.syncedAt)).toBe(false)
        t.env.errors = {}
        expect((await t.send()).sent).toBe(2)
    })
    it("★断られたものは飛ばして、ほかを送る。間をおいて試すのは 3 回まで", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.wrote(SHOKASEN, "二枚目")
        t.env.errors[SHOKAKI] = DENIED
        expect(await t.send()).toEqual({ sent: 1, cut: false, refused: DENIED, later: false })
        const times = () => t.env.asked.filter((table) => table === SHOKAKI).length
        for (let i = 0; i < 5; i++) await t.send("waiting")
        expect(times()).toBe(3)
        // 開いた・電波が戻った・押したときは、数え直す
        await t.send("arrived")
        await t.send("waiting")
        expect(times()).toBe(5)
        expect((await t.send("asked")).refused).toEqual(DENIED)
        t.env.errors = {}
        expect((await t.send("asked")).sent).toBe(1)
        expect(t.inDb(SHOKAKI)).toBe("一枚目")
    })
    it("★失敗の知らせで、また送り始めない（回り続けない）", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.env.errors[SHOKAKI] = LOST
        let told = 0
        const stop = onFormsChanged(() => { told++ })
        await t.send()
        await new Promise((resolve) => setTimeout(resolve, 50))
        stop()
        expect(t.env.asked).toHaveLength(1)
        expect(told).toBeGreaterThan(0)
    })
})

describe("ほかの所と取り合わない", () => {
    it("★いま開いている点検票は、その画面に任せる。閉じたら送る", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "開いている")
        const close = holdForm(t.key(SHOKAKI))
        await t.send("asked")
        expect(t.env.asked).toEqual([])
        close()
        expect((await t.send()).sent).toBe(1)
    })
    it("★別のタブで書いたばかりのものは待つ（途中の中身を送らない）。押したときは送る", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "書いている途中", { savedAt: new Date().toISOString() })
        // 少し待って、もう一度送る（圏外で画面を移ると、前の画面が別のタブに見える）
        expect(await t.send()).toMatchObject({ sent: 0, later: true })
        expect(t.env.asked).toEqual([])
        expect(await t.send("asked")).toMatchObject({ sent: 1, later: false })
        t.wrote(SHOKASEN, "11 秒前", { savedAt: new Date(Date.now() - 11_000).toISOString() })
        expect((await t.send()).sent).toBe(1)
        t.wrote(FOAM, "このタブで書いた", { savedAt: new Date().toISOString(), tab: "here" })
        expect((await t.send()).sent).toBe(1)
    })
    it("★閉じたばかりの点検票が自分で送り終えたら、二重に送らない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        let finish = () => {}
        const own = inTurn(t.key(SHOKAKI), () => new Promise<void>((resolve) => { finish = resolve }))
        const all = t.send()
        await new Promise((resolve) => setTimeout(resolve, 30))
        const record = t.device.get(t.key(SHOKAKI))!
        t.device.set(t.key(SHOKAKI), syncedRecord(record, record.payload, LATER, LATER)!)
        finish()
        await own
        expect((await all).sent).toBe(0)
        expect(t.env.asked).toEqual([])
    })
    it("送っている間に消した（ログアウトの窓）ものは、送らない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.wrote(SHOKASEN, "二枚目")
        t.env.beforeWrite = () => { t.device.delete(t.key(SHOKASEN)) }
        expect((await t.send()).sent).toBe(1)
        expect([t.inDb(SHOKASEN), t.device.has(t.key(SHOKASEN))]).toEqual([null, false])
    })
    it("★自分の控えが無くなっていたら、だれのものか分からない控えを代わりに送らない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "自分")
        t.wrote(SHOKAKI, "持ち主が分からない", {}, null)
        const list = t.ports.list
        t.ports.list = async () => { const all = await list(); t.device.delete(t.key(SHOKAKI)); return all }
        expect((await t.send("asked")).sent).toBe(0)
        expect(t.env.asked).toEqual([])
    })
    it("端末の保存先を使えなければ、何もしない", async () => {
        const t = setup()
        t.ports.list = async () => { throw new Error("no storage") }
        expect(await t.send()).toEqual({ sent: 0, cut: false, refused: null, later: false })
        expect(t.env.asked).toEqual([])
    })
})

describe("ログアウト", () => {
    it("★ログアウトの途中は送らない。やめたら、また送る", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        const release = holdSending()
        expect((await t.send("asked")).sent).toBe(0)
        expect(t.env.asked).toEqual([])
        release()
        release()
        expect((await t.send()).sent).toBe(1)
    })
    it("★送っている途中で始めたら、いまの 1 枚で止める。待っている間に消したものは、端末にもサーバーにも戻らない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.wrote(SHOKASEN, "二枚目")
        let release = () => {}
        t.env.beforeWrite = () => { release = holdSending() }
        const all = t.send()
        await sendingEnded()
        t.device.delete(t.key(SHOKASEN))
        release()
        expect((await all).sent).toBe(1)
        await t.send()
        expect([t.inDb(SHOKAKI), t.inDb(SHOKASEN), t.device.has(t.key(SHOKASEN))]).toEqual(["一枚目", null, false])
    })
    it("★ログインしていない・別の人に替わったら送らない（押したときは、わけを返す）", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        for (const who of [null, "other"]) {
            t.env.signedIn = who
            expect((await t.send("asked")).refused?.message).toContain("invalid session token")
        }
        expect(t.env.asked).toEqual([])
    })
})

describe("画面へ知らせる", () => {
    it("★間をおいて試すときは、ボタンの表示を変えない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        const seen: string[] = []
        const stop = onSendingChanged(() => seen.push(sendingNow()))
        t.env.errors[SHOKAKI] = LOST
        await t.send("waiting")
        expect(seen).toEqual(["quiet", "no"])
        await t.send("arrived")
        expect(seen.slice(2)).toEqual(["shown", "no"])
        stop()
    })
    it("★送っている間は一覧を動かさないので、終わってから知らせる", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        const at: string[] = []
        const stop = onFormsChanged(() => at.push(sendingNow()))
        await t.send()
        stop()
        expect(at.at(-1)).toBe("no")
    })
    it("ログアウトの途中・開いている点検票だけのときは、「送っています」と出さない", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        const seen: string[] = []
        const stop = onSendingChanged(() => seen.push(sendingNow()))
        const release = holdSending()
        await t.send()
        release()
        const close = holdForm(t.key(SHOKAKI))
        await t.send()
        close()
        stop()
        expect(seen).toEqual([])
    })
    it("同時に頼まれても、送るのは 1 回。送れたときだけ、時刻が進む", async () => {
        const t = setup()
        const before = lastSentAt()
        await t.send()
        expect(lastSentAt()).toBe(before)
        t.wrote(SHOKAKI, "一枚目")
        const seen: string[] = []
        const stop = onSendingChanged(() => seen.push(sendingNow()))
        let pressed: ReturnType<typeof t.send> | null = null
        t.env.beforeWrite = () => { pressed = t.send("asked") }
        const waiting = t.send("waiting")
        await waiting
        stop()
        expect(await pressed).toBe(await waiting)
        expect(t.env.asked).toEqual([SHOKAKI])
        expect(seen).toEqual(["quiet", "shown", "no"])
        expect(lastSentAt()).toBeGreaterThan(before)
    })
})

describe("送っている途中で「送る」を押す", () => {
    it("★自動の分が「書いている途中かもしれない」と飛ばしていたら、続けて送る（押しても、何も起きなかった）", async () => {
        const t = setup()
        t.wrote(SHOKAKI, "一枚目")
        t.wrote(SHOKASEN, "いま別のタブで", { tab: "別のタブ", savedAt: new Date().toISOString() })
        let pressed: ReturnType<typeof t.send> | null = null
        t.env.beforeWrite = () => { pressed ??= t.send("asked") }
        expect(await t.send()).toMatchObject({ sent: 1, later: true })
        expect(t.env.asked).toEqual([SHOKAKI])
        expect(await pressed).toMatchObject({ sent: 1, later: false })
        expect(t.env.asked).toEqual([SHOKAKI, SHOKASEN])
    })
})

describe("画面とのつながり", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
    it("★「確かめました」で保存し、保存できてから、行ける所だけ「次へ」を出す", () => {
        for (const f of ["shokaki-bekki1-form", "bekki-result-form-base"]) {
            const src = read(`src/components/${f}.tsx`)
            expect(src, f).toContain("onConfirm={() => { markConfirmed(); saveConfirmed() }}")
            expect(src, f).toContain('next={remind && confirmation !== "todo" && !confirming ? nextForm.go : null}')
            expect(src, f).toMatch(/<SaveNotice [^\n]* next=\{nextForm\} /)
        }
    })
    it("★「確かめました」を押したら、前の「保存」の知らせを消す（保存できる前に「次へ」が出ない）。圏外なら、保存のあとに知らせを出す（次へ進めないわけが、帯には出ない）", () => {
        const src = read("src/hooks/use-form-saving.ts")
        expect(src).toContain("const saveConfirmed = useCallback(() => { setSaveNotice(null); setConfirming(true); setConfirms((n) => n + 1) }, [])")
        expect(src).toMatch(/const where = await persistDraft\(false\)[\s\S]{0,260}if \(where === "device"\) setSaveNotice\(\{ at: Date\.now\(\), where \}\)/)
    })
    it("★失敗のわけは、押すボタンの上に 2 行まで。押しても、ページのいちばん下へ飛ばない", () => {
        const src = read("src/components/form-action-bar.tsx")
        expect(src).toContain('"line-clamp-2"')
        expect(src).not.toContain("scrollHeight, behavior")
        expect(src.indexOf("<BarError")).toBeGreaterThan(0)
        expect(src.indexOf("<BarError")).toBeLessThan(src.indexOf("<RowFinderButton"))
    })
    it("★開いたとき・電波が戻ったとき・一覧と結果出力に着いたときに送る（開き直すと「電波が戻った」の知らせは来ない）", () => {
        const src = read("src/components/device-copies-keeper.tsx")
        expect(src).toContain('next = setTimeout(run, COMPARE_DELAY_MS, "arrived")')
        expect(src).toContain('resend: (_quiet, back) => run(back ? "arrived" : "waiting")')
        expect(src).toContain('if (SHOWS_FORMS.test(pathname)) void send("arrived")')
    })
    it("★ログアウトの間は送らない。途中の 1 枚が終わってから、残っているものを数える", () => {
        const src = read("src/components/logout-flow.tsx")
        expect(src).toContain("const leaving = busy || leftovers !== null")
        expect(src).toContain("(leaving ? holdSending() : undefined)")
        expect(src.indexOf("sendingEnded()")).toBeLessThan(src.indexOf("reconcileDrafts(client"))
    })
    it("★読み直すのは、一覧と結果出力だけ（ほかの画面は、読み直しに失敗すると入力が消える）", () => {
        expect(read("src/hooks/use-send-drafts.ts")).not.toContain("useRouter")
        expect(read("src/components/device-copies-keeper.tsx")).not.toContain("useRouter")
    })
    it("★結果出力は、読んだ保存の時刻より新しい保存があれば読み直す。何か押したあとと、読み直しても古いままのときは、ボタンにする", () => {
        const page = read("src/app/inspection/[id]/itiran/[itiranId]/output/page.tsx")
        expect(page).toContain("const { payloads: bekkiPayloads, savedAt, unread } = await loadBekkiForms(")
        expect(page).toContain("<OutputFreshness itiranId={itiranId} savedAt={savedAt} unread={unread.length > 0} list={`/inspection/${id}/itiran/${itiranId}`} />")
        const src = read("src/components/output-freshness.tsx")
        expect(src).toContain("() => notShownYet(allLastSaved(), ownerId, itiranId, savedAt)")
        expect(src).toContain('if (batch !== "no" || !behind || pressed || tried.current === behind) return')
        expect(src).toContain("const stale = behind > 0\n")
        // ★中身が古い・足りない間に押したボタンは、前の中身で動いてしまう（納品は取り消せない）。何か押したあとでも同じ
        expect(src).toContain('const sending = batch === "shown" || left.sending\n')
        expect(src).toContain("const holds = sending || refreshing || left.waiting > 0 || unread || stale\n")
        // ★文字に触っただけで「何か押した」に数えない。この画面の外（メニュー・ログアウト）と、開いている窓の中は止めない（閉じられなくなる）
        expect(src).toContain('event.target.closest("button, input, label") : null')
        expect(src).toContain("if (!button || panel.current?.contains(button) || !panel.current?.parentElement?.contains(button)) return\n")
        expect(src).toContain("if (!holds) return setPressed(true)\n")
        expect(src).toContain('if (button.closest(\'[role="dialog"]\')) return\n')
        // ★送れていないもの・読めなかったものがあるときは、わけと、次に押すものを出す
        expect(src).toContain("else if (left.waiting > 0) shown = (")
        expect(src).toContain("else if (unread) shown = (")
        // ★知らせが出ている間は、チャットの丸いボタンを隠す（押すところに重なる）
        expect(src).toMatch(/if \(!holds\) return\n\s*document\.body\.classList\.add\("save-notice-open"\)\n\s*return \(\) => document\.body\.classList\.remove\("save-notice-open"\)/)
        // ★読み直しに時間がかかっても、途中で押せるようにしない（納品の途中で、画面ごと開き直してしまう）。わけは出す
        expect(src).toContain("{slow && <span")
    })

    it("★控え・ほかの人の分を画面に入れるときは、その場で描き終える（あとに回すと、入れる前の中身で控えを上書きする）", () => {
        for (const file of ["src/components/shokaki-bekki1-form.tsx", "src/components/bekki-result-form-base.tsx"]) {
            expect(read(file), file).toMatch(/flushSync\(\(\) => \{\n\s*fill\(found\.payload\)\n\s*showRestored\(found\)\n\s*\}\)/)
        }
        expect(read("src/hooks/use-form-saving.ts")).toContain("if (theirs) flushSync(() => latest.current.fill(theirs))\n")
    })
})
