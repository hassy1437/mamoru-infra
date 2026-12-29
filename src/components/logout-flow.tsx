"use client"

import { useCallback, useEffect, useId, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { useAuth } from "@/components/auth-provider"
import { Button } from "@/components/ui/button"
import { ACTION_BUTTON, ACTION_ROW, ACTION_ROW_SECONDARY } from "@/lib/action-button"
import {
    collectLeftovers,
    deleteLeftovers,
    forgetAll,
    hasLeftovers,
    reconcileDrafts,
    type LeftoverGroup,
    type Leftovers,
} from "@/lib/device-copies"
import { endSession, leaveSignedOut } from "@/lib/end-session"
import { stopPreparing } from "@/lib/offline-ready"
import { holdSending, sendingEnded } from "@/lib/send-drafts"
import { createClient } from "@/lib/supabase/client"

/**
 * ログアウト（「ログアウト」のボタンと、招待の画面の「ログアウトして、…」で同じ）。
 *   ・端末にしか無いもの（まだ送れていない入力・点検写真）が残っていれば、消すものを選んでもらう。無ければ何も聞かない
 *   ・圏外でも、この端末のログインは必ず切れる（src/lib/end-session.ts）。画面の写しと保存済みの控えも消す
 */
const CHECK_SERVER_MS = 5000

type Choice = "mineDrafts" | "minePhotos" | "unknownDrafts" | "unknownPhotos"

/** 時間内にできたか（失敗しても、待たずに進む） */
const doneWithin = (work: Promise<boolean>, ms: number) =>
    Promise.race([work.catch(() => false), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))])

export function useLogoutFlow(after = "/login") {
    const router = useRouter()
    const { ownerId } = useAuth()
    const [busy, setBusy] = useState(false)
    const [leftovers, setLeftovers] = useState<Leftovers | null>(null)
    const [compared, setCompared] = useState(true)
    // ★始めてから、終わる・やめる・失敗するまで、まだ送れていない分を送らない（「消す」と選んでいる間に送ってしまう）
    const leaving = busy || leftovers !== null
    useEffect(() => (leaving ? holdSending() : undefined), [leaving])

    const finish = useCallback(async () => {
        // ★取っている途中の画面が、ログアウトのあとに届かないようにする
        stopPreparing()
        const online = navigator.onLine
        const { reached, cleared } = await endSession(createClient(), { online })
        if (!cleared) {
            toast.error("ログアウトできませんでした。もう一度お試しください。")
            setBusy(false)
            return
        }
        await forgetAll()
        if (reached) {
            router.push(after)
            router.refresh()
            return
        }
        // ★サーバーに届いていないときは、画面ごと開き直す（開いたままだと、画面の中のログインの情報が残る）
        leaveSignedOut(online ? after : "/offline?logout=1")
    }, [after, router])

    const start = useCallback(async () => {
        setBusy(true)
        // 送っている途中の 1 枚は、終わってから数える
        await doneWithin(sendingEnded().then(() => true), CHECK_SERVER_MS)
        const client = createClient()
        // サーバーに同じ中身が入っている控えは、聞かずに片付ける
        const reachable = navigator.onLine && await doneWithin(reconcileDrafts(client, ownerId), CHECK_SERVER_MS)
        setCompared(reachable)
        // ★端末の保存先を使えないときは、残っているものも無い
        const found = await collectLeftovers(reachable ? client : null, ownerId).catch(() => null)
        if (found && hasLeftovers(found)) {
            setLeftovers(found)
            setBusy(false)
            return
        }
        await finish()
    }, [finish, ownerId])

    const confirm = useCallback(async (target: { drafts: string[]; photos: string[] }) => {
        setBusy(true)
        try {
            await deleteLeftovers(target)
        } catch {
            // ★消えていないのに、消えたと思ったまま端末を渡さないように、ログアウトせずに止める
            toast.error("端末から消せませんでした。もう一度お試しください。")
            setBusy(false)
            return
        }
        await finish()
    }, [finish])

    const dialog = leftovers && createPortal(
        <LeftoversDialog leftovers={leftovers} compared={compared} busy={busy} onCancel={() => setLeftovers(null)} onConfirm={confirm} />,
        document.body,
    )
    return { start, busy, dialog }
}

