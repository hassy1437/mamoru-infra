"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { forgetCopies } from "@/lib/device-copies"
import { markMyPasswordSet } from "@/lib/password-mark"
import { DEFAULT_AFTER_LOGIN, safeNextPath } from "@/lib/safe-next"
import { CAPTCHA_FAILED, CAPTCHA_NOT_READY, isCaptchaFailure } from "@/lib/captcha"
import { useCaptcha } from "@/components/turnstile"
import { Button } from "@/components/ui/button"
import { ACTION_BUTTON_FULL } from "@/lib/action-button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card"
import { Loader2 } from "lucide-react"

function LoginForm() {
    const router = useRouter()
    const searchParams = useSearchParams()
    // ★戻り先はこのアプリの中の相対パスだけ（https://… を入れると、よそのサイトへ出ていた・src/lib/safe-next.ts）
    const redirectTo = safeNextPath(searchParams.get("redirectTo"))
    // ★マッチング側の「点検アプリで開く」から来て、ワンタイムのリンクが使えなかった（src/app/auth/confirm/route.ts）
    const linkInvalid = searchParams.get("error") === "link_invalid"

    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    // ★ロボットよけ（M-B1・src/lib/captcha.ts）。環境変数が無いあいだは何も出さず、トークンも渡さない
    const captcha = useCaptcha()

    // ログインの画面が出た＝この端末のログインが切れている。前の人の画面の写しと、保存済みの控えを消す
    useEffect(() => { void forgetCopies() }, [])

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault()
        // 念のための守り（確かめが終わるまでボタンを押せないので、Enter でもふつうは送られない）
        if (!captcha.ready) {
            setError(CAPTCHA_NOT_READY)
            return
        }
        setLoading(true)
        setError(null)

        const supabase = createClient()
        const { error: authError } = await supabase.auth.signInWithPassword({
            email,
            password,
            options: { ...captcha.options },
        })
        // ★トークンは 1 回しか使えないので、成否にかかわらず部品を作り直す
        captcha.renew()

        if (authError) {
            // ★ロボットよけで断られたときだけ別の文（それ以外は今までどおり、どちらが違うかは言わない）
            setError(isCaptchaFailure(authError) ? CAPTCHA_FAILED : "メールアドレスまたはパスワードが正しくありません。")
            setLoading(false)
            return
        }

        // ★パスワードでログインできた＝本人がパスワードを知っている印（マッチング側の案内の出し分け・#1）
        await markMyPasswordSet(supabase, "app-login")

        router.push(redirectTo)
        router.refresh()
    }

    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center">
                <CardTitle className="text-2xl">ログイン</CardTitle>
                <CardDescription>マモルインフラ にログイン</CardDescription>
            </CardHeader>
            <CardContent>
                <form onSubmit={handleLogin} className="space-y-4">
                    {linkInvalid && !error && (
                        <div role="status" className="bg-amber-50 text-amber-800 p-3 rounded-md border border-amber-200 text-sm">
                            自動でログインできませんでした（リンクの期限が切れたか、すでに使われています）。
                            マッチングの画面からもう一度「点検アプリで開く」を押すか、ここでログインしてください。
                        </div>
                    )}
                    {error && (
                        <div className="bg-red-50 text-red-600 p-3 rounded-md border border-red-200 text-sm">
                            {error}
                        </div>
                    )}
                    <div className="space-y-1">
                        <Label htmlFor="email">メールアドレス</Label>
                        <Input
                            id="email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="example@example.com"
                            required
                        />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="password">パスワード</Label>
                        <Input
                            id="password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="パスワード"
                            required
                        />
                    </div>
                    <p className="text-right text-sm">
                        <Link href="/forgot-password" className="text-brand-600 hover:underline">
                            パスワードをお忘れの方
                        </Link>
                    </p>
                    {captcha.widget}
                    <Button type="submit" className={ACTION_BUTTON_FULL} disabled={loading || !captcha.ready}>
                        {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                        ログイン
                    </Button>
                </form>
                <p className="mt-4 text-center text-sm text-slate-600">
                    アカウントをお持ちでない方は{" "}
                    {/* ★招待の画面から来たときは、新規登録のあとも招待の画面へ戻す（2026-11-08） */}
                    <Link
                        href={redirectTo === DEFAULT_AFTER_LOGIN ? "/signup" : `/signup?redirectTo=${encodeURIComponent(redirectTo)}`}
                        className="text-brand-600 hover:underline"
                    >
                        新規登録
                    </Link>
                </p>
            </CardContent>
        </Card>
    )
}

export default function LoginPage() {
    return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
            <Suspense>
                <LoginForm />
            </Suspense>
        </div>
    )
}
