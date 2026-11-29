/**
 * トップ（/）ログイン画面化 E2E（入口の両系統を必ず確認）
 * 出力: .tmp/top-login/manifest.json
 * テスト用の口座（.env.local の TEST_EMAIL）を使用（新規データ作成なし）。
 * ★ログインの画面の確かめは /auth/v1/token を page.route で差し替える（本番に送らない・M-B1・2026-11-29）。
 *   ログインしたあとの確かめは scripts/lib-e2e-login.mjs のリンクで入る（本番の generateLink・メールは送らない）。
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
const OUT = path.join(process.cwd(), ".tmp", "top-login")
fs.mkdirSync(OUT, { recursive: true })
const manifest = { checks: [] }
function check(n, c, d = "") { manifest.checks.push({ name: n, pass: !!c, detail: d }); console.log(c ? "[PASS]" : "[FAIL]", n, d) }
const pathOf = (u) => { try { return new URL(u).pathname + new URL(u).search } catch { return u } }

async function main() {
  const browser = await chromium.launch()

  // ===== 未ログイン系（fresh context, no cookies）=====
  {
    const ctx = await browser.newContext({ locale: "ja-JP" })
    const page = await ctx.newPage()

    // 1) 未ログインで / → /login
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 90000 })
    await page.waitForTimeout(800)
    check("未ログイン: / → /login", new URL(page.url()).pathname === "/login", pathOf(page.url()))
    check("未ログイン: /login にログインフォーム表示", await page.locator("#email").isVisible().catch(() => false))

    // 2) 未ログインで /tool（保護パス）→ /login?redirectTo=/tool
    await page.goto(`${BASE}/tool`, { waitUntil: "domcontentloaded", timeout: 90000 })
    await page.waitForTimeout(800)
    check("未ログイン: /tool → /login?redirectTo=/tool",
      new URL(page.url()).pathname === "/login" && new URL(page.url()).searchParams.get("redirectTo") === "/tool",
      pathOf(page.url()))

    await ctx.close()
  }

  // ===== ログインの画面そのもの（★本番には送らない・/auth/v1/token は page.route で差し替える・M-B1・2026-11-29）=====
  {
    const ctx = await browser.newContext({ locale: "ja-JP" })
    const page = await ctx.newPage()
    let reply = null
    const sentTokens = []
    await page.route("**/auth/v1/token**", async (route) => {
      let body = {}
      try { body = JSON.parse(route.request().postData() || "{}") } catch { body = {} }
      // ★トークンそのものは残さない（有無だけ）
      sentTokens.push(!!body.gotrue_meta_security?.captcha_token)
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify(reply) })
    })
    const submit = async () => {
      // ロボットよけの部品があるとき（NEXT_PUBLIC_TURNSTILE_SITE_KEY）は、トークンが取れてボタンが押せるまで待つ
      await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled, null, { timeout: 60000 })
      await page.click('button[type="submit"]')
    }
    const shown = (text) => page.getByText(text).first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false)

    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 })
    await page.locator("#email").waitFor({ state: "visible", timeout: 90000 })
    await page.waitForTimeout(800)
    await page.fill("#email", "no-such-user-toplogin@example.com")
    await page.fill("#password", "not-a-real-password")

    reply = { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }
    await submit()
    check("画面: パスワード違いは今までの文", await shown("メールアドレスまたはパスワードが正しくありません。"))

    reply = { code: 400, error_code: "captcha_failed", msg: "captcha protection: request disallowed (timeout-or-duplicate)" }
    await submit()
    check("画面: ロボットよけで断られたときだけ別の文", await shown("ロボットでないことの確かめが通りませんでした。もう一度お試しください。"))
    check("画面: 断られたらログインの画面に残る", new URL(page.url()).pathname === "/login", pathOf(page.url()))

    const hasWidget = (await page.locator("[data-captcha]").count()) > 0
    check(hasWidget ? "画面: 部品があるときは 2 回ともトークンを渡す" : "画面: 部品が無いときはトークンを渡さない（いまと同じ）",
      sentTokens.length === 2 && sentTokens.every((t) => t === hasWidget), `部品=${hasWidget} トークン=${JSON.stringify(sentTokens)}`)
    await ctx.close()
  }

  // ===== ログイン系 =====
  {
    const ctx = await browser.newContext({ locale: "ja-JP" })
    const page = await ctx.newPage()

    // 3) テスト用の口座でリンクから入る → /tool
    // ★ログインの画面（パスワード）はロボットよけで断られるので、1 回だけ使えるリンクで入る（M-B1・scripts/lib-e2e-login.mjs）
    //   ★ログインの画面の成功の道（パスワードが合う → 印を付ける → 戻り先へ）は、この E2E では見ていない
    //     （本物のパスワードのログインはオンにすると通らず、page.route では本物のセッションが作れないため）
    await loginPage(page, { base: BASE, env: ENV })
    check("リンクで入って /tool（ログインの画面は通らない）", new URL(page.url()).pathname === "/tool", pathOf(page.url()))

    // 4) ログイン済みで / → /tool
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 90000 })
    await page.waitForTimeout(800)
    check("ログイン済み: / → /tool", new URL(page.url()).pathname === "/tool", pathOf(page.url()))

    // 5) ログイン済みで /login → /tool（既存 middleware ガード維持）
    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 })
    await page.waitForTimeout(800)
    check("ログイン済み: /login → /tool（既ガード維持）", new URL(page.url()).pathname === "/tool", pathOf(page.url()))

    // 6) ログアウト → /login
    await page.goto(`${BASE}/tool`, { waitUntil: "domcontentloaded", timeout: 90000 })
    // ★画面の準備（ハイドレーション）を待ってから押す。開発サーバーを起こした直後は、待たないと押しても何も起きず落ちた（2026-11-29）
    await page.waitForLoadState("networkidle").catch(() => {})
    await page.waitForTimeout(800)
    await page.getByRole("button", { name: /ログアウト/ }).first().click().catch(async () => {
      // ボタン名が異なる場合のフォールバック
      await page.locator("button", { hasText: "ログアウト" }).first().click()
    })
    await page.waitForURL((u) => u.pathname === "/login", { timeout: 60000 }).catch(() => {})
    check("ログアウト → /login", new URL(page.url()).pathname === "/login", pathOf(page.url()))

    // 7) ログアウト後に / → /login（未ログインに戻った確認）
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 90000 })
    await page.waitForTimeout(800)
    check("ログアウト後: / → /login", new URL(page.url()).pathname === "/login", pathOf(page.url()))

    await ctx.close()
  }

  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8")
  await browser.close()
  const passed = manifest.checks.filter((c) => c.pass).length
  console.log(`\n=== checks: ${passed}/${manifest.checks.length} ===`)
  if (passed !== manifest.checks.length) process.exit(2)
}
main().catch((e) => { console.error("FATAL", e); try { fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2)) } catch {} process.exit(1) })
