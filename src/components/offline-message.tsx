"use client"

import { useEffect, useState } from "react"
import { WifiOff } from "lucide-react"

/** つながるかどうかを見る小さなファイル（★HEAD なので、写しを作る部品〈public/sw.js〉を通らない） */
const PROBE = "/icons/icon-192.svg"
const RETRY_MS = 10_000

/**
 * 圏外で、端末に写しが無い画面の代わりに出る。★URL は開こうとした画面のまま（public/sw.js が中身だけ差し替える）。
 * つながったら、その画面を開き直す。/offline?logout=1 は、圏外でログアウトしたとき（src/components/logout-flow.tsx）
 */
export default function OfflineMessage() {
    const [loggedOut, setLoggedOut] = useState(false)

    useEffect(() => {
        const { pathname, search } = window.location
        const afterLogout = pathname === "/offline" && new URLSearchParams(search).has("logout")
        // eslint-disable-next-line react-hooks/set-state-in-effect -- URL はブラウザでしか読めない（この画面の写しは、どの画面の代わりにも使う）
        setLoggedOut(afterLogout)

        let stopped = false
        const retry = async () => {
            if (stopped) return
            try {
                const response = await fetch(PROBE, { method: "HEAD", cache: "no-store" }) // fetch-ok: 電波が戻ったかを見る（PDF ではない）
                if (!response.ok || stopped) return
            } catch {
                return
            }
            stopped = true
            if (pathname !== "/offline") window.location.reload()
            else window.location.replace(afterLogout ? "/login" : "/tool")
        }
        const onVisible = () => { if (document.visibilityState === "visible") void retry() }

        void retry()
        const timer = setInterval(retry, RETRY_MS)
        window.addEventListener("online", retry)
        document.addEventListener("visibilitychange", onVisible)
        return () => {
            stopped = true
            clearInterval(timer)
            window.removeEventListener("online", retry)
            document.removeEventListener("visibilitychange", onVisible)
        }
    }, [])

    return (
        <div className="text-center space-y-4">
            <WifiOff className="w-16 h-16 text-slate-400 mx-auto" />
            <h1 className="text-2xl font-bold text-slate-800">{loggedOut ? "ログアウトしました" : "オフラインです"}</h1>
            <p className="text-slate-500 max-w-md">
                {loggedOut
                    ? "いまはインターネットに接続できません。つながると、ログインの画面が開きます。"
                    : "インターネットに接続できません。つながると、この画面を自動で開き直します。"}
            </p>
        </div>
    )
}
