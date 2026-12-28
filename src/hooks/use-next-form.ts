"use client"

import { useEffect, useState } from "react"
import { canOpenOffline, hasListCopy } from "@/lib/offline-ready"

/** いちばん新しい中身が、サーバーに届いていないわけ（null … 届いている）。device … 端末にはある／newer … どちらを残すか選んでもらう前／failed … 残せなかった・断られた */
export type NotSent = "device" | "newer" | "failed" | null

export type NextForm = {
    /** 「次へ」の行き先（null … 出さない）。label … 大きな知らせのボタン／text … 下の帯 */
    go: { href: string; label: string; text: string } | null
    /** 大きな知らせに添える 1 文 */
    note: string | null
}
/** 圏外でも開けるか。form … 次の点検票／list … 点検票の一覧 */
type Opens = { form: boolean; list: boolean }

/** @param opens null … 調べている */
export function nextFormFor({ next, list, notSent, opens }: {
    next: { href: string; label: string }
    /** 点検票の一覧 */
    list: string
    notSent: NotSent
    opens: Opens | null
}): NextForm {
    if (notSent === null || (notSent === "device" && opens?.form)) return { go: { ...next, text: "次へ進む" }, note: null }
    if (notSent !== "device" || !opens) return { go: null, note: null }
    return {
        // ★行き止まりにしない。次の点検票が開けなくても、一覧から、ほかの点検票へ行ける
        go: opens.list ? { href: list, label: "点検票の一覧へ", text: "一覧へ" } : null,
        note: next.href === `${list}/output` ? "結果の出力は、電波の届く所でできます。" : "次の点検票は、電波の届く所で開いてください。",
    }
}

/**
 * 点検票を入れ終えたあとの「次へ」。★端末にだけ残せたときは、次の画面が圏外でも開けるかを確かめてから出す（2026-12-28）。
 *   以前は何も出さず、保存したあと、次に何をするのか分からなかった
 * @param again 変わったら、もう一度確かめる（「保存」を押したとき）
 */
export function useNextForm(next: { href: string; label: string }, list: string, notSent: NotSent, again: unknown): NextForm {
    const [checked, setChecked] = useState<{ href: string; opens: Opens } | null>(null)
    const waiting = notSent === "device"
    useEffect(() => {
        if (!waiting) return
        let left = false
        void Promise.all([canOpenOffline(next.href), hasListCopy(list)]).then(([form, hasList]) => {
            if (!left) setChecked({ href: next.href, opens: { form, list: hasList } })
        })
        return () => { left = true }
    }, [waiting, next.href, list, again])
    return nextFormFor({ next, list, notSent, opens: checked?.href === next.href ? checked.opens : null })
}
