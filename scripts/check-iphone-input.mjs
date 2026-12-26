// iPhone での入力のしやすさ（2026-10-20 の iPhone 点検で直した所）が保たれているか。
//
// ■ なぜ要るか
//   iPhone 幅で点検アプリの全 40 画面を測ると、次のことが分かった（PDF の検査では一切出ない種類）:
//     1. 入力欄 約 4,250 個のうち 16px 以上は 33 個だけ → iPhone の Safari は押すたびに画面を拡大する
//     2. 数字の欄（その5 の値・V/A/MPa など 100 余り）と電話番号で、数字・電話のキーボードが出ない
//     3. その5 の仕様を容器ごとに打ち直す・第1 の種別（A〜F）を約 35 行それぞれタップ
//     4. 点検票が最長 47 画面ぶんあり、保存・プレビューが一番下にしか無い
//     5. 判定がプルダウン（開く・選ぶ・閉じるの 3 操作）で約 1,370 か所
//     6. 点検写真のカードの見出しが 1 文字ずつ縦に折れる
//     7. パンくず・「← 戻る」が 24px 未満
//     8. 第2〜8 は 5 秒の自動保存が無く、どの様式も別のアプリに切り替える瞬間に保存しない／型式・番号の欄で自動の大文字・修正
//
// ■ 検査すること（配線。どれも見た目では気づきにくく、1 か所戻すと黙って元に戻る）
//   上の 1〜8 がそれぞれの部品・23 様式の画面に入っていること
//
// 使い方: node scripts/check-iphone-input.mjs [--self-test]
import fs from "fs"
import path from "path"

const ROOT = process.cwd()
const SELF_TEST = process.argv.includes("--self-test")
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8")
// ★消火器のほかの 22 様式は、全部この共通ベースが描く（2026-12-26）
const BASE = "src/components/bekki-result-form-base.tsx"
const FORMS = [BASE, "src/components/shokaki-bekki1-form.tsx"]
// 容器ごとの点検結果（別記6・7・8 の その5）
const CYLINDER = "src/components/cylinder-table.tsx"
const CSS = "src/app/globals.css"
const JUDGE = "src/components/judgment-buttons.tsx"
const FIELD = "src/components/field-touch-inputs.tsx"
const BAR = "src/components/form-action-bar.tsx"
const AUTO = "src/hooks/use-auto-save.ts"
const CAMERA = "src/components/camera-input.tsx"
const CRUMB = "src/components/breadcrumb.tsx"
const NAV = "src/components/itiran-form-nav.tsx"
const MEASURE = "src/components/measure-header-inputs.tsx"
const ITIRAN = "src/components/itiran-form.tsx"
const DEVICE = "src/components/device-table-inputs.tsx"
const LICENSE = "src/components/license-editor.tsx"
const SHOKAKI = "src/components/shokaki-bekki1-form.tsx"
const SOUKATSU = "src/components/soukatsu-form.tsx"
// ★総括表の「指摘なし・要改善」のボタンは作成と編集で共有の部品（2026-11-09・編集でも判定を変えられるようになった）
const SOUKATSU_RESULT = "src/components/soukatsu-equipment-details.tsx"
const SOUKATSU_EDIT = "src/components/soukatsu-edit-form.tsx"
const CHOICE = "src/components/bekki-choice-checkboxes.tsx"
const ACTION = "src/lib/action-button.ts"
const NUMERIC_PLACEHOLDERS = ["吐出量(L/min)", "吐出圧力(MPa)", "電流(A)", "電圧(V)", "設定圧力(MPa)", "作動圧力(MPa)", "長さ(m)", "長さ", "口径(mm)", "口径",
    "空質量", "全質量", "ガス質量", "本数", "番号", "例: 67.2", "例: 14.7"]
const FORM_PAGES = fs.readdirSync(path.join(ROOT, "src/app/inspection/[id]/itiran/[itiranId]"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(ROOT, "src/app/inspection/[id]/itiran/[itiranId]", d.name, "page.tsx")))
    .map((d) => `src/app/inspection/[id]/itiran/[itiranId]/${d.name}/page.tsx`)
const ALL = [...new Set([...FORMS, CYLINDER, CSS, JUDGE, FIELD, BAR, AUTO, CAMERA, CRUMB, NAV, MEASURE, ITIRAN, DEVICE, LICENSE, SOUKATSU, SOUKATSU_RESULT, SOUKATSU_EDIT, CHOICE, ACTION, ...FORM_PAGES])]

