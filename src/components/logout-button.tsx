"use client"

import { Loader2, LogOut } from "lucide-react"
import { useLogoutFlow } from "@/components/logout-flow"

export default function LogoutButton() {
    const { start, busy, dialog } = useLogoutFlow()

    return (
        <>
            <button
                type="button"
                onClick={start}
                disabled={busy}
                aria-busy={busy}
                className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-500 hover:text-slate-700 transition-colors"
            >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                ログアウト
            </button>
            {dialog}
        </>
    )
}
