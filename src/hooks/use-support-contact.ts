"use client"

import { useSyncExternalStore } from "react"
import { supportEmail, supportMailto } from "@/lib/support-contact"

const subscribe = () => () => {}

/**
 * 運営への問い合わせ先を、画面が動き出してから出す（2027-01-01・わけは src/lib/support-contact.ts）。
 * ★サーバーが返すページには載せない。それまでは、字は空白 1 字（行の高さを保つ）、リンクは「お問い合わせ」の画面へ。
 */
export function useSupportContact() {
    const ready = useSyncExternalStore(subscribe, () => true, () => false)
    return {
        email: ready ? supportEmail() : "\u00a0",
        mailto: (subject: string, body?: string) => (ready ? supportMailto(subject, body) : "/contact"),
    }
}