/** <Input ... /> を 1 つずつ（属性に => があるので正規表現の [^>] では切れない） */
const inputsOf = (src) => {
    const out = []
    let i = 0
    for (;;) {
        const a = src.indexOf("<Input", i)
        if (a < 0) return out
        const b = src.indexOf("/>", a)
        out.push(src.slice(a, b + 2))
        i = b + 2
    }
}

function check(files) {
    const problems = []
    // 1. 16px（タッチ端末・レイヤーの外）
    const css = files[CSS]
    const rule = css.match(/@media \(pointer: coarse\) \{\s*input:not\(\[type="checkbox"\]\)[^{]*select,\s*textarea \{\s*font-size: 16px;/)
    if (!rule) problems.push(`${CSS}: タッチ端末で入力欄を 16px にしていない（iPhone が押すたびに拡大する）`)
    else if (/@layer[^{]*\{[^}]*@media \(pointer: coarse\)/.test(css)) problems.push(`${CSS}: 16px の指定がレイヤーの中にある（text-sm などのユーティリティに負ける）`)
    // 2. キーボード
    for (const [f, src] of Object.entries(files)) {
        if (!f.endsWith(".tsx")) continue
        for (const el of inputsOf(src)) {
            const ph = el.match(/placeholder="([^"]*)"/)?.[1]
            if (ph && NUMERIC_PLACEHOLDERS.includes(ph) && !/inputMode="(decimal|numeric)"/.test(el)) problems.push(`${f}: 数字の欄「${ph}」で数字のキーボードが出ない`)
            if (/value=\{inspectorTel\}/.test(el) && !/type="tel"/.test(el)) problems.push(`${f}: 点検者の TEL で電話のキーボードが出ない`)
        }
    }
    if (!/placeholder="電話番号を入力"\n\s*type="tel"/.test(files[ITIRAN])) problems.push(`${ITIRAN}: 点検者一覧表の電話番号で電話のキーボードが出ない`)
    if (!/type="date"\n\s*value=\{toDateInputValue\(h\.date\)\}/.test(files[MEASURE])) problems.push(`${MEASURE}: 測定ごとの点検年月日が日付を選ぶ欄でない（「/」まで打つ）`)
    // 3. 繰り返し
    {
        const src = files[CYLINDER]
        if (!src.includes("onClick={() => onRowsChange((prev) => copySpecFromPrevious(config, prev, idx))}")) problems.push(`${CYLINDER}: その5 に「前の容器と同じ仕様」が無い`)
        if (!/<div className="grid grid-cols-2 gap-2 border-t[^"]*">\n\s*\{measures\.map\(\(n\) => \(/.test(src)) problems.push(`${CYLINDER}: その5 の測定の値を 2 列に並べていない（縦に長い）`)
        // ★空の容器まで並べると、全部書くのかと思ってやめる。書いた容器だけを出し、押すと 1 本増える
        if (!src.includes("{rows.slice(0, shown).map(") || !src.includes("onClick={() => setOpened(shown + 1)}")) problems.push(`${CYLINDER}: スマホで空の容器まで全部並べている`)
        if (!/inputMode=\{extra\.code \|\| extra\.numeric === false \? undefined : "decimal"\}\n\s*className="h-14 text-base"/.test(src)) problems.push(`${CYLINDER}: スマホの容器の欄で数字のキーボードが出ないか、欄が 56px 未満`)
        const pc = src.slice(src.indexOf("<table"), src.indexOf("</table>"))
        for (const el of inputsOf(pc)) if (/spec|s\.key|_value/.test(el) && !/inputMode="decimal"/.test(el)) problems.push(`${CYLINDER}: 表の数字の欄で数字のキーボードが出ない（タブレット）`)
    }
    if (!/const fillMarks = \(picked/.test(files[SHOKAKI]) || !/onClick=\{\(\) => fillMarks\(MARKS\.filter\(\(k\) => bulkMarks\[k\]\)\)\}/.test(files[SHOKAKI])) problems.push(`${SHOKAKI}: 種別（A〜F）をまとめて付けられない`)
    // ★ホース・ポンプ性能の欄は splitInput が描く（placeholder が式なので、上の 2 では見つからない）。欄の名前は名前の一覧から描く
    if (!/const splitInput = \([^\n]*inputMode: "decimal" \| "numeric" = "decimal"\)/.test(files[BASE]) || !/placeholder=\{placeholder\}\n\s*inputMode=\{inputMode\}/.test(files[BASE])) problems.push(`${BASE}: ホース・ポンプ性能の欄で数字のキーボードが出ない`)
    if (!/name: "長さ\(m\)", inputMode: "decimal"[^\n]*name: "本数", inputMode: "numeric"[^\n]*name: "口径\(mm\)", inputMode: "decimal"/.test(files[BASE])) problems.push(`${BASE}: スマホのホースの欄で数字のキーボードが出ない`)
    // 4・5・8. 帯・判定のボタン・自動保存（共通ベースと消火器）
    for (const f of FORMS) {
        const src = files[f]
        if (!/<FormActionBar onSave=\{handleSave\} onPreview=\{handlePreview\}[^\n]*error=\{error\} \/>/.test(src)) problems.push(`${f}: 画面下の帯（保存・プレビュー・表へ移動）が無い`)
        if (!/<div className="space-y-6" data-form-action-root>/.test(src)) problems.push(`${f}: 帯の「表へ移動」が表の見出しを探す範囲（data-form-action-root）が無い`)
        if (/<select\n\s*className="w-full h-9 border border-input rounded-md bg-background px-2 text-sm"\n\s*value=\{[^\n]*\}\n\s*onChange=\{\(e\) => [^\n]*"judgment"/.test(src)) problems.push(`${f}: スマホの判定がプルダウンのまま`)
        if (!/<JudgmentButtons\n/.test(src)) problems.push(`${f}: スマホの判定のボタンが無い`)
        if (!/useAutoSave\(payload, \(\) => persistDraftRef\.current\(false\), /.test(src)) problems.push(`${f}: 自動保存（5 秒後・別のアプリに切り替えた瞬間）が無い`)
        // ★2026-10-24 から主な操作のボタン（lib/action-button・スマホは横いっぱい・高さ 56px）。以前は 44px
        for (const [h, c] of [["handleSave", "SAVE_BUTTON"], ["handlePreview", "PREVIEW_BUTTON"], ["handleDownload", "DOWNLOAD_BUTTON"]]) {
            if (!src.includes(`<Button type="button" onClick={${h}} disabled={busy} className={${c}}>`)) problems.push(`${f}: 一番下のボタン（${h}）が主な操作の大きさ（lib/action-button）でない`)
        }
    }
    if (!/const BASE = "h-auto min-h-14 w-full /.test(files[ACTION])) problems.push(`${ACTION}: 主な操作のボタンがスマホで横いっぱい・高さ 56px でない`)
    const judge = files[JUDGE]
    if (!/if \(!\(pressed && keep\)\) onChange\(pressed \? "" : o\.v\)/.test(judge) || !/v: "良"/.test(judge) || !/v: "否"/.test(judge)) problems.push(`${JUDGE}: 良・否のボタンの値が今までと違う（"" / 良 / 否）`)
    // h-11（44px）か、現場向けに高くした h-14（56px）。どちらの枝も 44px 以上であること
    // ★keep（もう一度押しても消さない）の様式では、空欄に戻す道が別に要る（該当しない行は空欄で出す）
    if (!/again === value && \([\s\S]*?onChange\(""\)[\s\S]*?空欄にする/.test(judge)) problems.push(`${JUDGE}: 押しても消えない判定に、空欄に戻す道が無い`)
    if (!/className=\{`\$\{tall \? "h-14 [^"]*" : "h-11 [^"]*"\} /.test(judge)) problems.push(`${JUDGE}: 判定のボタンが 44px 未満`)
    // 現場向けの入力（手袋の親指で押す）。前の行の欄が勝手に閉じると、iPhone では押している所が跳ねる（自動で合わせるのは Chrome だけ）
    const field = files[FIELD]
    if ((field.match(/\bmin-h-14\b/g) ?? []).length < 2 || (field.match(/(?<!min-)\bh-14 w-/g) ?? []).length < 2) problems.push(`${FIELD}: 種類・数・候補の押す所が 56px 未満`)
    // ★消すと、打ち始めた 1 字めで下の欄が上へ動く／もう一度押して消えると、「見た」の確認で中身が無くなる
    if (!field.includes("disabled={typed}") || !field.includes("onClick={() => onChange(phrase)}")) problems.push(`${FIELD}: 不良内容の候補が、打っている途中で消えるか、もう一度押すと消える`)
    // ★まとめて付けた種類は、まとめて取り消せる（1 行ずつだと最大 38 行）
    if ((files[SHOKAKI].match(/\bundoFill\b/g) ?? []).length < 3) problems.push(`${SHOKAKI}: まとめて付けた種類を取り消す道が無い`)
    if (!field.includes("prev.includes(id) ? prev : [...prev, id]")) problems.push(`${FIELD}: 種類の欄を開くと、前の行の欄が閉じる`)
    if (!/const kindStatus = bulkMarksMessage\n\s*\?\? \(noMarkCount === 0/.test(files[SHOKAKI]) || files[SHOKAKI].includes("{kindStatus && ")) problems.push(`${SHOKAKI}: 種類の知らせの行が、あとから増える`)
    const auto = files[AUTO]
    if (!/addEventListener\("visibilitychange", onVisibility\)/.test(auto) || !/addEventListener\("pagehide", flush\)/.test(auto)) problems.push(`${AUTO}: 別のアプリに切り替えた瞬間に保存しない`)
    if (!/document\.visibilityState === "hidden"/.test(auto)) problems.push(`${AUTO}: 画面に戻ったときにも保存してしまう（隠れたときだけ）`)
    const bar = files[BAR]
    if (!/className="fixed inset-x-0 bottom-0 [^"]*md:hidden"/.test(bar)) problems.push(`${BAR}: 帯が画面下に固定されていない（またはパソコンにも出る）`)
    // ★帯の高さぶんの余白は、ページのいちばん下の「次へ」（ItiranFormNavBottom）が取る（2026-10-20・録音 102）
    if (!/export function ItiranFormNavBottom[\s\S]*?className="[^"]*\bpb-24\b[^"]*md:pb-0/.test(files[NAV])) problems.push(`${NAV}: いちばん下の「次へ」が帯の高さぶんの余白を取っていない（最後の欄・次へが帯に隠れる）`)
    for (const [f, src] of Object.entries(files)) {
        if (!f.startsWith("src/app/inspection/")) continue
        if (/<ItiranFormNav\n/.test(src) && !/<ItiranFormNavBottom\n/.test(src)) problems.push(`${f}: いちばん下に「次へ」が無い（上にしか無い・帯の余白も無い）`)
    }
    // 6・7
    if (!/<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">\n\s*<h3/.test(files[CAMERA])) problems.push(`${CAMERA}: 点検写真の見出しとボタンがスマホでも横並び（見出しが縦に折れる）`)
    if ((files[CRUMB].match(/min-h-11 md:min-h-0/g) ?? []).length < 2) problems.push(`${CRUMB}: パンくずが 44px 未満`)
    // ★上と下の 2 か所（下は 2026-10-20 から）。どちらも 44px
    const backLinks = [...files[NAV].matchAll(/<Link href=\{hubHref\} className="([^"]*)"/g)].map((m) => m[1])
    if (backLinks.length < 2 || backLinks.some((c) => !/\bmin-h-11\b/.test(c))) problems.push(`${NAV}: 「← 点検票の一覧に戻る」が 44px 未満（上・下）`)
    if (!/className=\{`inline-flex min-h-11 md:min-h-0 items-center gap-1 px-3 py-1\.5 text-xs font-medium rounded-full/.test(files[SOUKATSU_RESULT])) problems.push(`${SOUKATSU_RESULT}: 総括表の「指摘なし・要改善」がスマホで 44px 未満`)
    for (const f of [SOUKATSU, SOUKATSU_EDIT]) if (!/<EquipmentResultButtons\n/.test(files[f])) problems.push(`${f}: 総括表の「指摘なし・要改善」が共有のボタン（44px）を使っていない`)
    if (!/<label key=\{opt\.value\} className=\{`inline-flex [^`]*\$\{tall \? "min-h-14 [^"]*" : "min-h-11 [^"]*"\} md:min-h-8`\}/.test(files[CHOICE])) problems.push(`${CHOICE}: 選ぶ欄（専用・兼用など）がスマホで 44px 未満`)
    // 8. 英数字の欄
    for (const [f, re, label] of [[DEVICE, /<Input \{\.\.\.CODE_INPUT_PROPS\} placeholder="型式"/g, "測定機器の型式"], [LICENSE, /<Input \{\.\.\.CODE_INPUT_PROPS\}[^\n]*placeholder="交付番号"/g, "交付番号"]]) {
        if ((files[f].match(re) ?? []).length < 2) problems.push(`${f}: ${label}の欄で自動の大文字・修正を切っていない`)
    }
    if (!/<Input \{\.\.\.CODE_INPUT_PROPS\} aria-label=\{`容器\$\{idx \+ 1\} 容器番号`\}/.test(files[CYLINDER]) || !files[CYLINDER].includes('field("cylinder_no", "容器番号", { code: true })') || !files[CYLINDER].includes("{...(extra.code ? CODE_INPUT_PROPS : {})}")) problems.push(`${CYLINDER}: 容器番号の欄で自動の大文字・修正を切っていない`)
    return problems
}

const files = Object.fromEntries(ALL.map((f) => [f, read(f)]))

if (SELF_TEST) {
    const neg = check(files)
    if (neg.length) {
        console.log("自己診断: 現状が既にNG（陰性対照が成立しない）")
        for (const p of neg) console.log("   ", p)
        process.exit(1)
    }
    const mut = (f, from, to) => {
        const next = files[f].replace(from, to)
        if (next === files[f]) { console.log(`自己診断: 書き換えられない: ${f} ${String(from).slice(0, 40)}`); process.exit(1) }
        return { ...files, [f]: next }
    }
    const base = BASE
    const mutants = [
        ["16px をやめる", mut(CSS, "font-size: 16px;", "font-size: 14px;"), "16px にしていない"],
        ["16px をレイヤーの中へ", mut(CSS, "@media (pointer: coarse) {", "@layer base { @media (pointer: coarse) {"), "レイヤーの中"],
        ["その5 の値の数字キーボードを外す", mut(CYLINDER, 'extra.numeric === false ? undefined : "decimal"', "extra.numeric === false ? undefined : undefined"), "容器の欄で数字のキーボードが出ない"],
        ["その5 の表の数字キーボードを外す", mut(CYLINDER, 'placeholder={s.placeholder} inputMode="decimal"', "placeholder={s.placeholder}"), "表の数字の欄で数字のキーボードが出ない"],
        ["空の容器まで全部並べる", mut(CYLINDER, "rows.slice(0, shown).map(", "rows.map("), "空の容器まで全部並べている"],
        ["容器番号の自動修正を戻す", mut(CYLINDER, 'field("cylinder_no", "容器番号", { code: true })', 'field("cylinder_no", "容器番号")'), "容器番号の欄で自動の大文字"],
        ["ホースの欄の数字キーボードを外す", mut(base, "inputMode={inputMode}\n", ""), "ホース・ポンプ性能の欄で数字のキーボードが出ない"],
        ["点検者の TEL を文字の欄に戻す", mut(base, '<Input aria-label="点検者の電話番号" type="tel" autoComplete="tel" value={inspectorTel}', '<Input aria-label="点検者の電話番号" value={inspectorTel}'), "電話のキーボード"],
        ["測定の日付を文字の欄に戻す", mut(MEASURE, 'type="date"\n', ""), "日付を選ぶ欄でない"],
        ["前の容器と同じ仕様を外す", mut(CYLINDER, "onClick={() => onRowsChange((prev) => copySpecFromPrevious(config, prev, idx))}", "onClick={() => {}}"), "前の容器と同じ仕様"],
        ["種別のまとめ付けを外す", mut(SHOKAKI, "onClick={() => fillMarks(MARKS.filter((k) => bulkMarks[k]))}", "onClick={() => {}}"), "まとめて付けられない"],
        ["帯を外す", mut(base, "<FormActionBar onSave", "<div data-x onSave"), "画面下の帯"],
        ["判定をプルダウンに戻す", mut(base, "<JudgmentButtons\n", "<JudgmentButtonsX\n"), "判定のボタンが無い"],
        ["判定のボタンを小さくする", mut(JUDGE, '"h-11 ', '"h-9 '), "判定のボタンが 44px 未満"],
        ["現場向けの数のボタンを小さくする", mut(FIELD, "inline-flex h-14 w-16", "inline-flex h-9 w-9"), "押す所が 56px 未満"],
        ["候補をもう一度押すと消えるに戻す", mut(FIELD, "onClick={() => onChange(phrase)}", 'onClick={() => onChange(value === phrase ? "" : phrase)}'), "もう一度押すと消える"],
        ["まとめて付けた種類の取り消しを外す", mut(SHOKAKI, "onClick={undoFill}", "onClick={() => {}}"), "取り消す道が無い"],
        ["種類の欄を 1 行だけ開くに戻す", mut(FIELD, "prev.includes(id) ? prev : [...prev, id]", "[id]"), "前の行の欄が閉じる"],
        ["種類の知らせを、あるときだけ出すに戻す", mut(SHOKAKI, '<span role="status" className="text-[15px] text-slate-700">{kindStatus}</span>', '{kindStatus && <span role="status">{kindStatus}</span>}'), "あとから増える"],
        ["消えない判定を、空欄に戻せない", mut(JUDGE, 'onChange("")', "undefined"), "空欄に戻す道が無い"],
        ["判定の未入力に戻せない", mut(JUDGE, 'onChange(pressed ? "" : o.v)', "onChange(o.v)"), "値が今までと違う"],
        ["共通ベースの自動保存を外す", mut(base, "useAutoSave(payload, () => persistDraftRef.current(false), ", "void (payload, () => persistDraftRef.current(false), "), "自動保存"],
        ["切り替えた瞬間の保存を外す", mut(AUTO, 'window.addEventListener("pagehide", flush)', ""), "切り替えた瞬間"],
        ["帯の余白を外す", mut(NAV, "pb-24 sm:flex-row", "sm:flex-row"), "余白を取っていない"],
        ["第6 の下の「次へ」を外す", mut(FORM_PAGES.find((f) => f.includes("/inert-gas/")), "<ItiranFormNavBottom\n", "<ItiranFormNavBottomX\n"), "いちばん下に「次へ」が無い"],
        ["写真の見出しを横並びに戻す", mut(CAMERA, '<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">', '<div className="flex items-center justify-between">'), "縦に折れる"],
        ["戻るリンクを小さく戻す", mut(NAV, 'className="inline-flex min-h-11 items-center text-brand-600', 'className="text-brand-600'), "点検票の一覧に戻る"],
        ["一番下の保存ボタンを小さく戻す", mut(base, "onClick={handleSave} disabled={busy} className={SAVE_BUTTON}", 'onClick={handleSave} disabled={busy} className="bg-slate-700"'), "一番下のボタン（handleSave）"],
        ["主な操作のボタンを小さく戻す", mut(ACTION, "h-auto min-h-14 w-full ", "h-auto min-h-10 w-full "), "高さ 56px"],
        ["総括表の指摘なし・要改善を小さく戻す", mut(SOUKATSU_RESULT, "inline-flex min-h-11 md:min-h-0 items-center gap-1 px-3", "inline-flex items-center gap-1 px-3"), "指摘なし・要改善"],
        ["総括表の編集の画面が共有のボタンを使わない", mut(SOUKATSU_EDIT, "<EquipmentResultButtons\n", "<EquipmentResultButtonsX\n"), "共有のボタン"],
        ["型式の自動修正を戻す", mut(DEVICE, '<Input {...CODE_INPUT_PROPS} placeholder="型式"', '<Input placeholder="型式"'), "測定機器の型式"],
    ]
    for (const [label, m, expect] of mutants) {
        if (!check(m).some((x) => x.includes(expect))) { console.log(`自己診断: ${label} → 検出できない`); process.exit(1) }
        console.log(`  陽性対照: ${label} → 検出`)
    }
    console.log("  陰性対照: 16px・キーボード・繰り返し・帯・判定のボタン・自動保存・写真・タップの大きさ・英数字の欄")
    console.log("SELF_TEST_OK")
    process.exit(0)
}

const problems = check(files)
console.log("iPhone での入力のしやすさを検査: 16px・キーボード・繰り返し・帯・判定・自動保存・写真・タップ・英数字")
if (problems.length) {
    console.log("★NG:")
    for (const p of problems) console.log("   ", p)
    process.exit(1)
}
console.log("IPHONE_INPUT_OK")