function LeftoversDialog({
    leftovers,
    compared,
    busy,
    onCancel,
    onConfirm,
}: {
    leftovers: Leftovers
    /** サーバーの中身と比べられたか（圏外・通信の失敗では false） */
    compared: boolean
    busy: boolean
    onCancel: () => void
    onConfirm: (target: { drafts: string[]; photos: string[] }) => void
}) {
    const titleId = useId()
    const [chosen, setChosen] = useState<ReadonlySet<Choice>>(new Set())
    const toggle = (choice: Choice) =>
        setChosen((prev) => {
            const next = new Set(prev)
            if (!next.delete(choice)) next.add(choice)
            return next
        })

    const { mine, unknown } = leftovers
    const submit = () => {
        const pick = (choice: Choice, ids: string[]) => (chosen.has(choice) ? ids : [])
        onConfirm({
            drafts: [...pick("mineDrafts", mine.drafts.map((d) => d.key)), ...pick("unknownDrafts", unknown.drafts.map((d) => d.key))],
            photos: [...pick("minePhotos", mine.photos), ...pick("unknownPhotos", unknown.photos)],
        })
    }
    const hasUnknown = unknown.drafts.length > 0 || unknown.photos.length > 0

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
                <h2 id={titleId} className="text-lg font-bold text-slate-900">この端末に残っているものがあります</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    消すものに印を付けてください。<strong className="text-slate-900">消すと元に戻せません。</strong>
                    印を付けなければ、この端末に残ります。
                </p>

                <LeftoverChoices
                    group={mine}
                    draftTitle={compared ? "まだ送れていない入力" : "サーバーと比べられない入力"}
                    draftChecked={chosen.has("mineDrafts")}
                    photoChecked={chosen.has("minePhotos")}
                    disabled={busy}
                    onDrafts={() => toggle("mineDrafts")}
                    onPhotos={() => toggle("minePhotos")}
                />

                {hasUnknown && (
                    <div className="mt-5 border-t border-slate-200 pt-4">
                        <h3 className="text-sm font-bold text-slate-800">持ち主が分からないもの</h3>
                        <p className="mt-1 text-sm text-slate-600">この端末をほかの人も使っているときは、その人の分かもしれません。</p>
                        <LeftoverChoices
                            group={unknown}
                            draftTitle={compared ? "サーバーの内容と違う入力" : "サーバーと比べられない入力"}
                            draftChecked={chosen.has("unknownDrafts")}
                            photoChecked={chosen.has("unknownPhotos")}
                            disabled={busy}
                            onDrafts={() => toggle("unknownDrafts")}
                            onPhotos={() => toggle("unknownPhotos")}
                        />
                    </div>
                )}

                <div className={`sticky -bottom-6 -mx-6 -mb-6 mt-5 border-t border-slate-100 bg-white px-6 py-4 ${ACTION_ROW}`}>
                    <Button type="button" variant="outline" disabled={busy} onClick={onCancel} className={ACTION_ROW_SECONDARY}>
                        キャンセル
                    </Button>
                    <Button
                        type="button"
                        disabled={busy}
                        aria-busy={busy}
                        onClick={submit}
                        className={`${ACTION_BUTTON} bg-brand-600 hover:bg-brand-700 text-white`}
                    >
                        {busy ? "ログアウト中…" : chosen.size > 0 ? "消してログアウト" : "残してログアウト"}
                    </Button>
                </div>
            </div>
        </div>
    )
}

function LeftoverChoices({
    group,
    draftTitle,
    draftChecked,
    photoChecked,
    disabled,
    onDrafts,
    onPhotos,
}: {
    group: LeftoverGroup
    draftTitle: string
    draftChecked: boolean
    photoChecked: boolean
    disabled: boolean
    onDrafts: () => void
    onPhotos: () => void
}) {
    // 同じ名前（名前を出せないものなど）は 1 行にまとめる
    const names = [...new Set(group.drafts.map((d) => d.label))]
    return (
        <div className="mt-3 space-y-3">
            {group.drafts.length > 0 && (
                <Choice checked={draftChecked} disabled={disabled} onChange={onDrafts} title={`${draftTitle} ${group.drafts.length} 件`}>
                    <ul className="list-disc space-y-0.5 pl-5">
                        {names.map((name) => <li key={name} className="break-words">{name}</li>)}
                    </ul>
                </Choice>
            )}
            {group.photos.length > 0 && (
                <Choice checked={photoChecked} disabled={disabled} onChange={onPhotos} title={`点検写真 ${group.photos.length} 枚`}>
                    <p>この端末にしかありません。</p>
                </Choice>
            )}
        </div>
    )
}

function Choice({ checked, disabled, onChange, title, children }: {
    checked: boolean
    disabled: boolean
    onChange: () => void
    title: string
    children: React.ReactNode
}) {
    const detailId = useId()
    return (
        <div className="rounded-lg border border-slate-200 px-3 pb-3 text-sm text-slate-600 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold text-slate-900">
                <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={onChange}
                    aria-describedby={detailId}
                    className="h-5 w-5 shrink-0 accent-brand-600"
                />
                {title}
            </label>
            <div id={detailId} className="pl-8">{children}</div>
        </div>
    )
}
