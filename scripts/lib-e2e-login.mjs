/**
 * E2E・写しの道具のログイン（M-B1・2026-11-29）。
 *
 * ■ なぜ
 *   Supabase（マッチング側と共有）でロボットよけ（CAPTCHA）をオンにすると、ログインの画面（パスワード）からは
 *   Cloudflare のトークンが無いと入れない。自動で動かすスクリプトはトークンを取れない。
 *   そこで、サーバーの鍵で 1 回だけ使えるログインのリンクを作り（auth.admin.generateLink・メールは送らない・
 *   ロボットよけの対象外）、手元のアプリの /auth/confirm（マッチング側の「点検アプリで開く」と同じ口）で入る。
 *
 * ■ 要るもの（.env.local）
 *   NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / TEST_EMAIL / SUPABASE_SERVICE_ROLE_KEY
 *   ★SUPABASE_SERVICE_ROLE_KEY は本番を書き換えられる鍵。E2E を流す PC の .env.local だけに置く。
 *     NEXT_PUBLIC_ を付けない・アプリのコード（src）からは使わない（src/lib/captcha.test.ts が見張る）。
 *   ★手元の .env.local は本番を向いている。generateLink は本番の auth.users のテスト用の口座に、1 回だけ使える
 *     トークンを書く（＝流すと本番に触る）。メールは送らない。
 *   ★TEST_PASSWORD は使わなくなった（パスワードのログインはロボットよけで断られるため）。
 *
 * ■ ★鍵とトークンを画面やログに出さない
 *   - 使う前のトークン（token_hash）があれば、公開の鍵だけで本番のテスト用の口座に入れてしまう
 *   - Playwright の失敗の文は開こうとした URL を含む（「… at http://…/auth/confirm?token_hash=…」）。
 *     だから、先に手元のアプリに届くかを確かめてからトークンを作り、開く所の失敗は URL を含まない文で投げ直す
 *   - Supabase の応答の中身（リンク・口座の情報）も出さない
 *   - ★手元の開発サーバー（next dev）は、受けた要求の記録に /auth/confirm?token_hash=… をそのまま出す（2026-11-29 に見た）。
 *     入れたときはトークンを使い切るので無効になる。入れなかったとき（開けない・ログインの画面に戻された）は、
 *     もう一度トークンを作って上書きし（同じ種類の古いトークンは消えてから作られる・supabase/auth の
 *     internal/models/one_time_token.go:144-151）、記録に残った方を使えなくしてから止める。作り直せなかったときは、
 *     止める文でそう伝える
 *
 * ■ ★口座を作らない
 *   generateLink の magiclink は、口座が無いアドレスだと新しく口座を作る（supabase/auth の internal/api/mail.go の
 *   adminGenerateLink・2026-11-29 に master 0725a1d で確かめた）。TEST_EMAIL を打ち間違えると本番に口座ができるので、
 *   先に管理の API（/admin/users?filter=・同 admin.go）で口座があるかを確かめ、無ければ止める。
 */
import fs from "fs"
import { createClient } from "@supabase/supabase-js"

/** .env.local を読む（各スクリプトと同じ読み方） */
export function readEnvLocal(file = ".env.local") {
  return Object.fromEntries(
    fs.readFileSync(file, "utf8").split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean)
      .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, "")])
  )
}

/** テスト用の口座（TEST_EMAIL）が本番にあるか（★無ければ generateLink を呼ばない＝口座を作らない） */
async function testAccountExists(env) {
  const email = env.TEST_EMAIL.trim().toLowerCase()
  const url = `${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "")}/auth/v1/admin/users?filter=${encodeURIComponent(email)}&per_page=50`
  let res
  try {
    res = await fetch(url, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } })
  } catch {
    throw new Error("Supabase に届きませんでした（テスト用の口座を確かめる所・scripts/lib-e2e-login.mjs）")
  }
  if (!res.ok) throw new Error(`テスト用の口座を確かめられませんでした（HTTP ${res.status}）`)
  const body = await res.json().catch(() => ({}))
  return (body.users ?? []).some((u) => (u.email ?? "").toLowerCase() === email)
}

/** テスト用の口座（TEST_EMAIL）の、1 回だけ使えるログインのトークン（hashed_token）を作る */
export async function magicLinkTokenHash(env = readEnvLocal()) {
  const missing = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TEST_EMAIL"].filter((k) => !env[k])
  if (missing.length) {
    throw new Error(`.env.local に ${missing.join(" / ")} がありません（E2E のログインに要る・scripts/lib-e2e-login.mjs）`)
  }
  if (!(await testAccountExists(env))) {
    throw new Error("TEST_EMAIL の口座が本番にありません。口座を作らないよう、ここで止めました（TEST_EMAIL の綴りを確かめてください）")
  }
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: env.TEST_EMAIL })
  const tokenHash = data?.properties?.hashed_token
  if (error || !tokenHash) {
    // ★応答の中身（リンク）は出さない
    throw new Error(`ログインのリンクを作れませんでした: ${error?.message ?? "hashed_token が返らない"}`)
  }
  // ★口座が無かったときは type が signup になって口座ができる（上の確かめのあとに消された、など）。気づけるよう止める
  if (data.properties.verification_type !== "magiclink") {
    throw new Error(`ログインのリンクの種類が magiclink ではありません（${data.properties.verification_type}）。本番に口座ができたかもしれません`)
  }
  return tokenHash
}

/**
 * ブラウザ（Playwright の page）をテスト用の口座でログインさせる。
 * 手元のアプリの /auth/confirm が verifyOtp して Cookie を作り、next へ移る。
 */
export async function loginPage(page, { base = "http://localhost:3000", env = readEnvLocal(), next = "/tool", timeout = 120000 } = {}) {
  // ★先に手元のアプリに届くかを確かめる（届かないまま開くと、失敗の文にトークン入りの URL が出る）
  try {
    await fetch(`${base}/login`, { redirect: "manual" })
  } catch {
    throw new Error(`手元のアプリ（${base}）に届きません。先に npm run dev で起こしてください（ログインのリンクはまだ作っていない）`)
  }
  const tokenHash = await magicLinkTokenHash(env)
  // 入れなかったとき、記録に残ったトークンを使えなくする（作り直して上書きし、新しい方は捨てる）。できたかを返す
  const discard = async () => {
    try { await magicLinkTokenHash(env); return true } catch { return false }
  }
  // ★できなかったときは、止める文で伝える（記録に、使えるトークンが残っている）
  const leftover = (ok) => (ok ? "" : "★記録に残ったログインのリンクを無効にできませんでした。開発サーバーの記録を人に見せず、消してください")
  try {
    await page.goto(`${base}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=magiclink&next=${encodeURIComponent(next)}`, { waitUntil: "domcontentloaded", timeout })
    await page.waitForURL((u) => !u.pathname.startsWith("/auth/confirm"), { timeout })
  } catch {
    // ★元の文は開こうとした URL（トークン入り）を含むので捨てる（catch で受け取らない）
    const ok = await discard()
    throw new Error("ログインのリンクを開けませんでした（時間切れか、手元のアプリが止まった・URL は出さない）" + leftover(ok))
  }
  const landed = new URL(page.url())
  if (landed.pathname.startsWith("/login")) {
    // /auth/confirm でリンクが使えなかった（期限切れ・使用済み）とき、ログインの画面に戻される
    const ok = await discard()
    throw new Error(`ログインできませんでした（/auth/confirm から ${landed.pathname} に戻された）` + leftover(ok))
  }
}
