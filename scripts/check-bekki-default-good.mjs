// 判定の初期値「良」（src/lib/bekki-default-good.ts）の配線を検査する（2026-10-20・打合せ録音 102）。
//
// ■ なぜ要るか
//   ・録音 102「最初から良が入っていて、問題のある所だけ否に変えればよい」で、まだ保存していない様式を開いたら
//     「この様式の空欄をすべて良にする」と同じ処理を 1 回だけ自動でかけるようにした。
//   ・★見ていない行が「良」のまま消防署への報告書に出るおそれがあるので、初期値を入れた様式に印
//     （payload.judgments_defaulted）を付け、「確かめました」を押すまで出力前の確認に出す（止めない）。
//   ・様式は 23（共通ベース 22 様式＋消火器）。1 本でも配線が切れると、その様式だけ黙って
//     ①初期値が入らない ②印が保存されず「初期値のまま」が知らされない ③確かめても印が消えない、になる。
//   ・★既に保存してある様式（今までの入力・前回の複製）に入れ直すと、入力済みの空欄（していない点検）に○が付く。
//     「新しい様式だけ」（savedPayload が無い）を見張る。
//
// ■ 検査すること
//   1. 印の読み方: true のときだけ「初期値のまま」（文字の "true"・空・無しは違う）
//   2. 配線: 23 様式すべてが 印を読む・印を保存する・新しい様式だけ・印を渡す・確かめを受ける
//   3. ボタンの部品: 1 回だけ（開発時の二重の effect でも）・確かめの窓を出さずに入れる・入れたら印を立てる・
//      「確かめました」で印を下ろす・押す所は 44px
//   4. 出力前の確認: 印のある様式を「初期値のまま」と知らせる
//   5. ★案内を短くした様式（brief・2026-12-26 消火器から）: 「確かめました」は表の最後の箱（bekki-confirm-box.tsx）にある。
//      箱を置く・押した点検の ID を保存して控えからも戻す・まとめて良と空欄に戻したときに確かめ済みを外す
//
// 使い方: node scripts/check-bekki-default-good.mjs [--self-test]
import fs from "fs"
import path from "path"
import { pathToFileURL } from "url"
import ts from "typescript"

const ROOT = process.cwd()
const SELF_TEST = process.argv.includes("--self-test")
// ★自己診断と本番で出力先を分ける（check-pdf-all は並列に走らせる）
const OUT = path.join(ROOT, "tmp", SELF_TEST ? "bekki-default-good-selftest" : "bekki-default-good")
const LIB = "src/lib/bekki-default-good.ts"
const BASE = "src/components/bekki-result-form-base.tsx"
const BUTTON = "src/components/bekki-bulk-good-button.tsx"
const READINESS = "src/lib/report-readiness.ts"
const CONFIRM = "src/components/bekki-confirm-box.tsx"
// ★Windows の取り出しは CRLF。改行をそろえて読む
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n")

