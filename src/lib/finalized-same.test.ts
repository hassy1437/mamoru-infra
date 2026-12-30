import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fetchFinalizedSame } from "@/lib/finalized-same"
import { CHECK_MS } from "@/lib/report-check"
import type { AppSupabaseClient } from "@/lib/supabase/server"

type Reply = { data?: unknown; error?: { message: string }; status?: number } | "hang"
/** preview_finalization・soukatsu_finalizations・inspection_soukatsu の順に答える */
function db(...replies: Reply[]) {
    const asked: string[] = []
    const answer = (name: string) => {
        const reply = replies[asked.push(name) - 1]
        const q = {
            select: () => q, order: () => q, abortSignal: () => q,
            in: (column: string, ids: string[]) => { asked[asked.length - 1] += ` ${column}=${ids}`; return q },
            then: (ok: (v: unknown) => unknown, ng: (e: unknown) => unknown) =>
                (reply === "hang" ? new Promise(() => {}) : Promise.resolve({ data: null, error: null, status: 200, ...reply })).then(ok, ng),
        }
        return q
    }
    return { asked, supabase: { rpc: answer, from: answer } as unknown as AppSupabaseClient }
}
const preview = (...ids: string[]) => ({ data: [{ duplicate_of: ids.length ? ids : null }] })
const row = (soukatsu_id: string, acted_at: string, ...equipment_codes: string[]) => ({ soukatsu_id, acted_at, equipment_codes })
const report = (id: string) => ({ id, building_name: `${id}ビル`, inspection_date: "2026-12-01", inspection_type: "機器点検" })
const failed = (status: number) => ({ error: { message: "x" }, status })

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe("fetchFinalizedSame（同じ条件で確定済みの総括表）", () => {
    it("建物名・点検日・種別・確定の日時・設備を返す", async () => {
        const { asked, supabase } = db(preview("f1"), { data: [row("s1", "2026-12-01T01:00:00Z", "消火器")] }, { data: [report("s1")] })
        expect(await fetchFinalizedSame(supabase, "me")).toEqual([{
            soukatsu_id: "s1", building_name: "s1ビル", inspection_date: "2026-12-01", inspection_type: "機器点検",
            finalized_at: "2026-12-01T01:00:00Z", equipment_codes: ["消火器"],
        }])
        expect(asked).toEqual(["preview_finalization", "soukatsu_finalizations id=f1", "inspection_soukatsu id=s1"])
    })
    it("★新しい順。1 枚を 2 回確定していても 1 つだけ（新しいほう）", async () => {
        const { supabase } = db(preview("f1", "f2", "f3"),
            { data: [row("s1", "2026-12-01T01:00:00Z", "消火器"), row("s2", "2026-12-01T02:00:00Z"), row("s1", "2026-12-01T03:00:00Z", "消火器", "誘導灯")] },
            { data: [report("s2"), report("s1")] })
        const list = await fetchFinalizedSame(supabase, "me")
        expect(list).toMatchObject([{ soukatsu_id: "s1", finalized_at: "2026-12-01T03:00:00Z", equipment_codes: ["消火器", "誘導灯"] }, { soukatsu_id: "s2" }])
        expect(list).toHaveLength(2)
    })
    it("★何と比べているかが分からないときは、空の一覧を返さない", async () => {
        expect(await fetchFinalizedSame(db(preview()).supabase, "me")).toBe("server")
        expect(await fetchFinalizedSame(db(preview("f1"), { data: [] }).supabase, "me")).toBe("server")
        expect(await fetchFinalizedSame(db(preview("f1"), { data: [row("s1", "t")] }, { data: [] }).supabase, "me")).toBe("server")
    })
    it("★どこで失敗しても、わけを返す", async () => {
        const rows = { data: [row("s1", "t")] }
        for (const [status, why] of [[401, "auth"], [500, "server"], [0, "network"]] as const) {
            expect(await fetchFinalizedSame(db(failed(status)).supabase, "me")).toBe(why)
            expect(await fetchFinalizedSame(db(preview("f1"), failed(status)).supabase, "me")).toBe(why)
            expect(await fetchFinalizedSame(db(preview("f1"), rows, failed(status)).supabase, "me")).toBe(why)
        }
    })
    it("★返事が来なければ切り上げる", async () => {
        vi.useFakeTimers()
        const asking = fetchFinalizedSame(db(preview("f1"), "hang").supabase, "me")
        await vi.advanceTimersByTimeAsync(CHECK_MS)
        expect(await asking).toBe("network")
    })
})
