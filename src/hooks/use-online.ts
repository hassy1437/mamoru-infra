"use client"

import { useSyncExternalStore } from "react"

const onChanged = (listener: () => void) => {
    window.addEventListener("online", listener)
    window.addEventListener("offline", listener)
    return () => {
        window.removeEventListener("online", listener)
        window.removeEventListener("offline", listener)
    }
}

/** 端末が「電波あり」と答えているか。★「あり」でも、弱くて届かないことがある */
export const useOnline = (): boolean => useSyncExternalStore(onChanged, () => navigator.onLine, () => true)