async function loadLib(mutate = (s) => s) {
    fs.mkdirSync(OUT, { recursive: true })
    const tag = Date.now() + Math.random().toString(36).slice(2, 6)
    const js = ts.transpileModule(mutate(read(LIB)), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
    const file = path.join(OUT, `bekki-default-good.${tag}.mjs`)
    fs.writeFileSync(file, js, "utf8")
    return import(pathToFileURL(file).href)
}

function loadSources() {
    const dir = path.join(ROOT, "src", "components")
    const forms = fs.readdirSync(dir).filter((f) => f.endsWith("-form.tsx")).map((f) => [`src/components/${f}`, read(`src/components/${f}`)])
    return {
        base: read(BASE),
        button: read(BUTTON),
        readiness: read(READINESS),
        confirm: read(CONFIRM),
        custom: forms.filter(([, s]) => s.includes("<BekkiBulkGoodButton")),
        baseUsers: forms.filter(([, s]) => /<BekkiResultFormBase\b/.test(s)).length,
    }
}

function behaviour(lib) {
    const problems = []
    if (typeof lib.isJudgmentsDefaulted !== "function") return ["isJudgmentsDefaulted が無い"]
    if (lib.JUDGMENTS_DEFAULTED_KEY !== "judgments_defaulted") problems.push(`印の名前が judgments_defaulted でない（${lib.JUDGMENTS_DEFAULTED_KEY}）`)
    const cases = [
        [{ judgments_defaulted: true }, true],
        [{ judgments_defaulted: false }, false],
        [{ judgments_defaulted: "true" }, false],
        [{ judgments_defaulted: 1 }, false],
        [{}, false],
        [null, false],
        [undefined, false],
    ]
    for (const [payload, want] of cases) {
        if (lib.isJudgmentsDefaulted(payload) !== want) problems.push(`印 ${JSON.stringify(payload)} を「初期値のまま」と${want ? "読まない" : "読む"}`)
    }
    return problems
}

const FORM_WIRES = [
    ["印を読む", /const \[judgmentsDefaulted, setJudgmentsDefaulted\] = useState\(\(\) => isJudgmentsDefaulted\(saved\)\)/],
    ["印を保存する", /\n        judgments_defaulted: judgmentsDefaulted,\n/],
    ["新しい様式だけ", /\n                fresh=\{savedPayload == null\}\n/],
    ["印を渡す", /\n                defaulted=\{judgmentsDefaulted\}\n/],
    ["確かめを受ける", /\n                onDefaultedChange=\{setJudgmentsDefaulted\}\n/],
]

/** 案内を短くした様式だけに要る配線（★箱を置き忘れると「確かめました」がどこにも無くなる） */
const BRIEF = /\n                brief\n/
const BRIEF_WIRES = [
    ["「確かめました」の箱を置く", /\n            <BekkiConfirmBox\n                state=\{confirmation\}\n[^<]*\n                onConfirm=\{\(\) => \{ markConfirmed\(\); saveConfirmed\(\) \}\}\n                onUndo=\{markUnconfirmed\}\n/],
    ["押した点検の ID を入れ、初期値の印を下ろす", /const markConfirmed = \(\) => \{ setJudgmentsDefaulted\(false\); setConfirmedFor\(itiranId\) \}/],
    ["取り消すと初期値の印に戻す", /const markUnconfirmed = \(\) => \{ setJudgmentsDefaulted\(true\); setConfirmedFor\(null\) \}/],
    ["押した点検の ID を保存する", /\n        judgments_confirmed_for: confirmedFor,\n/],
    ["押した点検の ID を控えから戻す", /setConfirmedFor\(judgmentsConfirmedFor\(p\)\)/],
    ["空欄に戻したら確かめ済みを外す", /if \(field === "judgment" && value === "" && confirmation === "done"(?: && !mayStayBlank\(key, index\))?\) \{\n            markUnconfirmed\(\)/],
    ["様式の「すべて良」で確かめ済みを外す", /const applyGoodToBlanks = [^\n]*\n(?:        [^\n]*\n)*?        markUnconfirmed\(\)\n    \}/],
    ["表の「すべて良」で確かめ済みを外す", /const markAllGood = [^\n]*\n(?:        [^\n]*\n)*?        markUnconfirmed\(\)\n    \}/],
]

