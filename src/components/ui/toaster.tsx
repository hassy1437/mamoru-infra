"use client"

import { Toaster as SonnerToaster } from "sonner"

/** 上の帯（app-header.tsx）と圏外の帯（offline-indicator.tsx）は、どちらも高さ 48px。★重ねると「困ったとき」が 3 秒押せない */
const BELOW_HEADER = { top: 56 }

export function Toaster() {
    return (
        <SonnerToaster
            position="top-center"
            offset={BELOW_HEADER}
            mobileOffset={BELOW_HEADER}
            richColors
            toastOptions={{
                duration: 3000,
                style: {
                    fontSize: "14px",
                },
            }}
        />
    )
}
