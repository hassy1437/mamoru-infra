"use client"

import { useEffect, useRef } from "react"
import { jumpTo } from "@/components/row-finder"

const KEY = "form-last-row"
/** これより古いものは使わない（次の日に開いた人を、昨日の行へ飛ばさない） */
const MAX_AGE_MS = 2 * 60 * 60 * 1000

type LastRow = { path: string; id: string; at: number }

function read(): LastRow | null {
    try {
        const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as LastRow | null
        return v && typeof v.id === "string" && typeof v.at === "number" ? v : null
    } catch {
        return null
    }
}

/** ★この文書（タブの読み込み）が始まったときに残っていたもの。1 回使ったら消す */
let left: LastRow | null = typeof window === "undefined" ? null : read()

/** この画面を開いたまま読み直しになったか（アプリの中で移ってきたときは false） */
function reloadedHere(): boolean {
    try {
        const nav = performance.getEntriesByType("navigation")[0]
        return !!nav && new URL(nav.name).pathname === location.pathname
    } catch {
        return false
    }
}

/**
 * 読み直しになったとき、最後に触った行へ戻す（2026-12-26・消火器の点検票から）。
 *
 * ■ なぜ要るか
 *   次の場所へ歩くあいだポケットに入れておくと、iPhone は画面を捨てて読み直すことがある。
 *   ブラウザまかせの位置は当てにならず、いちばん下が出て「書いたの消えたんか」となった（現場の人をまねた試し）。
 * ■ 決めたこと
 *   ・覚えるのは画面のアドレス・行の id・時刻だけ（書いた中身は入れない）。このタブの中だけに置き、画面を移ると消す
 *   ・読み直しのときだけ使う。一覧から開いたときは、今までどおり頭から
 *   ・戻す前に自分で触り始めた人は動かさない
 */
export function useReturnToRow(ready: boolean) {
    const touched = useRef(false)
    useEffect(() => {
        const remember = (e: Event) => {
            const id = e.target instanceof Element ? e.target.closest('[id^="row-"]')?.id.replace(/-pc$/, "") : null
            if (!id) return
            try {
                sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, id, at: Date.now() } satisfies LastRow))
            } catch {
                // 置けない設定の端末では、今までどおり（戻らないだけ）
            }
        }
        const touch = () => { touched.current = true }
        document.addEventListener("click", remember, true)
        document.addEventListener("input", remember, true)
        window.addEventListener("touchstart", touch, { passive: true })
        window.addEventListener("wheel", touch, { passive: true })
        return () => {
            document.removeEventListener("click", remember, true)
            document.removeEventListener("input", remember, true)
            window.removeEventListener("touchstart", touch)
            window.removeEventListener("wheel", touch)
            try { sessionStorage.removeItem(KEY) } catch { /* 上と同じ */ }
        }
    }, [])
    useEffect(() => {
        if (!ready || !left) return
        const target = left
        left = null
        if (touched.current || target.path !== location.pathname || Date.now() - target.at > MAX_AGE_MS || !reloadedHere()) return
        // ★ブラウザも同じころに位置を戻す。あとから戻されないように、この 1 回だけ止める
        history.scrollRestoration = "manual"
        const go = () => { if (!touched.current) jumpTo(target.id) }
        const raf = requestAnimationFrame(go)
        // 写真・台帳が遅れて入ると高さが変わるので、少しあとにもう一度だけ合わせる
        const again = window.setTimeout(() => { go(); history.scrollRestoration = "auto" }, 700)
        return () => {
            cancelAnimationFrame(raf)
            window.clearTimeout(again)
            history.scrollRestoration = "auto"
        }
    }, [ready])
}
