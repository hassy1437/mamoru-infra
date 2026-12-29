import { describe, expect, it } from "vitest"
import { loadBekkiForms, loadBekkiPayloads } from "@/lib/bekki-payloads"
import { PDF_MERGE_CONFIG } from "@/lib/pdf-merge-config"
import type { AppSupabaseClient } from "@/lib/supabase/server"

const AT = "2026-12-28T00:00:00.123456+00:00"
/** 消火器だけ入れてある。スプリンクラーはサーバーに断られ、水噴霧は通信が切れる */
const db = {
    from: (table: string) => ({
        select: () => ({
            eq: () => ({
                maybeSingle: async () => {
                    if (table === PDF_MERGE_CONFIG.sprinkler.dbTable) return { data: null, error: { message: "読めない" } }
                    if (table === PDF_MERGE_CONFIG["water-spray"].dbTable) throw new Error("切れた")
                    return { data: table === PDF_MERGE_CONFIG.shokaki.dbTable ? { payload: { notes: "一枚目" }, updated_at: AT } : null }
                },
            }),
        }),
    }),
} as unknown as AppSupabaseClient

describe("点検票の中身と、保存の時刻を読む", () => {
    it("★入れていない・読めなかった様式も、時刻は null で返す（あとからの保存に気づくため）。中身には入れない", async () => {
        expect(await loadBekkiForms(db, "i1", ["shokaki", "shokasen", "sprinkler", "water-spray"])).toEqual({
            payloads: { shokaki: { notes: "一枚目" } },
            savedAt: { shokaki: AT, shokasen: null, sprinkler: null, "water-spray": null },
            // ★「入れていない」と分ける（保存してあるのに、抜けたまま PDF・納品へ進む）
            unread: ["sprinkler", "water-spray"],
        })
        expect(await loadBekkiPayloads(db, "i1", ["shokaki", "shokasen"])).toEqual({ shokaki: { notes: "一枚目" } })
    })
})
