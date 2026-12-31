"use client"

import { useId, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Loader2, Lock, Trash2 } from "lucide-react"
import { friendlyError } from "@/lib/error-messages"
import { supabase } from "@/lib/supabase"

/** 消した結果。count は消えた件数 */
type Removed = { error: { message: string } | null; count: number }

/**
 * 消す枠（物件・点検者・測定機器・消火器の台帳・2027-01-01）。それぞれの画面のいちばん下に置く。
 * ★一覧には置かない。以前は一覧のカードごとに「削除」があり、親指で送るときに押しやすかった
 * ★見た目は総括表の「この点検を削除」（delete-soukatsu-button.tsx）と同じ
 */
export function DeleteSection({ title, note, blocked = null, confirmText, backTo, remove }: {
    title: string
    note: string
    /** 消せないわけ。あればボタンを出さず、これだけ出す */
    blocked?: string | null
    confirmText: string
    /** 消したあとに開く一覧 */
    backTo: string
    remove: () => Promise<Removed>
}) {
    const router = useRouter()
    const titleId = useId()
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [gone, setGone] = useState(false)

    const onDelete = async () => {
        if (!window.confirm(confirmText)) return
        setDeleting(true)
        setError(null)
        setGone(false)
        const { error: failed, count } = await remove().catch((e: unknown): Removed => ({ error: { message: String(e) }, count: 0 }))
        // ★消えた件数を確かめる。ほかの人が先に消した・消す権限が無いときは、エラーなしで 0 件になる。
        //   一覧へ戻ってしまうと、消えていないのに消えたように見える
        if (failed || count === 0) {
            setError(failed ? `削除できませんでした。${friendlyError(failed.message)}` : "削除できませんでした。もう消えているか、削除の権限がありません。")
            setGone(!failed)
            setDeleting(false)
            return
        }
        // ★消した画面に「戻る」で帰って来ても何も無いので、履歴に残さない
        router.replace(backTo)
        router.refresh()
    }

    return (
        <section aria-labelledby={titleId} className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 id={titleId} className="text-sm font-semibold text-slate-800">{title}</h2>
            {blocked ? (
                <p role="note" className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-slate-600">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                    <span>{blocked}</span>
                </p>
            ) : (
                <>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">{note}</p>
                    <button
                        type="button"
                        onClick={onDelete}
                        disabled={deleting}
                        aria-busy={deleting}
                        className="mt-3 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                    >
                        {deleting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                        {deleting ? "削除中..." : "削除する"}
                    </button>
                    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
                    {gone && <Link href={backTo} className="inline-flex min-h-11 items-center text-sm font-bold text-brand-700 underline underline-offset-2">一覧に戻る</Link>}
                </>
            )}
        </section>
    )
}

/** 台帳の 3 つ。★どれも報告書へは写して使うので、消しても作った報告書は変わらない */
const LEDGERS = {
    inspectors: { title: "この点検者を削除", note: "もう作った報告書の点検者は変わりません。", ask: (name: string) => `「${name}」を削除しますか？\nこの操作は取り消せません。` },
    measuring_instruments: { title: "この測定機器を削除", note: "もう入れた点検票の値は変わりません。", ask: (name: string) => `「${name}」を台帳から削除しますか？\nもう入れた点検票の値は変わりません。この操作は取り消せません。` },
    extinguisher_groups: { title: "この行を削除", note: "報告書の中身は変わりません。", ask: (name: string) => `「${name}」の行を台帳から削除しますか？\n報告書の中身は変わりません。この操作は取り消せません。` },
} as const

export function DeleteFromLedger({ table, id, name, backTo }: { table: keyof typeof LEDGERS; id: string; name: string; backTo: string }) {
    const { title, note, ask } = LEDGERS[table]
    return (
        // ★「更新する」のすぐ下に来ないように離す
        <div className="mx-auto mt-16 max-w-4xl">
            <DeleteSection
                title={title}
                note={note}
                confirmText={ask(name)}
                backTo={backTo}
                remove={async () => {
                    const { data, error } = await supabase.from(table).delete().eq("id", id).select("id")
                    return { error, count: data?.length ?? 0 }
                }}
            />
        </div>
    )
}
