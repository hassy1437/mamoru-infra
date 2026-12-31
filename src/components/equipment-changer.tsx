"use client"

import { useRef, useState } from "react"
import { Loader2, Lock, Plus, X } from "lucide-react"
import { toast } from "sonner"
import { useOnline } from "@/hooks/use-online"
import { ALL_EQUIPMENT_TYPES, equipmentCode } from "@/lib/equipment-config"
import { selectedSteps, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import { record } from "@/lib/report-check"
import { createClient } from "@/lib/supabase/client"

/** この点検の設備と、足す・外すのに要ること（サーバーの中身から・点検票の一覧の page.tsx） */
export type ReportEquipment = {
    /** いま入っている設備。written … 総括表に、判定（要改善）・不良内容・措置内容・立会者を書いてある */
    rows: { name: string; written: boolean; settled: boolean }[]
    /** 物件に登録されている設備（物件を選んでいない点検は空） */
    registered: string[]
    /** 確定した報告書か（足すと、増えた分の確定が要る） */
    finalized: boolean
    delivered: boolean
    /** いま足せるか（解約日を迎えた業者は、確定した報告書に足せない） */
    addable: boolean
}

const BUTTON = "inline-flex min-h-14 min-w-24 shrink-0 items-center justify-center gap-1 rounded-xl px-4 text-base font-bold disabled:opacity-50"
const WIDE = "flex min-h-15 w-full flex-col items-center justify-center rounded-xl px-4 py-2 text-[17px] font-bold disabled:opacity-50"
const HEADING = "pb-1 pt-5 text-[15px] font-bold text-slate-700"
const NOTE = "rounded-lg border border-amber-500 bg-amber-50 p-3 text-base leading-relaxed text-amber-950"

/**
 * 点検の設備を足す・外す（2026-12-30・点検票の一覧）。
 *
 * ■ なぜここに置くか
 *   現場で見つけた設備を、書く画面のすぐ下で足せるようにする
 * ■ 決まり（止めるのは DB・マッチング側の change_report_equipment）
 *   ・押したら、総括表と物件の登録に同時に入る。同じ設備をもう一度押しても増えない（返事が切れたら、もう一度押してよい）
 *   ・★確定した設備には「外す」を出さない
 *   ・外すときは「次の点検からも外すか」を聞く。★2 つのボタンは同じ強さにする（片方を目立たせると、読まずにそちらを押す）
 */
export default function EquipmentChanger({ soukatsuId, equipment, primary, writtenForms, refreshing, onChanged }: {
    soukatsuId: string
    equipment: ReportEquipment
    /** 画面でいちばん先に押してほしいとき（点検票が 1 枚も無い） */
    primary: boolean
    /** 書いてある点検票（端末にだけあるものも） */
    writtenForms: ReadonlySet<ItiranInputStepId>
    /** 足した・外したあとの、一覧の読み直しの途中 */
    refreshing: boolean
    onChanged: () => void
}) {
    const sheet = useRef<HTMLDialogElement>(null)
    const online = useOnline()
    /** 外すかを聞いている設備 */
    const [asking, setAsking] = useState<ReportEquipment["rows"][number] | null>(null)
    /** いま送っている設備 */
    const [busy, setBusy] = useState<string | null>(null)
    const [problem, setProblem] = useState<string | null>(null)
    const { rows, registered, finalized, delivered, addable } = equipment

    const inReport = new Set(rows.map((row) => equipmentCode(row.name)))
    const inProperty = new Set(registered.map(equipmentCode))
    const missing = ALL_EQUIPMENT_TYPES.filter((code) => !inReport.has(code))
    // ★物件に登録があって、この点検に無いものを上に（勝手には入れない・勧めもしない）
    const toAdd = [...missing.filter((code) => inProperty.has(code)), ...missing.filter((code) => !inProperty.has(code))]
    const stopped = busy !== null || !online

    const open = () => {
        setAsking(null)
        setProblem(null)
        sheet.current?.showModal()
    }

    async function change(name: string, add: boolean, alsoProperty: boolean) {
        setBusy(name)
        setProblem(null)
        const sent = await record((signal) => createClient().rpc("change_report_equipment", {
            p_soukatsu_id: soukatsuId, p_code: name, p_add: add, p_also_property: alsoProperty,
        }).abortSignal(signal))
        setBusy(null)
        if (sent.kind === "ok") {
            // ★窓を閉じてから知らせる（知らせは、窓の後ろに出る）
            sheet.current?.close()
            toast.success(add
                ? `${name}を足しました。${finalized ? "点検票を書いたら、「結果出力」で増えた分を確定してください" : ""}`
                : `${name}を外しました`)
            return onChanged()
        }
        if (sent.kind === "auth") return setProblem("ログインが切れています。もう一度ログインしてから、押してください。")
        if (sent.kind === "unknown") return setProblem("つながりませんでした。もう一度押してください。")
        // ★開いている間に、同じ会社の人が確定した など。わけを出して、一覧を新しくする
        setProblem(sent.message.replace(/^EQUIPMENT_[A-Z_]+ /, ""))
        setAsking(null)
        onChanged()
    }

    const spin = <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
    const askingStep = asking && selectedSteps([asking.name])[0]?.id
    const askingForm = !!askingStep && writtenForms.has(askingStep)

    return (
        <>
            <button
                type="button"
                onClick={open}
                disabled={refreshing}
                aria-busy={refreshing}
                className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-bold ${primary
                    ? "bg-cta-600 text-white shadow-sm enabled:hover:bg-cta-700"
                    : "border-2 border-slate-300 bg-white text-slate-800 enabled:hover:bg-slate-50"}`}
            >
                {refreshing ? <>{spin}一覧を新しくしています…</> : <><Plus className="h-5 w-5" aria-hidden="true" />設備を足す・外す</>}
            </button>
            <dialog
                ref={sheet}
                aria-label="設備を足す・外す"
                // ★暗い所（窓の外）を押しても閉じる
                onClick={(e) => { if (e.target === e.currentTarget && busy === null) e.currentTarget.close() }}
                className="fixed inset-x-0 bottom-0 top-14 m-0 h-auto max-h-none w-full max-w-none flex-col overflow-hidden rounded-t-2xl bg-white p-0 text-slate-900 backdrop:bg-slate-900/50 open:flex sm:mx-auto sm:max-w-2xl"
            >
                <h2 className="shrink-0 border-b border-slate-200 px-4 py-3 text-xl font-bold">設備を足す・外す</h2>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
                    {!online && <p role="status" className={`mt-4 ${NOTE}`}>いまは圏外です。<span className="inline-block">電波の届く所で押してください。</span></p>}
                    {problem && <p role="alert" className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-base leading-relaxed text-red-800">{problem}</p>}
                    {asking ? (
                        <div className="space-y-3 pt-5">
                            <h3 className="text-xl font-bold leading-snug">{asking.name}を<span className="inline-block">外しますか？</span></h3>
                            {(askingForm || asking.written) && (
                                <p className={NOTE}>
                                    {askingForm && <>書いた点検票は、報告書に入らなくなります。消えません（足し直すと戻ります）。</>}
                                    {asking.written && <span className="block">総括表に書いた不良内容などは、<strong>消えます</strong>。</span>}
                                </p>
                            )}
                            {inProperty.has(equipmentCode(asking.name)) ? (
                                <>
                                    <p className="text-base text-slate-700">次の点検には、どうしますか？</p>
                                    <button type="button" disabled={stopped} onClick={() => void change(asking.name, false, true)} className={`${WIDE} border-2 border-brand-600 bg-white text-brand-800`}>
                                        次の点検からも外す<span className="text-[15px] font-medium">この建物に無かったとき</span>
                                    </button>
                                    <button type="button" disabled={stopped} onClick={() => void change(asking.name, false, false)} className={`${WIDE} border-2 border-brand-600 bg-white text-brand-800`}>
                                        今回だけ外す<span className="text-[15px] font-medium">次の点検には、また出ます</span>
                                    </button>
                                </>
                            ) : (
                                <button type="button" disabled={stopped} onClick={() => void change(asking.name, false, false)} className={`${WIDE} bg-brand-600 text-white`}>この点検から外す</button>
                            )}
                            <button type="button" disabled={busy !== null} aria-busy={busy !== null} onClick={() => setAsking(null)} className={`${WIDE} border-2 border-slate-300 bg-white text-slate-800`}>
                                {busy !== null ? <span className="inline-flex items-center gap-2">{spin}外しています…</span> : "外さない"}
                            </button>
                        </div>
                    ) : (
                        <>
                            {rows.length > 0 && <h3 className={HEADING}>この点検に入っている設備</h3>}
                            <ul className="divide-y divide-slate-200">
                                {rows.map((row) => (
                                    <li key={row.name} className="flex min-h-18 items-center justify-between gap-3 py-2">
                                        <span className="min-w-0 text-[17px] font-bold leading-snug">{row.name}</span>
                                        {row.settled ? (
                                            <span className="inline-flex shrink-0 items-center gap-1 text-[15px] font-medium text-slate-700"><Lock className="h-4 w-4" aria-hidden="true" />確定済み</span>
                                        ) : (
                                            <button type="button" disabled={stopped} onClick={() => { setProblem(null); setAsking(row) }} aria-label={`${row.name}を外す`} className={`${BUTTON} border-2 border-slate-300 bg-white text-slate-800`}>外す</button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                            {!addable ? (
                                <p className={`mt-5 ${NOTE}`}>いまは新しく確定できないため、確定した報告書に設備を足せません。</p>
                            ) : toAdd.length > 0 && (
                                <>
                                    <h3 className={HEADING}>足す設備</h3>
                                    {finalized && (
                                        <p className={`mb-2 ${NOTE}`}>
                                            足した分の利用料がかかります。「結果出力」で確定するまで、PDF と納品はできません。
                                            {delivered && <span className="block">納品した報告書は、変わりません。足したあとに、納品し直してください。</span>}
                                        </p>
                                    )}
                                    <ul className="divide-y divide-slate-200">
                                        {toAdd.map((code) => (
                                            <li key={code} className="flex min-h-18 items-center justify-between gap-3 py-2">
                                                <span className="min-w-0 text-[17px] font-bold leading-snug">
                                                    {code}
                                                    {inProperty.has(code) && <span className="block text-[15px] font-semibold text-brand-700">物件に登録あり</span>}
                                                </span>
                                                <button type="button" disabled={stopped} aria-busy={busy === code} onClick={() => void change(code, true, true)} aria-label={`${code}を足す`} className={`${BUTTON} bg-brand-600 text-white`}>
                                                    {busy === code ? spin : "足す"}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            )}
                        </>
                    )}
                </div>
                {/* ★「閉じる」は下に（片手の親指が届く・行をさがす窓と同じ） */}
                <div className="shrink-0 border-t border-slate-200 bg-white px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
                    <button type="button" disabled={busy !== null} onClick={() => sheet.current?.close()} className="inline-flex min-h-14 w-full items-center justify-center gap-1 rounded-md border border-slate-500 bg-white text-base font-semibold text-slate-900 disabled:opacity-50">
                        <X className="h-5 w-5" aria-hidden="true" />
                        閉じる
                    </button>
                </div>
            </dialog>
        </>
    )
}
