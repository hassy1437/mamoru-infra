"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, Loader2, RotateCw, WifiOff } from "lucide-react"
import { useAuth } from "@/components/auth-provider"
import { Button } from "@/components/ui/button"
import { hasMyUnsentForms } from "@/lib/device-copies"
import { sessionOwnerId } from "@/lib/session-owner"

/** つながるかどうかを見る小さなファイル（★HEAD なので、写しを作る部品〈public/sw.js〉を通らない） */
const PROBE = "/icons/icon-192.svg"
const RETRY_MS = 10_000
/** 電波が弱いと、返事が来ないまま待ち続けることがある */
const GIVE_UP_MS = 8_000

/**
 * 圏外で、端末に写しが無い画面の代わりに出る。★URL は開こうとした画面のまま（public/sw.js が中身だけ差し替える）。
 * つながったら、その画面を開き直す。/offline?logout=1 は、圏外でログアウトしたとき（src/components/logout-flow.tsx）
 */
export default function OfflineMessage() {
    const { ownerId } = useAuth()
    const [loggedOut, setLoggedOut] = useState(false)
    const [kept, setKept] = useState(false)
    const [canGoBack, setCanGoBack] = useState(false)
    const [checking, setChecking] = useState(false)
    const [stillOffline, setStillOffline] = useState(false)
    const stopped = useRef(false)

    /** つながっていれば開き直す。@returns つながったか */
    const retry = useCallback(async (): Promise<boolean> => {
        try {
            const response = await fetch(PROBE, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(GIVE_UP_MS) }) // fetch-ok: 電波が戻ったかを見る（PDF ではない）
            if (!response.ok) return false
        } catch {
            return false
        }
        if (stopped.current) return true
        stopped.current = true
        const { pathname, search } = window.location
        if (pathname !== "/offline") window.location.reload()
        else window.location.replace(new URLSearchParams(search).has("logout") ? "/login" : "/tool")
        return true
    }, [])

    useEffect(() => {
        const { pathname, search } = window.location
        // eslint-disable-next-line react-hooks/set-state-in-effect -- URL と履歴はブラウザでしか読めない（この画面の写しは、どの画面の代わりにも使う）
        setLoggedOut(pathname === "/offline" && new URLSearchParams(search).has("logout"))
        setCanGoBack(window.history.length > 1)

        stopped.current = false
        const again = () => { if (!stopped.current) void retry() }
        const onVisible = () => { if (document.visibilityState === "visible") again() }

        again()
        const timer = setInterval(again, RETRY_MS)
        window.addEventListener("online", again)
        document.addEventListener("visibilitychange", onVisible)
        return () => {
            stopped.current = true
            clearInterval(timer)
            window.removeEventListener("online", again)
            document.removeEventListener("visibilitychange", onVisible)
        }
    }, [retry])

    // ★圏外で書いて次の画面へ進むと、ここに出る。「消えたのでは」と思わせない（自分の分があるときだけ言う）
    useEffect(() => {
        let cancelled = false
        hasMyUnsentForms(ownerId ?? sessionOwnerId(document.cookie)).then((v) => { if (!cancelled) setKept(v) }, () => {})
        return () => { cancelled = true }
    }, [ownerId])

    const openAgain = async () => {
        setChecking(true)
        setStillOffline(false)
        if (await retry()) return
        setChecking(false)
        setStillOffline(true)
    }

    return (
        <div className="w-full max-w-md space-y-4 text-center">
            <WifiOff className="w-16 h-16 text-slate-400 mx-auto" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-slate-800">{loggedOut ? "ログアウトしました" : "オフラインです"}</h1>
            {!loggedOut && kept && (
                <p className="rounded-lg border border-emerald-700 bg-emerald-50 px-4 py-3 text-[17px] font-bold leading-normal text-emerald-950">
                    書いた点検票は、<span className="inline-block">この端末に残っています。</span>
                </p>
            )}
            <p className="text-base leading-relaxed text-slate-700">
                {loggedOut
                    ? "いまはインターネットに接続できません。つながると、ログインの画面が開きます。"
                    : <>この画面は、電波が無いと開けません。<span className="inline-block">つながると自動で開きます。</span></>}
            </p>
            {!loggedOut && (
                <div className="space-y-3 pt-2">
                    {canGoBack && (
                        <Button type="button" className="h-14 w-full text-base" onClick={() => window.history.back()}>
                            <ArrowLeft className="mr-2 h-5 w-5" aria-hidden="true" />前の画面へ戻る
                        </Button>
                    )}
                    <Button type="button" variant="outline" className="h-14 w-full text-base" disabled={checking} onClick={openAgain}>
                        {checking ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> : <RotateCw className="mr-2 h-5 w-5" aria-hidden="true" />}もう一度開く
                    </Button>
                    <p role="status" className="min-h-6 text-base text-slate-700">{stillOffline && "まだつながりません。電波の届く所で押してください。"}</p>
                </div>
            )}
        </div>
    )
}
