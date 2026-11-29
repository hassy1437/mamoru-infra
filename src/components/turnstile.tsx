"use client"

import { useEffect, useRef, useState } from "react"
import { CAPTCHA_LOAD_PROBLEM, TURNSTILE_SCRIPT_SRC, captchaSiteKey } from "@/lib/captcha"

/**
 * ロボットよけ（Cloudflare Turnstile）の部品（M-B1・2026-11-29）。決まりと理由は src/lib/captcha.ts。
 *
 * ■ トークン
 *   1 回しか使えず、5 分で切れる。送ったら（成否にかかわらず）`renew()` で部品を作り直す。
 *   切れたら Cloudflare が自動で取り直す（refresh-expired: auto）。そのあいだはボタンを押せないだけで、文は出さない。
 *   部品が消えたら（画面を移ったら）トークンも忘れる。
 * ★このアプリは画面を明るい色に固定している（globals.css の color-scheme: light）ので、部品も theme: "light"。
 */

type TurnstileApi = {
    render: (el: HTMLElement, opts: Record<string, unknown>) => string | null | undefined
    remove: (widgetId: string) => void
}

declare global {
    interface Window {
        turnstile?: TurnstileApi
    }
}

let loading: Promise<TurnstileApi> | null = null

/** Cloudflare のスクリプトを 1 回だけ読む */
function loadTurnstile(): Promise<TurnstileApi> {
    if (window.turnstile) return Promise.resolve(window.turnstile)
    if (loading) return loading
    loading = new Promise<TurnstileApi>((resolve, reject) => {
        const s = document.createElement("script")
        s.src = TURNSTILE_SCRIPT_SRC
        s.async = true
        s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")))
        s.onerror = () => {
            // ★次に開いたときにもう一度読めるよう、失敗した読み込みは忘れる
            loading = null
            s.remove()
            reject(new Error("turnstile load failed"))
        }
        document.head.appendChild(s)
    })
    return loading
}

/** 部品そのもの。トークンが取れたら onToken(token)、切れたら onToken(null)。 */
export function CaptchaWidget({ onToken }: { onToken: (token: string | null) => void }) {
    const siteKey = captchaSiteKey()
    const box = useRef<HTMLDivElement>(null)
    const onTokenRef = useRef(onToken)
    const [problem, setProblem] = useState<string | null>(null)

    useEffect(() => {
        onTokenRef.current = onToken
    }, [onToken])

    useEffect(() => {
        if (!siteKey) return
        let cancelled = false
        let widgetId: string | null | undefined
        loadTurnstile()
            .then((api) => {
                if (cancelled || !box.current) return
                widgetId = api.render(box.current, {
                    sitekey: siteKey,
                    language: "ja",
                    theme: "light",
                    size: "flexible",
                    "refresh-expired": "auto",
                    callback: (token: string) => {
                        setProblem(null)
                        onTokenRef.current(token)
                    },
                    "expired-callback": () => onTokenRef.current(null),
                    "timeout-callback": () => onTokenRef.current(null),
                    "error-callback": () => {
                        onTokenRef.current(null)
                        setProblem(CAPTCHA_LOAD_PROBLEM)
                    },
                    "unsupported-callback": () => {
                        onTokenRef.current(null)
                        setProblem(CAPTCHA_LOAD_PROBLEM)
                    },
                })
            })
            .catch(() => {
                if (!cancelled) setProblem(CAPTCHA_LOAD_PROBLEM)
            })
        return () => {
            cancelled = true
            if (widgetId && window.turnstile) window.turnstile.remove(widgetId)
            // ★部品が消えたら、そのトークンも忘れる（離れて 5 分たってから戻ると、切れたトークンを送ってしまうため）
            onTokenRef.current(null)
        }
    }, [siteKey])

    if (!siteKey) return null
    return (
        <div data-captcha="turnstile">
            <div ref={box} className="min-h-[65px]" />
            {problem && (
                <p className="mt-1 text-xs text-red-600" role="alert">
                    {problem}
                </p>
            )}
        </div>
    )
}

/**
 * フォームで使う形。
 *   - enabled: 環境変数があるか
 *   - ready: 送ってよいか（★無いときはいつも true＝いまと同じ）
 *   - options: signInWithPassword / signUp の options、resetPasswordForEmail の第 2 引数に混ぜる（★無いときは空＝トークンを渡さない）
 *   - renew(): 送ったあとに呼ぶ（トークンは 1 回しか使えない）
 *   - widget: 置く部品（無いときは null）
 */
export function useCaptcha() {
    const enabled = captchaSiteKey() !== null
    const [token, setToken] = useState<string | null>(null)
    const [round, setRound] = useState(0)
    return {
        enabled,
        ready: !enabled || token !== null,
        options: enabled && token ? { captchaToken: token } : {},
        renew: () => {
            setToken(null)
            setRound((r) => r + 1)
        },
        widget: enabled ? <CaptchaWidget key={round} onToken={setToken} /> : null,
    }
}
