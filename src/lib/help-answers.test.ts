import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { helpPlaceOf, helpTopicsAt, NOT_KEPT_ANSWER, splitBold, type HelpTopic } from "@/lib/help-answers"
import { NOT_SAVED_ANYWHERE } from "@/lib/draft-messages"
import { readyLine } from "@/lib/offline-ready"

/** コメントの中の言葉は数えない */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
const all = helpTopicsAt("/login")
const linesOf = (t: Pick<HelpTopic, "answer" | "steps" | "points">) => [t.answer, ...[...(t.steps ?? []), ...(t.points ?? [])].flatMap((p) => [p.text, p.caution ?? ""])]
const namesIn = (texts: string[]) => [...new Set(texts.flatMap((s) => [...s.matchAll(/「([^」]+)」/g)].map((m) => m[1])))]

/** ★答えの中の「」の字が、どの画面にあるか（短い名前は、ほかの言葉の一部と間違えないように、コードの書き方で探す）。ボタンの名前を替えたら、答え（src/lib/help-answers.ts）も直す */
const WHERE: Record<string, string[]> = {
    offline: ["点検票は全部、圏外でも書けます → offline-ready"],
    keep: [],
    equipment: ["設備を足す・外す → src/components/equipment-changer.tsx", '足す → src/components/equipment-changer.tsx → : "足す"}', "外す → src/components/equipment-changer.tsx → >外す</button>"],
    "wrong-bad": [
        '良 → src/components/judgment-buttons.tsx → { v: "良"',
        '否 → src/components/judgment-buttons.tsx → { v: "否"',
        "空欄にする → src/components/judgment-buttons.tsx",
        "未入力 → src/components/bekki-result-form-base.tsx",
        "未入力 → src/components/shokaki-bekki1-form.tsx",
        "行をさがす → src/components/row-finder.tsx",
    ],
    pdf: [
        "結果出力 → src/app/inspection/[id]/itiran/[itiranId]/output/page.tsx",
        "この点検を確定する → src/components/finalize-soukatsu-button.tsx",
        "PDF一括出力 → src/components/combined-pdf-button.tsx",
    ],
    login: ["パスワードをお忘れの方 → src/app/login/page.tsx", "リセットメールを送信 → src/app/forgot-password/page.tsx", "点検アプリで開く → src/app/login/page.tsx"],
}

describe("答えの中の名前は、いまの画面の字と同じ", () => {
    it.each(all.map((t) => [t.id, t] as const))("%s", (id, topic) => {
        const known = WHERE[id].map((w) => w.split(" → "))
        expect(namesIn(linesOf(topic)).sort()).toEqual([...new Set(known.map(([name]) => name))].sort())
        for (const [name, file, written = name] of known) {
            if (file === "offline-ready") {
                const line = readyLine({ states: new Map([["/a", "ready"]]), busy: false, reached: true }, true)
                expect(`${line?.text}${line?.more}`).toBe(name)
            } else {
                expect(read(file), `${file} に「${name}」が無い`).toContain(written)
            }
        }
    })
    it("点検の外にいるときの案内", () => {
        const names = namesIn([read("src/components/help-answers.tsx").match(/ホームの「続きから」[^<]+/)?.[0] ?? ""])
        expect(names).toEqual(["続きから", "すべての報告書", "結果出力へ"])
        for (const name of names.slice(0, 2)) expect(read("src/components/resume-reports.tsx")).toContain(name)
        expect(read("src/lib/form-status.ts")).toContain('label: "結果出力へ", complete: true')
        expect(read("src/app/tool/page.tsx")).toContain("<ResumeReports")
    })
    it("残せていないときの答えは、保存できなかったときの知らせと同じことを言う", () => {
        const doThis = NOT_KEPT_ANSWER.points?.[0].text.replaceAll("**", "")
        expect(doThis).toBe("この点検票を閉じずに、電波の届く所で「保存」を押してください。")
        expect(NOT_SAVED_ANYWHERE).toContain(doThis?.replace("この点検票を", ""))
    })
})

describe("読む人に合わせる", () => {
    it("★1 つは 60 字まで・手順は 3 つまで・ほかは 4 つまで", () => {
        for (const t of all) {
            expect(t.question.length).toBeLessThanOrEqual(15)
            for (const s of linesOf(t)) expect(s.replaceAll("**", "").length, s).toBeLessThanOrEqual(60)
            expect(t.steps?.length ?? 0).toBeLessThanOrEqual(3)
            expect(t.points?.length ?? 0).toBeLessThanOrEqual(4)
        }
    })
    it("★確定が取り消せないことを、押す所と一緒に出す", () => {
        const step = all.find((t) => t.id === "pdf")?.steps?.find((s) => s.text.includes("この点検を確定する"))
        expect(step?.caution).toBe("確定は、自分では取り消せません。")
    })
    it("太字の印は、開いたら閉じる", () => {
        for (const t of all) for (const s of linesOf(t)) expect(s.split("**").length % 2, s).toBe(1)
        expect(splitBold("下の**「足す」**を押す")).toEqual([{ text: "下の", bold: false }, { text: "「足す」", bold: true }, { text: "を押す", bold: false }])
    })
    it("端末に残ることを言う答えは、残せていないときに替わる", () => {
        for (const t of all) {
            const saysKept = linesOf(t).some((s) => /残ります|自動で送ります|書けます。/.test(s))
            expect(!!t.aboutKeeping, t.id).toBe(saysKept)
        }
    })
})

describe("開いている画面に合わせる", () => {
    it("「ログインできない」は、ログインの前の画面だけ（いちばん上）", () => {
        for (const p of ["/login", "/signup", "/forgot-password", "/update-password"]) expect(helpTopicsAt(p)[0].id, p).toBe("login")
        for (const p of ["/tool", "/inspection/s1/itiran/i1/shokaki", "/privacy"]) expect(helpTopicsAt(p).map((t) => t.id), p).toEqual(["offline", "keep", "equipment", "wrong-bad", "pdf"])
    })
    it("点検の中なら、その点検の一覧と結果出力を開く", () => {
        const list = "/inspection/s1/itiran/i1"
        expect(helpPlaceOf(`${list}/shokaki`, "list")).toEqual({ kind: "href", href: list })
        expect(helpPlaceOf(`${list}/edit`, "output")).toEqual({ kind: "href", href: `${list}/output` })
        expect(helpPlaceOf(list, "list")).toEqual({ kind: "here" })
        expect(helpPlaceOf(`${list}/output`, "output")).toEqual({ kind: "here" })
        expect(helpPlaceOf(`${list}/output`, "list")).toEqual({ kind: "href", href: list })
    })
    it("★どの点検か分からない画面では、リンクを作らない（/itiran は新しく作る画面）", () => {
        for (const p of ["/tool", "/inspection", "/inspection/s1", "/inspection/s1/edit", "/inspection/s1/itiran", "/inspection/s1/itiran/"]) {
            expect(helpPlaceOf(p, "list"), p).toEqual({ kind: "ask-home" })
        }
    })
})
