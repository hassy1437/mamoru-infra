import { describe, expect, it } from "vitest"
import { mergeEquipmentTypes, WRITE_AGAIN_MESSAGE, writeOnLatest } from "@/lib/write-on-latest"

describe("いまの中身に重ねて書く", () => {
    it("読んでから書くまでに変わっていたら、読み直して書く", async () => {
        let now = 1
        const wrote: number[] = []
        await writeOnLatest(async () => now, async (seen) => {
            if (seen === 1) now = 2
            if (seen !== now) return 0
            wrote.push(seen)
            return 1
        })
        expect(wrote).toEqual([2])
    })
    it("変わり続けたら、書かずに止まる", async () => {
        let reads = 0
        await expect(writeOnLatest(async () => ++reads, async () => 0)).rejects.toThrow(WRITE_AGAIN_MESSAGE)
        expect(reads).toBe(3)
    })
})

describe("物件の設備は、この画面で足した・外した分だけを重ねる", () => {
    it("開いている間に一覧で足した設備を消さない", () => {
        expect(mergeEquipmentTypes(["消火器"], ["消火器"], ["消火器", "避難器具"])).toEqual(["消火器", "避難器具"])
        expect(mergeEquipmentTypes(["消火器"], ["消火器", "誘導灯及び誘導標識"], ["消火器", "避難器具"])).toEqual(["消火器", "避難器具", "誘導灯及び誘導標識"])
    })
    it("この画面で外した設備は外れ、一覧で外した設備は戻さない", () => {
        expect(mergeEquipmentTypes(["消火器", "避難器具"], ["避難器具"], ["消火器", "避難器具", "消防用水"])).toEqual(["避難器具", "消防用水"])
        expect(mergeEquipmentTypes(["消火器", "避難器具"], ["消火器", "避難器具"], ["消火器"])).toEqual(["消火器"])
    })
    it("両方で足しても、2 つにしない", () => {
        expect(mergeEquipmentTypes(["消火器"], ["消火器", "避難器具"], ["消火器", "避難器具"])).toEqual(["消火器", "避難器具"])
    })
})
