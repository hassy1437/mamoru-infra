// PDF生成が失敗したとき、業者に何が見えるかを検査する。
//
// ■ なぜ要るか
//   静的検査（check-pdf-error-handling.py）は「ヘルパーを通しているか」しか見ない。
//   通していても文言が役に立たなければ意味がないので、実際に組み立てた文言を確認する。
//   ★特に 422（業者が直せる）と 5xx/通信断（直せない）が区別されていること。
//   区別しないと業者は「自分が直すのか待つのか」を判断できない。
//
// 検査すること:
//   1. 422 … どの項目を何文字短くすればよいかが文言に入る
//   2. 5xx … 入力の修正では直らないことが伝わり、422の文言と混ざらない
//   3. 本文が壊れた422 … 「PDF generation failed」に戻らず、収まらない旨は伝わる
//   4. 通信断（fetch自体の失敗）… 通信エラーの可能性が伝わる
//   5. 納品 … 1 枚でも作れなければ、わけを問わず止める（「それ以外を結合して納品」を選ばせない）
//      ★2026-12-29 に変えた。以前は、サーバの不具合・通信断だけは選ばせていた
//
// 使い方: node scripts/check-pdf-failure-ux.mjs
import fs from "fs"
import path from "path"
import { pathToFileURL } from "url"
import ts from "typescript"

const problems = []
const check = (ok, message) => {
    if (!ok) problems.push(message)
}

