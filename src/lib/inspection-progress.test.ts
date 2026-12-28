import { describe, expect, it } from "vitest"
import { getEquipmentProgress } from "@/lib/inspection-progress"

/** 点検票の行だけを返す、偽の DB */
const db = (row: { id: string; updated_at: string } | null) => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row }) }
    return { from: () => query } as unknown as Parameters<typeof getEquipmentProgress>[0]
}
const version = async (savedAt: string | null, together: (string | null)[] = ["総括表", "一覧", "物件", "アプリ"]) =>
    (await getEquipmentProgress(db(savedAt ? { id: "1", updated_at: savedAt } : null), "i1", "s1", ["消火器"], null, together))[0].version

describe("点検票の中身の版", () => {
    it("点検票の行の保存の時刻と、画面が一緒に読むものをつなぐ", async () => {
        expect(await version("T1")).toBe("T1|総括表|一覧|物件|アプリ")
    })
    it("★まだ保存したことがなければ、頭が - になる（public/sw.js が見分ける）", async () => {
        expect(await version(null)).toBe("-|総括表|一覧|物件|アプリ")
    })
    it("★どれか 1 つでも変われば、版が変わる", async () => {
        const all = [await version("T1"), await version("T2"), await version(null)]
        for (const i of [0, 1, 2, 3]) all.push(await version("T1", ["総括表", "一覧", "物件", "アプリ"].map((v, j) => (i === j ? null : v))))
        expect(new Set(all).size).toBe(all.length)
    })
})
