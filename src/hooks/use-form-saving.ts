"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import type { SaveNoticeInfo } from "@/components/save-notice"
import type { useFormDraft } from "@/hooks/use-form-draft"
import { formatJstShort, formatJstTime } from "@/lib/date-utils"
import { CHOOSE_FIRST, NOT_SAVED_ANYWHERE, NOT_SWAPPED, RESTORED_FROM_DEVICE, SAVED_ON_DEVICE_SHORT, SENT_LATER } from "@/lib/draft-messages"
import type { NewerSave, SaveResult } from "@/lib/draft-saver"
import { friendlyError } from "@/lib/error-messages"
import { keepResending } from "@/lib/resend"

/** 「保存済み 16:04」。読めなければ null */
const savedLabel = (value?: string | null) => {
    const at = value ? formatJstShort(value) : ""
    return at ? `保存済み ${at}` : null
}

/**
 * 点検票の「保存」の結果を画面に出すところ（23 の点検票で同じ）。
 *   保存の順番・ほかの人の分を消さない決まりは src/lib/draft-saver.ts、送り直しは src/lib/resend.ts
 */
export function useFormSaving<P>({
    draft: { save, keepMine, takeTheirs, waiting },
    savedUpdatedAt,
    fill,
    onPressed,
}: {
    draft: Pick<ReturnType<typeof useFormDraft>, "save" | "keepMine" | "waiting"> & { takeTheirs: () => Promise<Partial<P> | null> }
    savedUpdatedAt?: string | null
    /** 中身を画面に入れる */
    fill: (payload: Partial<P>) => void
    /** 本人が「保存」を押したあと */
    onPressed: () => void
}) {
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saveMessage, setSaveMessage] = useState<string | null>(savedLabel(savedUpdatedAt))
    /** 「保存」を押したときの大きな知らせ */
    const [saveNotice, setSaveNotice] = useState<SaveNoticeInfo | null>(null)
    const closeSaveNotice = useCallback(() => setSaveNotice(null), [])
    /** 端末にだけあって、まだ送れていないか（圏外では次の画面が開かず行き止まりになるので、「次へ進む」を出さない） */
    const [unsent, setUnsent] = useState(false)
    /** どちらを残すか、選んでもらっている保存 */
    const [pending, setPending] = useState<{ newer: NewerSave; onDevice: boolean } | null>(null)
    /** その窓を出しているか（「このまま続ける」のあとは閉じて、帯から開き直せる。帯からは、選ぶところを出す） */
    const [choosing, setChoosing] = useState<"told" | "pick" | null>(null)
    const told = useRef(false)
    /** まだ送れていない控えを、画面に戻した回数 */
    const [returned, setReturned] = useState(0)
    const latest = useRef({ fill, onPressed })
    useEffect(() => { latest.current = { fill, onPressed } })

    /** @returns 残せた場所（server・device・none）。残せない・選んでもらう間は false */
    const show = useCallback((result: SaveResult, { byUser, quiet = false }: { byUser: boolean; quiet?: boolean }) => {
        if (result.where === "failed") {
            if (quiet) return false
            const text = result.error ? friendlyError(result.error.message) : NOT_SAVED_ANYWHERE
            setError(text)
            toast.error(text)
            // ★前の保存の「電波が戻ったときに送ります」を残さない（待っても送れない）
            setSaveNotice(null)
            return false
        }
        setError(null)
        setUnsent(result.where === "device" || result.where === "newer")
        if (result.where === "newer") {
            setSaveMessage(CHOOSE_FIRST)
            setSaveNotice(null)
            setPending({ newer: result.newer, onDevice: result.onDevice })
            // ★「このまま続ける」のあと、書くたびに窓を出さない。「保存」を押したら、また出す
            if (byUser || !told.current) setChoosing("told")
            told.current = true
            return false
        }
        told.current = false
        setPending(null)
        if (result.where === "device") setSaveMessage(SAVED_ON_DEVICE_SHORT)
        if (result.where === "server") setSaveMessage(`保存済み ${formatJstTime(new Date())}`)
        return result.where
    }, [])

    /** byUser … 本人がボタンを押した（自動保存と区別する） */
    const persistDraft = useCallback(async (clearMessage = true, byUser = clearMessage) => {
        setError(null)
        if (clearMessage) setSaveMessage(null)
        return show(await save({ byUser }), { byUser })
    }, [save, show])

    const press = useCallback(async (work: () => Promise<string | false>) => {
        setSaving(true)
        setSaveNotice(null)
        const where = await work()
        setSaving(false)
        latest.current.onPressed()
        if (where === "server" || where === "device") setSaveNotice({ at: Date.now(), where })
    }, [])
    const handleSave = useCallback(() => press(() => persistDraft()), [persistDraft, press])

    const resend = async (quiet: boolean) => {
        const where = show(await save({ byUser: false }), { byUser: false, quiet })
        if (where === "server") {
            toast.success(SENT_LATER)
            // 「まだ送れていません」の大きな知らせが出ていれば、替える
            setSaveNotice((now) => now && { at: Date.now(), where })
        }
        return where
    }
    const latestResend = useRef(resend)
    useEffect(() => { latestResend.current = resend })
    useEffect(() => keepResending({ waiting, resend: (quiet) => latestResend.current(quiet) }), [waiting])

    // ★開いて戻したら、すぐ送る。自動保存を待つと、ほかの人の分とぶつかっている知らせが 5 秒ほど遅れ、その間は選ぶ所が無い
    useEffect(() => { if (returned > 0 && navigator.onLine) void latestResend.current(true) }, [returned])

    /** どちらを残すか選んだとき（src/components/newer-save-dialog.tsx） */
    const handleKeepMine = useCallback(() => {
        setPending(null)
        return press(async () => show(await keepMine(), { byUser: true }))
    }, [keepMine, press, show])
    const handleTakeTheirs = useCallback(async () => {
        try {
            const theirs = await takeTheirs()
            if (theirs) latest.current.fill(theirs)
        } catch {
            toast.error(NOT_SWAPPED)
            return
        }
        told.current = false
        setUnsent(false)
        setSaveMessage(savedLabel(pending?.newer.updatedAt))
        setPending(null)
    }, [pending, takeTheirs])
    const chooseLater = useCallback(() => setChoosing(null), [])

    /** 端末の控えを画面に入れたとき */
    const showRestored = useCallback((found: { unsent: boolean; savedAt: string }) => {
        setUnsent(found.unsent)
        if (found.unsent) setReturned((n) => n + 1)
        setSaveMessage(found.unsent ? RESTORED_FROM_DEVICE : savedLabel(found.savedAt))
    }, [])

    const choice = choosing && pending ? { ...pending, picking: choosing === "pick" } : null
    /** 「このまま続ける」のあと、下の帯に出すもの */
    const chooseReminder = pending && !choosing ? { text: "残すほうを選ぶ", onPress: () => setChoosing("pick") } : null

    return {
        persistDraft, handleSave, saving, error, setError, saveMessage, setSaveMessage, saveNotice, closeSaveNotice, unsent, showRestored,
        choice, chooseReminder, handleKeepMine, handleTakeTheirs, chooseLater,
    }
}
