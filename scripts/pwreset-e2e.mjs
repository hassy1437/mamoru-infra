/**
 * パスワードリセット 自動検証（メール受信を伴わない範囲）
 * 出力: .tmp/pwreset/manifest.json
 * 注意: 本物のパスワードは変更しない（updateUser は呼ばない＝直アクセスはセッション無で弾かれる）。
 * ★本物の再設定のメールは送らない（/auth/v1/recover は page.route で差し替える・M-B1・2026-11-29）。
 *   最後の回帰だけ本番に触る（scripts/lib-e2e-login.mjs の generateLink・メールは送らない）。
 */
import { chromium } from "@playwright/test"
import fs from "fs"
import path from "path"
import { loginPage } from "./lib-e2e-login.mjs"

const ENV = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean)
    .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, "")])
)
const BASE = "http://localhost:3000"
const OUT = path.join(process.cwd(), ".tmp", "pwreset")
fs.mkdirSync(OUT, { recursive: true })
const manifest = { checks: [] }
function check(n, c, d = "") { manifest.checks.push({ name: n, pass: !!c, detail: d }); console.log(c ? "[PASS]" : "[FAIL]", n, d) }

async function main() {
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ja-JP" })
  const page = await context.newPage()

  // ===== 1) /forgot-password が未ログインで開ける（middleware に弾かれない）=====
  await page.goto(`${BASE}/forgot-password`, { waitUntil: "domcontentloaded", timeout: 120000 })
  await page.getByText("パスワードの再設定").first().waitFor({ timeout: 60000 })
  await page.waitForTimeout(500)
  check("forgot: 未ログインで開ける（/login に飛ばされない）", page.url().includes("/forgot-password"), page.url())
  check("forgot: メール入力欄がある", await page.locator("#email").isVisible())

  // ★本物の再設定のメールは送らない（M-B1・2026-11-29）。/auth/v1/recover は page.route で差し替えて、画面の動きだけを見る。
  //   以前は本番から TEST_EMAIL あてに本物のメールを送っていた（メールの枠はマッチング側と共通・いまは 1 時間 10 通）。
  let recoverReply = { status: 200, body: {} }
  await page.route("**/auth/v1/recover**", (route) =>
    route.fulfill({ status: recoverReply.status, contentType: "application/json", body: JSON.stringify(recoverReply.body) }))
  const sendReset = async (email) => {
    await page.goto(`${BASE}/forgot-password`, { waitUntil: "domcontentloaded", timeout: 60000 })
    await page.locator("#email").waitFor({ timeout: 30000 })
    await page.waitForTimeout(500)
    await page.fill("#email", email)
    // ロボットよけの部品があるとき（NEXT_PUBLIC_TURNSTILE_SITE_KEY）は、トークンが取れてボタンが押せるまで待つ
    const button = page.getByRole("button", { name: "リセットメールを送信" })
    await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled, null, { timeout: 60000 })
    const reqP = page.waitForRequest((r) => r.url().includes("/auth/v1/recover") && r.method() === "POST", { timeout: 20000 }).catch(() => null)
    await button.click()
    return reqP
  }
  const sentShown = () => page.getByText(/再設定用のリンクを送信しました/).first()
    .waitFor({ timeout: 20000 }).then(() => true).catch(() => false)

  // resetPasswordForEmail が呼ばれ、redirectTo が /update-password 直になっていること
  const recoverReq = await sendReset("pwreset-e2e@example.com")
  check("forgot: resetPasswordForEmail(/auth/v1/recover) が POST される", !!recoverReq, recoverReq ? "ok" : "no-request")
  // recover の POST body に redirect_to=/update-password（callback ではない）が入る
  let recoverBody = {}
  try { recoverBody = JSON.parse(recoverReq?.postData() || "{}") } catch { recoverBody = {} }
  // body に無ければ URL クエリにも入りうるので両方見る（URLエンコードを decode して判定）
  const redirectStr = decodeURIComponent(`${recoverBody.redirect_to || ""} ${recoverReq?.url() || ""}`)
  check("forgot: redirectTo が /update-password 直（/auth/callback ではない）",
    redirectStr.includes("/update-password") && !redirectStr.includes("/auth/callback"),
    redirectStr.slice(0, 160))
  // ★ロボットよけ（M-B1）: 部品があるときはトークンを渡し、無いときは渡さない（いまと同じ）。トークンそのものは出さない
  const hasWidget = (await page.locator("[data-captcha]").count()) > 0
  const sentToken = !!recoverBody.gotrue_meta_security?.captcha_token
  check(hasWidget ? "forgot: 部品があるときはトークンを渡す" : "forgot: 部品が無いときはトークンを渡さない（いまと同じ）",
    sentToken === hasWidget, `部品=${hasWidget} トークン=${sentToken}`)
  check("forgot: 送信後に成功メッセージ表示（列挙対策）", await sentShown())

  // ロボットよけ以外で送れなかったとき（上限・存在しない口座で断られる 等）も同じ成功表示（列挙対策）。
  recoverReply = { status: 429, body: { code: 429, error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" } }
  await sendReset("no-such-user-pwreset@example.com")
  check("forgot: 送れなかった（上限）ときも同じ成功表示（列挙対策）", await sentShown())

  // ★ロボットよけで断られたときだけ「送れなかった」と出す（M-B1・口座を探す前の失敗なので列挙にならない・根拠は src/lib/captcha.ts）
  recoverReply = { status: 400, body: { code: 400, error_code: "captcha_failed", msg: "captcha protection: request disallowed (timeout-or-duplicate)" } }
  await sendReset("pwreset-e2e@example.com")
  const captchaMsg = await page.getByText("ロボットでないことの確かめが通りませんでした。もう一度お試しください。").first()
    .waitFor({ timeout: 20000 }).then(() => true).catch(() => false)
  check("forgot: ロボットよけで断られたら「通りませんでした」と出す", captchaMsg)
  check("forgot: ロボットよけで断られたら成功の表示を出さない", (await page.getByText(/再設定用のリンクを送信しました/).count()) === 0)
  check("forgot: ロボットよけで断られたら入力欄が残る（もう一度押せる）", await page.locator("#email").isVisible())
  recoverReply = { status: 200, body: {} }

  // ===== 2) /update-password 直アクセス（セッション無・エラー無）→ 2秒待ちで「リンク無効」=====
  await page.goto(`${BASE}/update-password`, { waitUntil: "domcontentloaded", timeout: 120000 })
  await page.getByText("新しいパスワードの設定").first().waitFor({ timeout: 60000 })
  await page.waitForTimeout(3000) // onAuthStateChange 待ち + 2秒フォールバックの後
  check("update: 未ログインで開ける（/login に飛ばされない）", page.url().includes("/update-password"), page.url())
  const invalid = await page.getByText(/リンクが無効か期限切れ|有効期限が切れ/).first().isVisible().catch(() => false)
  check("update: セッション無で「リンク無効」表示（無限ローディングしない）", invalid)
  check("update: パスワード入力欄が出ていない（セッション無）", (await page.locator("#password").count()) === 0)

  // ===== 2b) /update-password#error=otp_expired → 専用の期限切れメッセージ =====
  // ※ 同一 pathname へのハッシュ違い遷移は SPA で再マウントされず lazy 初期化が再実行
  //   されないため、新しいコンテキスト（フルロード）でアクセスする。
  const ctxErr = await browser.newContext({ locale: "ja-JP" })
  const pageErr = await ctxErr.newPage()
  await pageErr.goto(`${BASE}/update-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`, { waitUntil: "domcontentloaded", timeout: 60000 })
  await pageErr.getByText("新しいパスワードの設定").first().waitFor({ timeout: 60000 })
  await pageErr.waitForTimeout(800)
  const bodyText = await pageErr.locator("body").innerText()
  check("update: #error=otp_expired で専用の期限切れメッセージ", bodyText.includes("有効期限"))
  const reReq = await pageErr.getByRole("link", { name: "再度リクエストする" }).isVisible().catch(() => false)
  check("update: 「再度リクエストする」リンクが出る", reReq)
  check("update: otp_expired 時もパスワード欄を出さない", (await pageErr.locator("#password").count()) === 0)
  await ctxErr.close()

  // ===== 3) login に「パスワードをお忘れの方」リンク → /forgot-password =====
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60000 })
  await page.locator("#email").waitFor({ timeout: 30000 })
  const forgotLink = page.getByRole("link", { name: "パスワードをお忘れの方" })
  check("login: 「パスワードをお忘れの方」リンクがある", await forgotLink.isVisible())
  await forgotLink.click()
  await page.waitForURL("**/forgot-password", { timeout: 15000 })
  check("login: リンクから /forgot-password に飛ぶ", page.url().includes("/forgot-password"))

  // ===== 4) 既存ログイン回帰（テスト用の口座でログイン→/tool）=====
  // クリーンなコンテキストで（前段のレート制限/状態を持ち込まない）。
  // ★ログインの画面（パスワード）はロボットよけで断られるので、1 回だけ使えるリンクで入る（M-B1・scripts/lib-e2e-login.mjs）
  const ctx2 = await browser.newContext({ locale: "ja-JP" })
  const page2 = await ctx2.newPage()
  await loginPage(page2, { base: BASE, env: ENV })
  check("回帰: テスト用の口座でログインでき /tool に遷移", page2.url().includes("/tool"), page2.url())
  await ctx2.close()

  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8")
  await browser.close()
  const passed = manifest.checks.filter((c) => c.pass).length
  console.log(`\n=== checks: ${passed}/${manifest.checks.length} ===`)
  if (passed !== manifest.checks.length) process.exit(2)
}
main().catch((e) => { console.error("FATAL", e); try { fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2)) } catch {} process.exit(1) })
