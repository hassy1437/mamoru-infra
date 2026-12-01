import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
    CAPTCHA_FAILED,
    CAPTCHA_LOAD_PROBLEM,
    CAPTCHA_NOT_READY,
    TURNSTILE_SCRIPT_SRC,
    captchaSiteKey,
    isCaptchaFailure,
} from "@/lib/captcha"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
const posix = (p: string) => relative(process.cwd(), join(process.cwd(), p)).split("\\").join("/")

/** dir の下の .ts / .tsx / .mjs（テストと node_modules を除く）を探す */
function sources(dir: string, ext: RegExp): string[] {
    return readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) => {
        const p = join(dir, e.name)
        if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(p, ext)
        return ext.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [posix(p)] : []
    })
}

/**
 * ロボットよけ（Cloudflare Turnstile・M-B1・2026-11-29）。
 * ★部品を描かずにソースで見る（このリポジトリのテストは node で回す）。画面の動きは scripts/top-login-e2e.mjs・pwreset-e2e.mjs と手元の確かめ。
 */
describe("site key（NEXT_PUBLIC_TURNSTILE_SITE_KEY）", () => {
    afterEach(() => vi.unstubAllEnvs())

    it("無いとき・空のときは null（＝部品を出さない・トークンを渡さない・いまと同じ）", () => {
        vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "")
        expect(captchaSiteKey()).toBeNull()
        vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "   ")
        expect(captchaSiteKey()).toBeNull()
    })

    it("あるときは前後の空白を外して返す", () => {
        vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", " 1x00000000000000000000AA ")
        expect(captchaSiteKey()).toBe("1x00000000000000000000AA")
    })

    it("★`process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY` の綴りのまま読む（ビルドで埋め込まれる）・秘密の鍵の名前は出てこない", () => {
        const lib = read("src/lib/captcha.ts")
        expect(lib).toContain("process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY")
        for (const f of ["src/lib/captcha.ts", "src/components/turnstile.tsx"]) {
            expect(read(f), f).not.toMatch(/TURNSTILE_SECRET|secret_key|secretKey/i)
        }
    })
})

describe("Supabase がロボットよけで断ったかの見分け（isCaptchaFailure）", () => {
    it("code が captcha_failed のときだけ true", () => {
        expect(isCaptchaFailure({ status: 400, code: "captcha_failed", message: "captcha protection: request disallowed (timeout-or-duplicate)" })).toBe(true)
        expect(isCaptchaFailure({ status: 400, code: "invalid_credentials", message: "Invalid login credentials" })).toBe(false)
        expect(isCaptchaFailure({ status: 429, code: "over_email_send_rate_limit" })).toBe(false)
        expect(isCaptchaFailure(null)).toBe(false)
        expect(isCaptchaFailure(undefined)).toBe(false)
        expect(isCaptchaFailure("captcha_failed")).toBe(false)
    })
})

describe("文（★マッチング側と同じ・英語を出さない）", () => {
    it("3 つの文", () => {
        expect(CAPTCHA_FAILED).toBe("ロボットでないことの確かめが通りませんでした。もう一度お試しください。")
        expect(CAPTCHA_LOAD_PROBLEM).toBe("ロボットでないことの確かめができませんでした。ページを開き直してください。")
        expect(CAPTCHA_NOT_READY).toBe("ロボットでないことの確かめが終わるまで、少しお待ちください。")
        for (const m of [CAPTCHA_FAILED, CAPTCHA_LOAD_PROBLEM, CAPTCHA_NOT_READY]) expect(m).not.toMatch(/[A-Za-z]/)
    })
})