// TS のまま実行できないので、この検査用にトランスパイルして読み込む
const load = async (tsPath) => {
    const js = ts.transpileModule(fs.readFileSync(tsPath, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const out = path.join(process.cwd(), "tmp", `${path.basename(tsPath, ".ts")}.uxcheck.mjs`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, js)
    const mod = await import(pathToFileURL(out).href)
    fs.unlinkSync(out)
    return mod
}

const { describePdfFailure, pdfErrorText, PdfRequestError, isFitFailure } = await load(
    "src/lib/pdf-request-error.ts",
)

const resp = (status, body) =>
    new Response(body === undefined ? null : body, {
        status,
        headers: { "Content-Type": "application/json" },
    })

// 1. 422（業者が直せる）
const fit = await describePdfFailure(
    resp(
        422,
        JSON.stringify({
            error: "FIT_FAILED",
            form: "別記様式第2",
            items: [
                { field: "form_name", label: "名称", input: 42, fits: 28, over: 14, hint: "入力を短くしてください", text: "…" },
            ],
        }),
    ),
)
check(fit.kind === "fit", `422 の分類が ${fit.kind}`)
check(fit.message.includes("名称"), "422 の文言に項目名が無い")
check(fit.message.includes("14文字超過"), "422 の文言に超過文字数が無い")
check(fit.message.includes("別記様式第2"), "422 の文言に様式名が無い")
check(fit.items.length === 1, "422 の items が運ばれていない")

// 2. 5xx（業者には直せない）
const srv = await describePdfFailure(resp(500, "{}"))
check(srv.kind === "server", `5xx の分類が ${srv.kind}`)
check(srv.message.includes("入力の修正では直りません"), "5xx で「直せない」ことが伝わらない")
check(!srv.message.includes("短くして"), "5xx なのに入力を短くしろと言っている（分類の混線）")

// 2b. 401（ログインが切れた・2026-09-23 に生成の口を認証つきにした）
const auth = await describePdfFailure(resp(401, JSON.stringify({ error: "unauthorized" })))
check(auth.kind === "auth", `401 の分類が ${auth.kind}`)
check(auth.message.includes("ログインし直して"), "401 でログインし直すことが伝わらない")
check(!auth.message.includes("通信状況"), "401 なのに通信状況を確かめろと言っている（原因と違う行動をさせる）")
check(!isFitFailure(new PdfRequestError(auth)), "isFitFailure が auth を fit と誤判定")

// 3. 本文が壊れた422（分類は保つ）
const broken = await describePdfFailure(resp(422, "not-json"))
check(broken.kind === "fit", `壊れた422 の分類が ${broken.kind}`)
check(broken.message.includes("枠に収まらない"), "壊れた422 で収まらない旨が伝わらない")
check(!/PDF generation failed/.test(broken.message), "汎用文言に戻っている")

// 4. 通信断（fetch 自体が失敗＝PdfRequestError ではない例外）
const netText = pdfErrorText(new TypeError("Failed to fetch"), "PDFダウンロードに失敗しました。")
check(netText.includes("通信エラー"), "通信断で通信エラーの可能性が伝わらない")
check(netText.includes("PDFダウンロード"), "呼び出し側の文脈が消えている")

// pdfErrorText は分類済みならその文言を優先する
check(
    pdfErrorText(new PdfRequestError(fit), "既定文言").includes("名称"),
    "分類済みの文言が既定文言に上書きされている",
)
check(isFitFailure(new PdfRequestError(fit)), "isFitFailure が fit を判定できない")
check(!isFitFailure(new PdfRequestError(srv)), "isFitFailure が server を fit と誤判定")

// 5. 納品は、1 枚でも作れなければ止まる（★抜けた法定書類がオーナーに届き、版として記録されてしまう）
const DELIVER = "src/components/deliver-report-button.tsx"
const deliverProblems = (src) => {
    const out = []
    const need = (ok, message) => { if (!ok) out.push(message) }
    const fitBlock = src.match(/if \(fitFailures\.length > 0\)\s*\{([\s\S]*?)\n            \}/)
    need(fitBlock, "納品ボタンに fitFailures の分岐が無い")
    if (fitBlock) {
        need(!/confirm\(/.test(fitBlock[1]), "fit failure なのに納品可否を選ばせている")
        need(/return/.test(fitBlock[1]), "fit failure で納品を止めていない")
        need(/fitText\(fitFailures\)/.test(fitBlock[1]), "fit failure で、どの項目かを出していない")
    }
    need(/fitText = [\s\S]{0,200}納品できません/.test(src), "納品を止めた理由が文言に無い")
    const failBlock = src.match(/if \(failures\.length > 0\)\s*\{([\s\S]*?)\n            \}/)
    need(failBlock, "納品ボタンに、作れなかった PDF（failures）の分岐が無い")
    if (failBlock) {
        need(!/confirm\(/.test(failBlock[1]), "作れなかった PDF があるのに、納品可否を選ばせている")
        need(/return stop\(/.test(failBlock[1]), "作れなかった PDF があるのに、納品を止めていない")
        need(/pdfFailedWords\(failures\)/.test(failBlock[1]), "どの点検票が作れなかったかを出していない")
    }
    need(!/結合して納品/.test(src.replace(/^\s*\/\/.*$/gm, "")), "「それ以外を結合して納品」の選択肢が残っている")
    const upload = src.indexOf(".upload(")
    need(failBlock && src.indexOf(failBlock[0]) < upload, "作れなかった PDF を見る前に、アップロードしている")
    return out
}
const deliver = fs.readFileSync(DELIVER, "utf8")
for (const p of deliverProblems(deliver)) check(false, p)
// ★壊したら落ちるか（いつも走らせる。見張りの正規表現が古くなって、何も見なくなるのを防ぐ）
const STOP = "return stop(words.why, words.text)\n            }\n\n            // ★納品前の警告"
for (const [label, from, to] of [
    ["選ばせる形に戻す", STOP, 'if (!window.confirm("それ以外を結合して納品しますか？")) return\n            }\n\n            // ★納品前の警告'],
    ["止めずに進む", STOP, "console.warn(words.text)\n            }\n\n            // ★納品前の警告"],
    ["作れなかった PDF を見ない", "if (failures.length > 0) {", "if (false) {"],
    ["枠に収まらなくても進む", "setMessage(fitText(fitFailures))\n                return", "setMessage(fitText(fitFailures))"],
]) {
    check(deliver.includes(from), `逆の確かめが組み立てられない: ${label}`)
    check(deliverProblems(deliver.replace(from, to)).length > 0, `壊しても気づかない: ${label}`)
}

if (problems.length) {
    console.error("PDF_FAILURE_UX_CHECK_FAILED")
    for (const p of problems) console.error(`  - ${p}`)
    process.exit(1)
}
console.log("PDF_FAILURE_UX_CHECK_OK（422/5xx/壊れた本文/通信断 を区別・納品は 1 枚でも作れなければ停止）")
