"use client"

import { usePathname } from "next/navigation"
import { useEffect, useState, useSyncExternalStore } from "react"
import { WifiOff } from "lucide-react"
import HelpButton from "@/components/help-button"
import { isItiranInputPath } from "@/lib/itiran-input-flow"
import { isNotKept, subscribeNotKept } from "@/lib/not-kept"

/** 圏外のあいだ、画面のいちばん上に出す帯。★端末に控えが残るのは点検票だけ（総括表・点検者一覧などは残らないので、言わない） */
export function OfflineIndicator() {
    const pathname = usePathname()
    const [offline, setOffline] = useState(false)
    const notKept = useSyncExternalStore(subscribeNotKept, isNotKept, () => false)

    useEffect(() => {
        const goOffline = () => setOffline(true)
        const goOnline = () => setOffline(false)

        // eslint-disable-next-line react-hooks/set-state-in-effect -- navigator.onLine はブラウザにしか無いので、マウント後に読む
        setOffline(!navigator.onLine)
        window.addEventListener("offline", goOffline)
        window.addEventListener("online", goOnline)
        return () => {
            window.removeEventListener("offline", goOffline)
            window.removeEventListener("online", goOnline)
        }
    }, [])

    // ★画面いっぱいの窓（PDF・地図・銘板）は、この高さだけ下げる。同じ高さにある「閉じる」が帯の下に隠れて、圏外では閉じられなかった
    useEffect(() => {
        if (!offline) return
        const root = document.documentElement
        root.style.setProperty("--mamoru-offline-bar", "3rem")
        return () => { root.style.removeProperty("--mamoru-offline-bar") }
    }, [offline])

    if (!offline) return null

    // ★高さは、上の帯（app-header.tsx）と同じ 48px まで。重なる上の帯の「困ったとき」と、同じ所に同じボタンを出す
    //   （前は圏外だけ「困ったとき」が隠れて押せなかった）。貼り付いているので、点検票の途中でも押せる
    // ★流れに入れない。電波が切れた瞬間に画面が下へずれて、押し間違える
    return (
        <div className="fixed inset-x-0 top-0 z-[9999] bg-amber-400 text-amber-950 shadow-md">
            <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-2 px-4">
                <p className="flex min-w-0 items-center gap-2 text-[15px] font-medium leading-tight">
                    <WifiOff className="h-4 w-4 shrink-0 max-[359px]:hidden" aria-hidden="true" />
                    <span>
                        <span className="inline-block">圏外です。</span>
                        {isItiranInputPath(pathname) && <span className="inline-block">{notKept ? "画面を閉じると消えます" : "書いたものは残ります"}</span>}
                    </span>
                </p>
                <HelpButton offline />
            </div>
        </div>
    )
}