describe("部品（src/components/turnstile.tsx）", () => {
    const src = read("src/components/turnstile.tsx")

    it("Cloudflare の本家から読む・明るい色・日本語・切れたら自動で取り直す", () => {
        expect(TURNSTILE_SCRIPT_SRC.startsWith("https://challenges.cloudflare.com/turnstile/v0/api.js")).toBe(true)
        expect(src).toContain("s.src = TURNSTILE_SCRIPT_SRC")
        expect(src).toContain('theme: "light"')
        expect(src).toContain('language: "ja"')
        expect(src).toContain('"refresh-expired": "auto"')
    })

    it("site key が無いときは何も出さず、スクリプトも読まない", () => {
        expect(src).toContain("if (!siteKey) return null")
        expect(src).toMatch(/useEffect\(\(\) => \{\s*if \(!siteKey\) return/)
        expect(src).toContain("ready: !enabled || token !== null")
        expect(src).toContain("options: enabled && token ? { captchaToken: token } : {}")
    })

    it("読めない・弾かれたときは押せない理由を出す・部品が消えたらトークンを忘れる", () => {
        expect(src).toContain("setProblem(CAPTCHA_LOAD_PROBLEM)")
        expect(src).toMatch(/"error-callback": \(\) => \{\s*onTokenRef\.current\(null\)/)
        expect(src).toMatch(/window\.turnstile\.remove\(widgetId\)[\s\S]*onTokenRef\.current\(null\)\s*\}/)
    })
})

/**
 * ★プライバシーポリシーの見張り（2026-12-01）。部品が Cloudflare のスクリプトを読む作りのあいだは、
 *   ポリシーに Cloudflare への送信を書いておく（★出す順番は「ポリシー → 鍵 → Supabase でオン」・マッチング側の docs/DEPLOYMENT_NOTES.md の M-B1）。
 *   コメントを外し、JSX のタグと空白（改行を含む）を消してから比べる（★コメントに残った字で通らないように・JSX は空白で折り返すため）。
 */
describe("見張り: ロボットよけ（Cloudflare Turnstile）とプライバシーポリシー（src/app/privacy/page.tsx）", () => {
    const stripComments = (src: string) =>
        src
            .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .split(/\r?\n/)
            .filter((l) => !/^\s*\/\//.test(l))
            .join("\n")
    const flat = (src: string) => stripComments(src).replace(/<[^>]+>/g, "").replace(/\s+/g, "")
    const has = (text: string, phrase: string) => text.includes(phrase.replace(/\s+/g, ""))

    it("条件: 部品が Cloudflare の本家からスクリプトを読む作りになっている（★これが崩れたら、この見張りを見直す）", () => {
        expect(TURNSTILE_SCRIPT_SRC.startsWith("https://challenges.cloudflare.com/")).toBe(true)
        expect(stripComments(read("src/components/turnstile.tsx"))).toContain("s.src = TURNSTILE_SCRIPT_SRC")
    })

    it("7 節: 同社へ送られる情報と、入力した内容を読み取らないこと（同社の説明）と、同社が改善にも使うことを書いている", () => {
        const p = flat(read("src/app/privacy/page.tsx"))
        expect(has(p, "Cloudflare, Inc. の確かめ（Turnstile）を使います")).toBe(true)
        expect(has(p, "ロボットかどうかを見分けるための情報が同社へ送られます")).toBe(true)
        expect(has(p, "同社の説明では、この確かめは、入力したメールアドレスやパスワードを読み取りません")).toBe(true)
        expect(has(p, "同社は、これらの情報を、ロボットを見分ける仕組みの改善にも利用します")).toBe(true)
        expect(has(p, "同社が自社の Cookie などを使う場合があります")).toBe(true)
    })

    it("2 節: 利用目的に、ロボットによる不正な送信の防止を書いている", () => {
        const p = flat(read("src/app/privacy/page.tsx"))
        expect(has(p, "不正な利用の防止（ロボットによる不正な送信の防止を含みます）")).toBe(true)
    })
})

describe("見張り: 認証のメールやパスワードのログインを頼む所は、どれもロボットよけのトークンを渡す（★名前で決め打ちしない）", () => {
    // ★Supabase のロボットよけが守る口（ログイン・登録・パスワードの再設定）。足されたら気づく
    const GUARDED = ["signInWithOtp(", "signUp(", "signInWithPassword(", "resetPasswordForEmail("]
    const callers = sources("src", /\.(ts|tsx)$/).filter((f) => GUARDED.some((g) => read(f).includes(g)))

    it("★走査が空振りしていない（いまは 3 ファイル）", () => {
        expect(callers.sort()).toEqual([
            "src/app/forgot-password/page.tsx",
            "src/app/login/page.tsx",
            "src/app/signup/page.tsx",
        ])
    })

    it("どれもトークンを渡し、送ったら作り直し、取れるまで押せず、断られたら別の文を出す", () => {
        for (const f of callers) {
            const s = read(f)
            expect(s, f).toContain("const captcha = useCaptcha()")
            expect(s, f).toContain("...captcha.options")
            expect(s, f).toContain("captcha.renew()")
            expect(s, f).toContain("{captcha.widget}")
            expect(s, f).toMatch(/disabled=\{loading \|\| !captcha\.ready\}/)
            expect(s, f).toContain("if (!captcha.ready)")
            expect(s, f).toContain("isCaptchaFailure(")
            expect(s, f).toContain("CAPTCHA_FAILED")
        }
    })

    it("パスワードを忘れた: ロボットよけ以外の失敗は今までどおり「送りました」（登録済みかを明かさない）", () => {
        const s = read("src/app/forgot-password/page.tsx")
        // 早く戻るのは、確かめが終わる前とロボットよけで断られたときだけ
        const body = s.slice(s.indexOf("const handleSubmit"), s.indexOf("setSent(true)"))
        expect(body.match(/return\n|return\r\n/g)?.length).toBe(2)
        expect(body).toContain("if (captchaFailed) {")
    })
})

describe("見張り: サーバーの鍵（service role）はアプリのコードで使わない（★E2E の手元の .env.local だけ・scripts/lib-e2e-login.mjs）", () => {
    it("src に SUPABASE_SERVICE_ROLE_KEY が出てこない", () => {
        for (const f of sources("src", /\.(ts|tsx)$/)) {
            if (f === "src/lib/captcha.test.ts") continue
            expect(read(f), f).not.toContain("SUPABASE_SERVICE_ROLE_KEY")
        }
    })

    it("どこにも NEXT_PUBLIC_ を付けた名前で出てこない（画面の JS に入れない）", () => {
        for (const f of [...sources("src", /\.(ts|tsx)$/), ...sources("scripts", /\.mjs$/), ".env.example"]) {
            expect(read(f), f).not.toMatch(/NEXT_PUBLIC_[A-Z_]*SERVICE_ROLE/)
        }
    })
})

describe("見張り: E2E・写しの道具はログインの画面（パスワード）を使わない（★ロボットよけをオンにすると断られる）", () => {
    // check-password-mark.mjs はソースの字を探す検査なので除く
    const scripts = sources("scripts", /\.mjs$/).filter((f) => f !== "scripts/check-password-mark.mjs")

    it("TEST_PASSWORD と signInWithPassword( を使うスクリプトが無い", () => {
        for (const f of scripts) {
            if (f === "scripts/lib-e2e-login.mjs") continue
            const s = read(f)
            expect(s, f).not.toContain("TEST_PASSWORD")
            expect(s, f).not.toContain("signInWithPassword(")
        }
    })

    it("ログインする 20 本は共通の手伝い（lib-e2e-login.mjs）を使う", () => {
        const users = scripts.filter((f) => read(f).includes('from "./lib-e2e-login.mjs"'))
        expect(users.length).toBe(20)
    })

    it("共通の手伝い: サーバーの鍵で 1 回だけのリンクを作り /auth/confirm で入る・リンクを出さない", () => {
        const s = read("scripts/lib-e2e-login.mjs")
        expect(s).toContain('generateLink({ type: "magiclink", email: env.TEST_EMAIL })')
        expect(s).toContain("/auth/confirm?token_hash=")
        expect(s).toContain("&type=magiclink")
        expect(s).not.toContain("action_link")
        expect(s).not.toMatch(/console\.(log|info|warn|error)\(/)
    })

    it("共通の手伝い: ★失敗の文にトークン入りの URL を出さない（先に届くかを確かめ、開く所の失敗は URL を含まない文で投げ直す）", () => {
        const s = read("scripts/lib-e2e-login.mjs").replace(/\r\n/g, "\n")
        const body = s.slice(s.indexOf("export async function loginPage"))
        // 届くかの確かめ → トークンを作る、の順
        expect(body.indexOf("await fetch(`${base}/login`")).toBeGreaterThan(0)
        expect(body.indexOf("await fetch(`${base}/login`")).toBeLessThan(body.indexOf("await magicLinkTokenHash(env)"))
        // 開く所（goto・waitForURL）は try で包み、catch では元の文を受け取らず（catch {）、決まった文で投げ直す
        expect(body).toMatch(/try \{\n\s*await page\.goto\(`\$\{base\}\/auth\/confirm\?token_hash=[^\n]*\n\s*await page\.waitForURL\([^\n]*\n\s*\} catch \{\n(\s*\/\/[^\n]*\n)*\s*const ok = await discard\(\)\n\s*throw new Error\("[^"`$]*" \+ leftover\(ok\)\)\n/)
    })

    it("共通の手伝い: ★入れなかったときは、記録に残ったトークンを使えなくしてから止める（next dev の記録に URL が出るため）・できなかったら伝える", () => {
        const s = read("scripts/lib-e2e-login.mjs").replace(/\r\n/g, "\n")
        expect(s).toContain("try { await magicLinkTokenHash(env); return true } catch { return false }")
        expect(s).toMatch(/const leftover = \(ok\) => \(ok \? "" : "★記録に残ったログインのリンクを無効にできませんでした。[^"]+"\)/)
        // 開けなかったとき・ログインの画面に戻されたときの 2 か所
        expect(s.match(/const ok = await discard\(\)\n\s*throw new Error\([^\n]*\+ leftover\(ok\)\)\n/g)?.length).toBe(2)
    })

    it("共通の手伝い: ★口座が無いときは作らずに止める（generateLink の magiclink は口座を作るため）", () => {
        const s = read("scripts/lib-e2e-login.mjs")
        expect(s).toContain("/auth/v1/admin/users?filter=")
        expect(s).toMatch(/if \(!\(await testAccountExists\(env\)\)\) \{\s*throw new Error\(/)
        expect(s.indexOf("await testAccountExists(env)")).toBeGreaterThan(0)
        expect(s.indexOf("await testAccountExists(env)")).toBeLessThan(s.indexOf("admin.auth.admin.generateLink("))
        expect(s).toContain('data.properties.verification_type !== "magiclink"')
    })
})
