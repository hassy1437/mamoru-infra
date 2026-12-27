"use client"

import { usePathname } from "next/navigation"
import { useEffect, useState, useSyncExternalStore } from "react"
import { WifiOff } from "lucide-react"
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

    if (!offline) return null

    return (
        <div className="fixed top-0 left-0 right-0 z-[9999] bg-amber-400 text-amber-950 text-center py-2 px-4 text-[15px] font-medium leading-snug flex items-center justify-center gap-2 shadow-md">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            {isItiranInputPath(pathname) ? (
                <p>
                    <span className="inline-block">オフラインです。</span>
                    <span className="inline-block">{notKept ? "この画面を閉じると、消えます" : "書いたものは、この端末に残ります"}</span>
                </p>
            ) : "オフラインです"}
        </div>
    )
}