/** 共通ベースだけの配線: 見直す行ができる変更（総合点検もすることにした・自動試験機能のチェックを外した・機器点検に変えて総合点検の行に「良」が残った）で、確かめ済みを外す */
const BASE_WIRES = [
    ["確かめたあとで見直す行ができたら確かめ済みを外す", /const unconfirmIf = [^\n]*\n        if \(!needsReview \|\| confirmation !== "done"\) return\n        markUnconfirmed\(\)/],
    ["点検種別を変えたとき", /const changeInspectionType = [^\n]*\n        setInspectionType\(next\)\n[^\n]*\n        const goodLeft = kikiOnlySogo\(form, next, judgmentSections\)\?\.goodCount \?\? 0\n        unconfirmIf\(sogo === null \? goodLeft > 0 : !isKikiOnlyInspection\(next\)\)/],
    ["設備情報（自動試験機能）を変えたとき", /const changeExtraField = [^\n]*\n(?:        [^\n]*\n)*?        unconfirmIf\(/],
]

function wiring(src) {
    const problems = []
    for (const [label, re] of BASE_WIRES) if (!re.test(src.base)) problems.push(`共通ベース: ${label} が無い`)
    // ★共通ベース（22 様式）と消火器は「確かめました」が表の最後の箱にある。印（brief）が消えると、上の守りがまるごと外れる
    if (!BRIEF.test(src.base)) problems.push("共通ベース: 案内を短くした形（brief）でない")
    for (const [name, s] of [["共通ベース", src.base], ...src.custom]) {
        if (BRIEF.test(s)) for (const [label, re] of BRIEF_WIRES) if (!re.test(s)) problems.push(`${name}: 案内を短くしたのに、${label} が無い`)
    }
    const c = src.confirm
    const box = c.slice(c.indexOf("onConfirm()"), c.indexOf("{DEFAULT_GOOD_CONFIRM_LABEL}"))
    if (!c.includes("{DEFAULT_GOOD_CONFIRM_LABEL}") || !/\bmin-h-14\b/.test(box)) problems.push("確かめの箱: 「確かめました」が無いか、押す所が 56px 未満")
    for (const [name, s] of [["共通ベース", src.base], ...src.custom]) {
        for (const [label, re] of FORM_WIRES) if (!re.test(s)) problems.push(`${name}: ${label} が無い`)
    }
    if (src.custom.length !== 1) problems.push(`専用フォームが ${src.custom.length} 本（消火器の 1 本のはず）`)
    if (src.baseUsers !== 22) problems.push(`共通ベースを使う様式が ${src.baseUsers}（22 のはず）`)

    // ボタンの部品: 1 回だけ・確かめの窓を出さない・入れたら印を立てる
    const b = src.button
    const effect = b.slice(b.indexOf("useEffect(() => {"), b.indexOf("}, [])"))
    if (!b.includes("const autoApplied = useRef(false)")) problems.push("ボタン: 1 回だけの見張り（useRef）が無い")
    if (!effect.includes("if (!fresh || autoApplied.current) return")) problems.push("ボタン: 新しい様式だけ・1 回だけになっていない")
    if (!effect.includes("autoApplied.current = true")) problems.push("ボタン: 入れたことを覚えていない（開発時の二重の effect で 2 回入る）")
    if (!effect.includes("onApply(plan.targets)")) problems.push("ボタン: 開いたときに入れていない")
    if (!effect.includes("onDefaultedChange?.(true)")) problems.push("ボタン: 入れたのに印を立てていない（「初期値のまま」が知らされない）")
    if (effect.includes("window.confirm")) problems.push("ボタン: 開いたときに確かめの窓を出している（自動で入れる約束）")
    if (!b.includes("onClick={() => onDefaultedChange?.(false)}") || !b.includes("{DEFAULT_GOOD_CONFIRM_LABEL}")) problems.push("ボタン: 「確かめました」で印を下ろしていない")
    const confirmBtn = b.slice(b.indexOf("onDefaultedChange?.(false)") - 400, b.indexOf("{DEFAULT_GOOD_CONFIRM_LABEL}"))
    if (!/\bmin-h-11\b/.test(confirmBtn)) problems.push("ボタン: 「確かめました」の押す所が 44px 未満")

    // 出力前の確認
    if (!src.readiness.includes("isJudgmentsDefaulted(payload)") || !src.readiness.includes("`bekki_defaulted:${stepId}`")) {
        problems.push("出力前の確認: 印のある様式を「初期値のまま」と知らせていない")
    }
    return problems
}

const sources = loadSources()

if (SELF_TEST) {
    const neg = [...behaviour(await loadLib()), ...wiring(sources)]
    if (neg.length) {
        console.log("自己診断: 現状が既にNG（陰性対照が成立しない）")
        for (const p of neg) console.log("   ", p)
        process.exit(1)
    }
    // 印の読み方
    {
        const r = behaviour(await loadLib((s) => s.replace("=== true", "== true || payload?.[JUDGMENTS_DEFAULTED_KEY] === \"true\"")))
        if (!r.some((p) => p.includes('"true"'))) { console.log("自己診断: 文字の \"true\" を印と読んでも検出できない"); process.exit(1) }
        console.log("  陽性対照: 文字の \"true\" を印と読む → 検出")
    }
    // 配線
    const SHOKAKI = "src/components/shokaki-bekki1-form.tsx"
    const mut = [
        ["消火器が保存した様式にも入れる", SHOKAKI, "                fresh={savedPayload == null}\n", "                fresh={true}\n", `${SHOKAKI}: 新しい様式だけ が無い`],
        ["共通ベースが保存した様式にも入れる", "base", "                fresh={savedPayload == null}\n", "                fresh={true}\n", "共通ベース: 新しい様式だけ が無い"],
        ["消火器が印を保存しない", SHOKAKI, "        judgments_defaulted: judgmentsDefaulted,\n", "", `${SHOKAKI}: 印を保存する が無い`],
        ["共通ベースが確かめを受けない", "base", "                onDefaultedChange={setJudgmentsDefaulted}\n", "", "共通ベース: 確かめを受ける が無い"],
        ["共通ベースに、確かめの箱が無い", "base", "            <BekkiConfirmBox\n", "            <Gone\n", "共通ベース: 案内を短くしたのに、「確かめました」の箱を置く"],
        ["共通ベースが、「確かめました」を押しても保存しない", "base", "markConfirmed(); saveConfirmed()", "markConfirmed()", "共通ベース: 案内を短くしたのに、「確かめました」の箱を置く"],
        ["共通ベースが、空欄に戻しても確かめ済みのまま", "base", `value === "" && confirmation === "done"`, "false", "共通ベース: 案内を短くしたのに、空欄に戻したら"],
        ["共通ベースが、総合点検もすることにしても確かめ済みのまま", "base", "        unconfirmIf(sogo === null ? goodLeft > 0 : !isKikiOnlyInspection(next))\n", "        unconfirmIf(goodLeft > 0)\n", "共通ベース: 点検種別を変えたとき"],
        ["共通ベースが、機器点検に変えて総合点検の「良」が残っても確かめ済みのまま", "base", "sogo === null ? goodLeft > 0 : !isKikiOnlyInspection(next)", "sogo !== null && !isKikiOnlyInspection(next)", "共通ベース: 点検種別を変えたとき"],
        ["共通ベースの案内の形（brief）が外れる", "base", "                brief\n", "", "共通ベース: 案内を短くした形"],
        ["ボタンが毎回入れる（1 回だけでない）", "button", "if (!fresh || autoApplied.current) return", "if (!fresh) return", "ボタン: 新しい様式だけ・1 回だけ"],
        ["ボタンが入れても印を立てない", "button", "        onDefaultedChange?.(true)\n", "", "ボタン: 入れたのに印を立てていない"],
        ["出力前の確認が知らせない", "readiness", "isJudgmentsDefaulted(payload)", "false", "出力前の確認"],
        ["確かめの箱のボタンが小さい", "confirm", "mt-3 flex min-h-14 w-full", "mt-3 flex min-h-8 w-full", "確かめの箱"],
        ["案内を短くした消火器に、確かめの箱が無い", SHOKAKI, "            <BekkiConfirmBox\n", "            <Gone\n", `${SHOKAKI}: 案内を短くしたのに、「確かめました」の箱を置く`],
        ["消火器が、押した点検の ID を控えから戻さない", SHOKAKI, "setConfirmedFor(judgmentsConfirmedFor(p))", "", `${SHOKAKI}: 案内を短くしたのに、押した点検の ID を控えから戻す`],
        ["消火器が、空欄に戻しても確かめ済みのまま", SHOKAKI, `value === "" && confirmation === "done"`, "false", `${SHOKAKI}: 案内を短くしたのに、空欄に戻したら`],
        ["消火器が、様式の「すべて良」でも確かめ済みのまま", SHOKAKI, "applyBulkGood(prev, targets.page2_rows))\n        markUnconfirmed()\n", "applyBulkGood(prev, targets.page2_rows))\n", `${SHOKAKI}: 案内を短くしたのに、様式の「すべて良」`],
        ["消火器が、表の「すべて良」でも確かめ済みのまま", SHOKAKI, `{ ...row, judgment: "良" } : row)))\n        markUnconfirmed()\n`, `{ ...row, judgment: "良" } : row)))\n`, `${SHOKAKI}: 案内を短くしたのに、表の「すべて良」`],
    ]
    for (const [label, where, from, to, expect] of mut) {
        let mutated
        if (where === SHOKAKI) {
            const s = sources.custom.find(([n]) => n === SHOKAKI)?.[1]
            if (!s || !s.includes(from)) { console.log(`自己診断: 注入先が無い（${label}）`); process.exit(1) }
            mutated = { ...sources, custom: sources.custom.map(([n, x]) => [n, n === SHOKAKI ? x.replace(from, to) : x]) }
        } else {
            if (!sources[where].includes(from)) { console.log(`自己診断: 注入先が無い（${label}）`); process.exit(1) }
            mutated = { ...sources, [where]: sources[where].replace(from, to) }
        }
        if (!wiring(mutated).some((p) => p.startsWith(expect))) { console.log(`自己診断: ${label} → 検出できない`); process.exit(1) }
        console.log(`  陽性対照: ${label} → 検出`)
    }
    console.log("  陰性対照: 23 様式の配線・ボタンの部品・出力前の確認とも問題なし")
    console.log("SELF_TEST_OK")
    process.exit(0)
}

const problems = [...behaviour(await loadLib()), ...wiring(sources)]
console.log(`判定の初期値「良」を検査: 23 様式（共通ベース ${sources.baseUsers}・専用 ${sources.custom.length}）の配線・ボタンの部品・出力前の確認`)
if (problems.length) {
    console.log("★NG:")
    for (const p of problems) console.log("   ", p)
    process.exit(1)
}
console.log("BEKKI_DEFAULT_GOOD_OK")
