"use client"
import { useCallback, useRef } from "react"

/**
 * 点検票の画面の下に固定した帯の高さを、CSS の変数（--mamoru-bottom-bar）に入れる。
 *   使う所: 保存の知らせ（save-notice.tsx・帯の上に出す）と、いちばん下の余白（itiran-form-nav.tsx）。
 *   帯が無い画面・隠れている幅（md 以上など）では 0。
 *   （もとは 2026-11-11 に、右下の相談の丸いボタンを帯の上に上げるために作った。丸いボタンは 2026-12-31 にやめた・help-chat.tsx）
 *   使い方: const barRef = useBottomBarSpace(); <div ref={barRef} className="fixed bottom-0 …">
 *   ★帯があとから出る画面でも効くよう、コールバックの ref にする。
 */
export const BOTTOM_BAR_VAR = "--mamoru-bottom-bar"

export function bottomBarHeight(el: HTMLElement): number {
    const cs = getComputedStyle(el)
    if (cs.display === "none" || cs.visibility === "hidden") return 0
    return Math.ceil(el.getBoundingClientRect().height)
}

export function useBottomBarSpace() {
    const cleanup = useRef<(() => void) | null>(null)
    return useCallback((el: HTMLElement | null) => {
        cleanup.current?.()
        cleanup.current = null
        if (!el) return
        const root = document.documentElement
        const apply = () => root.style.setProperty(BOTTOM_BAR_VAR, `${bottomBarHeight(el)}px`)
        apply()
        const ro = new ResizeObserver(apply)
        ro.observe(el)
        window.addEventListener("resize", apply)
        cleanup.current = () => {
            ro.disconnect()
            window.removeEventListener("resize", apply)
            root.style.removeProperty(BOTTOM_BAR_VAR)
        }
    }, [])
}
