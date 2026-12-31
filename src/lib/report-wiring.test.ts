import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * 納品・確定・PDF一括出力のボタンが、「いちばん新しい中身か」「返事が切れたら記録を見る」を通っているか（2026-12-29）。
 * ★中身の動きは record-delivery.test.ts ほかで見る。ここは、画面のつなぎが外れたら気づくため。
 *   それぞれの決まりに、つなぎを外した形を添えて、外したら落ちることも毎回確かめる
 */
const read = (path: string) => readFileSync(path, "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "")
const DELIVER = "src/components/deliver-report-button.tsx"
const COMBINED = "src/components/combined-pdf-button.tsx"
const FINALIZE = "src/components/finalize-soukatsu-button.tsx"
const OUTPUT = "src/app/inspection/[id]/itiran/[itiranId]/output/page.tsx"
const CONFIRM = "src/app/inspection/[id]/page.tsx"
const NOTICE = "src/components/report-notice.tsx"
const LOADER = "src/lib/load-report-version.ts"
const ROUTE = "src/app/api/report-version/route.ts"

const before = (src: string, first: string, then: string) => src.indexOf(first) >= 0 && src.indexOf(first) < src.indexOf(then)
const count = (src: string, part: string) => src.split(part).length - 1

/** [決まり, ファイル, 守れているか, 外した形にする置き換え] */
const RULES: [string, string, (src: string) => boolean, [string, string]][] = [
    ["納品: PDF を作る前に確かめる", DELIVER, (s) => before(s, "const now = await check()", "await buildMergedReport("), ["const now = await check()", "const now = version"]],
    ["納品: 記録は recordDelivery からだけ送る", DELIVER, (s) => count(s, '"deliver_report"') === 1 && /send: \(\) => record\(\(signal\) => supabase\.rpc\("deliver_report"/.test(s), ["send: () => record((signal) =>", "send: () => ((signal: AbortSignal) =>"]],
    ["納品: 番号を決めるのは 1 か所（送り直しで変えない）", DELIVER, (s) => count(s, "crypto.randomUUID()") === 1 && s.includes("p_delivery_id: current.id"), ["p_delivery_id: current.id", "p_delivery_id: crypto.randomUUID()"]],
    ["納品: PDF を作ったときの中身と比べる", DELIVER, (s) => s.includes("attempt.current = { id, path, blob, shown, unsure: false }"), ["path, blob, shown,", "path, blob, shown: version,"]],
    ["納品: できたか分からない間は、納品のボタンを出さない", DELIVER, (s) => /\{phase === "unknown" \? \([\s\S]{0,300}recordAttempt[\s\S]{0,300}もう一度確かめる[\s\S]{0,80}\) : \(\s*<Button\s+onClick=\{handleDeliver\}/.test(s), ['{phase === "unknown" ? (', "{false ? ("]],
    ["納品: できたか分からない間は「未納品」と言わない", DELIVER, (s) => before(s, "if (unsure) return (", ">未納品<") && s.includes('(phase === "confirming" || phase === "unknown")'), ["if (unsure) return (", "if (false) return ("]],
    ["納品: 何も届かないままなら切り上げる", DELIVER, (s) => /buildMergedReport\(input,[\s\S]{0,120}PDF_SILENCE_MS/.test(s), [", PDF_SILENCE_MS,", ","]],
    ["納品: 自分の「最終確認」では止まらない", DELIVER, (s) => s.includes("setOwnSave({ page: version.soukatsu, to: saved.updated_at })") && s.includes("changedNames(shown, now)"), ["changedNames(shown, now)", "changedNames(version, now)"]],
    ["納品: 送り終えたかは番号で見分ける", DELIVER, (s) => s.includes("if (up.error && !alreadyUploaded(up.error)) {"), ["!alreadyUploaded(up.error)", "!/exist/.test(up.error.message)"]],
    ["納品: 途中とできたか分からない間は「最終確認」を触らせない", DELIVER, (s) => s.includes('disabled={confirmSaving || hasUnconfirmed || busy || phase === "unknown"}'), [' || phase === "unknown"}', "}"]],
    ["納品: 「最終確認」を保存している間は押せない", DELIVER, (s) => s.includes("disabled={busy || confirmSaving || cloneBlocked || !canDeliver}"), ["busy || confirmSaving || ", "busy || "]],
    ["納品: 「最終確認」の保存に失敗しても、納品の状態を変えない", DELIVER, (s) => !/const toggleConfirm = [\s\S]*?setPhase\([\s\S]*?const input: ReportInputs/.test(s), ["setProblem({ title: \"最終確認を保存できませんでした。\"", "setPhase(\"error\"); setProblem({ title: \"最終確認を保存できませんでした。\""]],
    ["納品: 「最終確認」の保存も、返事が来なければ切り上げる", DELIVER, (s) => /await cutOff\(CHECK_MS, async \(signal\) => await asked\.abortSignal\(signal\)\)\.catch\(\(\) => null\)\s*setConfirmSaving\(false\)/.test(s), ["await cutOff(CHECK_MS, async (signal) => await asked.abortSignal(signal)).catch(() => null)", "await asked"]],
    ["一括出力: PDF を作る前に確かめる", COMBINED, (s) => before(s, "await fetchReportVersion(soukatsuId, itiranId)", "await buildMergedReport(") && s.includes("if (names.length > 0) return setChanged(names)"), ["if (names.length > 0) return setChanged(names)", ""]],
    ["確定: 金額を見せる前に確かめる", FINALIZE, (s) => count(s, "setOpen(true)") === 1 && s.includes("if (Array.isArray(ready)) setOpen(true)") && s.includes("onClick={show}"), ["onClick={show}", "onClick={() => setOpen(true)}"]],
    ["確定: 記録は recordFinalization からだけ送る", FINALIZE, (s) => count(s, '"finalize_as_shown"') === 1 && /await recordFinalization\(version, \{\s*check,\s*send: \(\) => record\(\(signal\) => supabase\.rpc\("finalize_as_shown"/.test(s), ["send: () => record((signal) =>", "send: () => ((signal: AbortSignal) =>"]],
    ["確定: 見せた設備を一緒に送る（見せた額と違う請求にしない）", FINALIZE, (s) => s.includes("p_shown_codes: preview?.billable_codes ?? [],") && !s.includes('"finalize_soukatsu"'), ["p_shown_codes: preview?.billable_codes ?? [],", ""]],
    ["確定: できたか分からない間は、確定のボタンを出さない", FINALIZE, (s) => /\{halted\?\.kind === "unknown" \? \([\s\S]{0,700}lookAgain\(halted\.before\)[\s\S]{0,700}\) : \(\s*<Button\s+onClick=\{show\}/.test(s), ['{halted?.kind === "unknown" ? (', "{false ? ("]],
    ["確定: 何と重なっているかが読めなければ、確認の窓を開かない", FINALIZE, (s) => count(s, "setSame(found)") === 1 && before(s, 'if (typeof found === "string") return halt({ kind: "stopped", why: found })', "setSame(found)"), ['if (typeof found === "string") return halt({ kind: "stopped", why: found })', ""]],
    ["結果出力の画面: 3 つのボタンに、同じ版を渡す", OUTPUT, (s) => count(s, "version={version}") === 3, ["version={version}", ""]],
    ["結果出力の画面: 版は、画面が読んだものから作る", OUTPUT, (s) => /reportVersion\(\{\s*soukatsu,\s*itiran,\s*property,\s*forms: savedAt,/.test(s), ["forms: savedAt,", "forms: {},"]],
    ["結果出力の画面: 金額は総括表のあとに読む", OUTPUT, (s) => before(s, '.from("inspection_soukatsu")', "await loadFinalizationState("), ['.from("inspection_soukatsu")', ""]],
    ["総括表の確認の画面: 確定のボタンに版を渡す", CONFIRM, (s) => s.includes("version={reportVersion({ soukatsu: report, itiran: null, property, forms: {}"), ["soukatsu: report, itiran: null", "soukatsu: null, itiran: null"]],
    ["知らせ: 新しくしている間は、画面のボタンを受け付けない", NOTICE, (s) => /if \(!refreshing\) return[\s\S]{0,120}\[data-report-page\][\s\S]{0,500}addEventListener\("click", hold, true\)/.test(s), ["[data-report-page]", "[data-none]"]],
    ["知らせ: 新しくし終えたら消す", NOTICE, (s) => s.includes("if (asked.current && !refreshing) onRefreshed()"), ["if (asked.current && !refreshing) onRefreshed()", ""]],
    ["聞く口: 読めなかったら投げる", LOADER, (s) => s.includes("if (error) throw error") && count(s, "read<") >= 5, ["if (error) throw error", ""]],
    ["聞く口: 控えさせない・ログイン切れは 401", ROUTE, (s) => s.includes('"Cache-Control": "no-store"') && before(s, "supabase.auth.getUser()", "await loadReportVersion(") && s.includes('reply({ error: "unauthorized" }, 401)'), ['{ error: "unauthorized" }, 401', '{ error: "unauthorized" }, 200']],
]

describe("納品・確定・一括出力のつなぎ", () => {
    it.each(RULES)("%s", (_, path, holds, [from, to]) => {
        const src = read(path)
        expect(holds(src)).toBe(true)
        expect(src).toContain(from)
        expect(holds(src.replace(from, to))).toBe(false)
    })
})

it("★知らせが止めるボタンの範囲を、2 つの画面が決めている", () => {
    for (const path of [OUTPUT, CONFIRM]) expect(count(read(path), "<div data-report-page ")).toBe(1)
})

it("★物件の比べる列は、画面と聞く口で同じものを読む", () => {
    const columns = (path: string) => read(path).match(/from\("properties"\)\.select\("([^"]+)"\)/)?.[1]
    expect(columns(LOADER)).toBe("fire_manager_name, source_match_id, withdrawn_at")
    expect(columns(OUTPUT)).toBe(columns(LOADER))
    expect(columns(CONFIRM)).toBe(columns(LOADER))
})

it("★useEffect から、画面を動かす関数の答えを返していない（新しい Chrome では Promise で、消えるときに画面ごとエラーになる）", () => {
    const returnsScroll = (src: string) => /use(?:Layout)?Effect\(\s*\(\)\s*=>(?!\s*\{)[^\n]*\bscroll\w*\(/.test(src)
    expect(returnsScroll('useEffect(() => ref.current?.scrollIntoView({ block: "nearest" }), [])')).toBe(true)
    expect(returnsScroll('useEffect(() => { ref.current?.scrollIntoView() }, [])')).toBe(false)
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"))
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter((f) => returnsScroll(readFileSync(`src/${f}`, "utf8")))).toEqual([])
})
