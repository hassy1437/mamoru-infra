/**
 * ロボットよけ（Cloudflare Turnstile）の決まり（M-B1・2026-11-29）。
 * ★マッチング側（mamoruinfra-web の components/auth/turnstile.tsx）と同じ作り・同じ文。部品は src/components/turnstile.tsx。
 *
 * ■ なぜ
 *   ログイン・登録・パスワードの再設定は、ブラウザから公開の鍵で直接 Supabase に頼める。
 *   悪い人が自動で送るプログラムから連打すると、メールの枠（Resend・1 日 100 通・マッチング側の知らせと共通）を
 *   食われる。Supabase は 1 つをマッチング側と共有しているので、ロボットよけ（CAPTCHA）をオンにすると、
 *   こちらの画面もトークンを渡さないと断られる。
 *
 * ■ 出し方（★環境変数がそろうまで出さない）
 *   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` が無いあいだは何も出さず、Cloudflare のスクリプトも読まない。
 *     トークンも渡さないので、いまと同じ動き（★プライバシーポリシーに Cloudflare を書く前に、
 *     Cloudflare へ情報が送られることはない）。
 *   - 入れたあと、Supabase のダッシュボードでロボットよけをオンにする（★順番を逆にすると、
 *     トークンの無い画面からログインできなくなる）。手順はマッチング側の docs/DEPLOYMENT_NOTES.md
 *     「ログイン・登録のメールにロボットよけ」。
 *
 * ■ あとでヘッダ（CSP）を足すとき
 *   `https://challenges.cloudflare.com` を script-src と frame-src に入れる（入れないと部品が出ず、
 *   ログインのボタンが押せなくなる）。
 */

/** Cloudflare のスクリプト（★Cloudflare の決まりで、写しを置かずに本家から読む） */
export const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

/**
 * 部品が読めない・確かめに失敗したときの文（★押せない理由を必ず出す。広告よけの拡張や会社の網で届かないことがある）。
 * 読み込みの失敗と、確かめの失敗（Cloudflare が弾いた）の両方で出すので、どちらとも取れる言い方にする。
 */
export const CAPTCHA_LOAD_PROBLEM = "ロボットでないことの確かめができませんでした。ページを開き直してください。"
/**
 * 確かめが終わる前に送ろうとしたとき（念のための守り）。
 * ★ボタンを押せないようにしてあるので、Enter でもフォームは送られない（2026-11-29 に画面で見た）。ふつうは出ない文。
 */
export const CAPTCHA_NOT_READY = "ロボットでないことの確かめが終わるまで、少しお待ちください。"
/** Supabase がロボットよけで断ったとき（トークンが切れた・使い回した・偽物） */
export const CAPTCHA_FAILED = "ロボットでないことの確かめが通りませんでした。もう一度お試しください。"

/** 環境変数があるときだけ site key を返す（★`process.env.NEXT_PUBLIC_…` の綴りのまま書く＝ビルドで埋め込まれる） */
export function captchaSiteKey(): string | null {
    const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
    return key && key.trim() !== "" ? key.trim() : null
}

/**
 * Supabase がロボットよけで断ったか（応答の code が `captcha_failed`・マッチング側の lib/otp-error.ts と同じ見分け方）。
 * ★ロボットよけの確かめは口座を探す前に行われるので、これで分けて文を出しても、登録済みかどうかは分からない。
 *   根拠（2026-11-29 に supabase/auth の master 0725a1d で確かめた）：internal/api/api.go:259 で /recover の前に
 *   verifyCaptcha が付き（/otp:268・/signup:232・/token:271 も同じ）、internal/api/middleware.go:247-282 の verifyCaptcha は
 *   口座を探さずに captcha_failed（400）を返す。★本番での裏づけは、オンにしたあとの手順 6（ある口座・無い口座の両方）で見る。
 */
export function isCaptchaFailure(error: unknown): boolean {
    return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "captcha_failed"
}
