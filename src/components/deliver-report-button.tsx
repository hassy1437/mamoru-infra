"use client"

import { Button } from "@/components/ui/button"
import { ACTION_BUTTON } from "@/lib/action-button"
import { MATCHING_VENDOR_HOME_URL } from "@/lib/matching-site"
import { CheckCircle2, HelpCircle, Loader2, MinusCircle, RotateCw, Send } from "lucide-react"
import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { findBlankJudgmentSections } from "@/lib/blank-judgment-sections"
import { formatJstYmd } from "@/lib/date-utils"
import { findInspectionTypeMismatches } from "@/lib/inspection-type-consistency"
import {
    AllPdfFailed,
    buildMergedReport,
    triggerDownload,
    type FitFailureDetail,
    type ReportInputs,
} from "@/lib/build-merged-report"
import { ReportChanged, ReportProblem } from "@/components/report-notice"
import { cutOff } from "@/lib/cut-off"
import { recordDelivery, type Attempt } from "@/lib/record-delivery"
import { alreadyUploaded, CHECK_MS, fetchReportVersion, record, type Why } from "@/lib/report-check"
import { changedNames, deliveredSince, type ReportVersion } from "@/lib/report-version"
import { AGAIN, CHECK_AGAIN, pdfFailedWords } from "@/lib/report-words"

const BUCKET = "report-deliveries"

/** どの PDF からも、これだけの間なにも届かなければ切り上げる */
const PDF_SILENCE_MS = 60_000
/** アップロードを待つ長さ。★通信制限中（128kbps ほど）でも、送り終えるまで待つ（1 秒に 12KB で数える。点検票 23 枚で 8.4MB あった） */
const uploadLimitMs = (bytes: number) => Math.max(120_000, bytes / 12)

export type Delivery = {
    id: string
    inspection_type: string
    version: number
    delivered_at: string
    superseded_at: string | null
    file_name: string | null
}

export type DeliveryStatus = {
    expected_types: string[]
    deliveries: Delivery[]
}

/** 複製由来の報告書の納品ゲート情報。null = 通常作成（ゲートなし）。 */
export type CloneMeta = {
    soukatsuId: string
    clonedAt: string // これが存在する = 複製由来。最終確認チェックは「常に」描画する。
    cloneConfirmedAt: string | null
    unconfirmedCount: number
}

interface DeliverReportButtonProps {
    // マージ入力（CombinedPdfButton と同じ）
    soukatsuData: Record<string, unknown>
    itiranData: Record<string, unknown>
    bekkiPayloads: Record<string, Record<string, unknown>>
    applicableStepIds: string[]
    buildingName?: string
    equipmentTypes?: string[]
    // 納品コンテキスト
    matchId: string
    /**
     * ★確定済みか。既定は true（通す）＝呼び出し側を触り忘れても本番は止まらない。
     * 納品も確定後のみにする理由: 納品は「利用者へ報告書が渡る」操作で、
     * 確定を挟まずに納品できると★課金されずに報告書が渡り、ゲートの意味が消える。
     * しかも納品は記録が残る唯一の操作なので、その事実が証跡として残ってしまう。
     */
    canDeliver?: boolean
    /** 確定前の案内を差し替える（解約日を迎えて確定できないとき・finalizeBlockedGateMessage）。null なら既定の文 */
    gateMessage?: string | null
    soukatsuId: string
    itiranId: string // p_source_itiran_id（複製ゲート用・常に渡す＝迂回しない）
    /** この画面の中身の版。★納品の前に、いまの版と比べる（src/lib/report-version.ts） */
    version: ReportVersion
    inspectionType: string // この soukatsu の種別（機器点検 / 総合点検）
    inspectionDate: string // p_inspection_date（YYYY-MM-DD）
    status: DeliveryStatus | null // get_match_deliveries の結果
    cloneMeta?: CloneMeta | null // 複製由来なら最終確認ゲートを描画
}

/**
 * confirming … 記録の返事が切れたので、納品できたかを確かめている
 * unknown … 納品できたか分からない（★納品のボタンは出さない。押すと 2 回目の納品になりうる）
 */
type Phase = "idle" | "checking" | "building" | "uploading" | "recording" | "confirming" | "unknown" | "done" | "error"

const BUSY_LABEL: Partial<Record<Phase, string>> = {
    checking: "確かめています…",
    uploading: "アップロード中...",
    recording: "納品を記録中...",
    confirming: "少しお待ちください",
}

type Problem = { title: string; why: Why | "fit"; text: string }
type Changed = { names: string[]; taken: boolean; unsure: boolean }

/** 枠に収まらない項目は業者が直せるので、どの様式のどの項目が何字超過かまで出す */
const fitText = (fitFailures: FitFailureDetail[]) => [
    "枠に収まらない項目があるため、納品できません。",
    "次の項目を短くしてから、もう一度納品してください:",
    ...fitFailures.flatMap((f) => [
        `【${f.label}】`,
        ...f.items.map((it) => `  ${it.label}: ${it.input}文字（${it.over}文字超過）`),
    ]),
].join("\n")

function formatDate(iso: string): string {
    // ★日本時間の日付（src/lib/date-utils.ts）。以前は iso.slice(0, 10) で、朝 9 時より前の納品が前日の日付になっていた
    return formatJstYmd(iso)
}

/** 種別ごとの「最新（superseded_at is null）」納品を引く。 */
function latestFor(deliveries: Delivery[], type: string): Delivery | undefined {
    return deliveries.find((d) => d.inspection_type === type && d.superseded_at === null)
}

export default function DeliverReportButton({
    soukatsuData,
    itiranData,
    bekkiPayloads,
    applicableStepIds,
    buildingName,
    equipmentTypes,
    matchId,
    canDeliver = true,
    gateMessage = null,
    soukatsuId,
    itiranId,
    version,
    inspectionType,
    inspectionDate,
    status,
    cloneMeta,
}: DeliverReportButtonProps) {
    const router = useRouter()
    const supabase = createClient()

    const [phase, setPhase] = useState<Phase>("idle")
    const [progress, setProgress] = useState({ done: 0, total: 0 })
    const [message, setMessage] = useState<string | null>(null)
    const [problem, setProblem] = useState<Problem | null>(null)
    const [changed, setChanged] = useState<Changed | null>(null)
    /** 記録の途中の納品（「もう一度確かめる」で続ける） */
    const attempt = useRef<(Attempt & { blob: Blob; path: string }) | null>(null)

    // ★画面が新しくなったら、前の中身についての知らせをやめる（納品できたかも、サーバーの記録で分かる）
    const forget = () => {
        setChanged(null)
        if (phase === "unknown" || phase === "idle") {
            setPhase("idle")
            setProblem(null)
        }
    }
    const versionKey = JSON.stringify(version)
    const [seenKey, setSeenKey] = useState(versionKey)
    if (seenKey !== versionKey) {
        setSeenKey(versionKey)
        forget()
    }

    // 複製ゲート: cloneMeta があれば最終確認チェックを「常に」描画（複製元0本itiran＝未確認0でも
    // 描画しないと clone_confirmed_at を立てられず永久に納品不能になる）。無効化は未確認が残る間だけ。
    const [confirmed, setConfirmed] = useState(!!cloneMeta?.cloneConfirmedAt)
    const [confirmSaving, setConfirmSaving] = useState(false)
    // ★描画条件は「複製由来 = cloned_at がある」こと。unconfirmedCount には一切依存させない
    //   （未確認0でもチェックを出さないと clone_confirmed_at を立てられず永久に納品不能になるため）。
    const isClone = !!cloneMeta?.clonedAt
    const hasUnconfirmed = (cloneMeta?.unconfirmedCount ?? 0) > 0
    // 複製由来は「未確認ゼロ」かつ「最終確認済み」でなければ納品不可（deliver_report ゲートの先回り）。
    const cloneBlocked = isClone && (hasUnconfirmed || !confirmed)

    /** 「最終確認」で自分が進めた総括表の時刻（画面が新しくなるまで） */
    const [ownSave, setOwnSave] = useState<{ page: string | null; to: string } | null>(null)
    const shown: ReportVersion = ownSave && ownSave.page === version.soukatsu ? { ...version, soukatsu: ownSave.to } : version

    const toggleConfirm = async (checked: boolean) => {
        if (!cloneMeta) return
        setConfirmSaving(true)
        // clone_confirmed_at を直接 update（RLS: soukatsu は owner の ALL。専用RPC不要＝deliver_report が本体ゲート）。
        // ★この保存で総括表の時刻が進む。自分の保存で納品が止まらないように、進んだ時刻を覚える。
        //   画面を開いたときの時刻のままのときだけ保存する（ほかの人の直しが、自分の保存に隠れてしまう）
        const update = supabase
            .from("inspection_soukatsu")
            .update({ clone_confirmed_at: checked ? new Date().toISOString() : null })
            .eq("id", cloneMeta.soukatsuId)
        const asked = (shown.soukatsu ? update.eq("updated_at", shown.soukatsu) : update).select("updated_at")
        // ★返事が来ないままだと、チェックも納品のボタンも押せないままになる
        const answer = await cutOff(CHECK_MS, async (signal) => await asked.abortSignal(signal)).catch(() => null)
        setConfirmSaving(false)
        if (!answer || answer.error) {
            console.error("[deliver] confirm failed:", answer?.error)
            const why = !answer?.status ? "network" : answer.status === 401 ? "auth" : "server"
            setProblem({ title: "最終確認を保存できませんでした。", why, text: AGAIN[why] })
            return
        }
        setProblem(null)
        const saved = (answer.data as { updated_at: string }[] | null)?.[0]
        if (!saved) {
            setChanged({ names: ["総括表"], taken: false, unsure: phase === "done" })
            return
        }
        setOwnSave({ page: version.soukatsu, to: saved.updated_at })
        setConfirmed(checked)
        router.refresh()
    }

    const input: ReportInputs = {
        soukatsuData,
        itiranData,
        bekkiPayloads,
        applicableStepIds,
        equipmentTypes,
    }

    const deliveries = status?.deliveries ?? []
    const expected = status?.expected_types ?? []
    const currentLatest = latestFor(deliveries, inspectionType)

    // 状態表示に並べる種別 = 依頼が要求する種別 ∪ すでに納品された種別 ∪ この soukatsu の種別
    const allTypes = Array.from(
        new Set<string>([...expected, ...deliveries.map((d) => d.inspection_type), inspectionType]),
    )

    const fileNameJa = `点検報告書_${inspectionType}_${buildingName || "報告書"}.pdf`
    const busy = phase === "building" || phase in BUSY_LABEL
    // ★再納品で「まだ納品していません」と言うと、上の「納品済み」と食い違う
    const notYet = currentLatest ? "まだ再納品していません。" : "まだ納品していません。"

    const stop = (why: Why | "fit", text: string) => {
        setPhase("idle")
        setProblem({ title: notYet, why, text })
    }
    const check = () => fetchReportVersion(soukatsuId, itiranId)

    /** 記録する（「もう一度確かめる」もここから） */
    const recordAttempt = async () => {
        const current = attempt.current
        if (!current) return
        setProblem(null)
        setPhase(current.unsure ? "confirming" : "recording")
        const outcome = await recordDelivery(current, inspectionType, {
            check,
            // upload 成功後に呼ぶ＝失敗の非対称性で安全側（記録が無ければ、残ったファイルはオーナーに見えない）
            send: () => record((signal) => supabase.rpc("deliver_report", {
                p_match_id: matchId,
                p_delivery_id: current.id,
                p_inspection_type: inspectionType,
                p_storage_path: current.path,
                p_file_name: fileNameJa,
                p_inspection_date: inspectionDate,
                p_note: null,
                // 複製ゲート用に常に itiran を渡す（複製由来でなければサーバ側で素通り）。迂回しない。
                p_source_itiran_id: itiranId,
            }).abortSignal(signal)),
            onUnsure: () => setPhase("confirming"),
        })
        if (outcome.kind === "delivered") {
            // 納品したものと同一の blob を控えとしてダウンロード（物理的に同一）
            triggerDownload(current.blob, fileNameJa)
            attempt.current = null
            setPhase("done")
            setMessage("オーナーへ納品しました（同じPDFを控えとしてダウンロードしました）")
            router.refresh()
        } else if (outcome.kind === "changed") {
            setPhase(current.unsure ? "unknown" : "idle")
            setChanged({ ...outcome, unsure: current.unsure })
        } else if (outcome.kind === "refused") {
            setPhase("error")
            setMessage(`納品の記録に失敗しました: ${outcome.message}`)
        } else if (outcome.kind === "stopped") {
            stop(outcome.why, AGAIN[outcome.why])
        } else {
            setPhase("unknown")
            setProblem({ title: "納品できたか、まだ分かりません。", why: outcome.why, text: CHECK_AGAIN[outcome.why] })
        }
    }

    const handleDeliver = async () => {
        // 再納品は確認
        if (currentLatest) {
            const ok = window.confirm(
                `${inspectionType}はすでに納品済みです（v${currentLatest.version}）。\n再納品するとオーナーの表示が新しい版(v${currentLatest.version + 1})に差し替わります。続けますか？`,
            )
            if (!ok) return
        }

        attempt.current = null
        setPhase("checking")
        setMessage(null)
        setProblem(null)
        setChanged(null)
        setProgress({ done: 0, total: 0 })

        // ★この画面の中身で PDF を作るので、先に、いちばん新しいかを確かめる（2026-12-29）。以前は、開いたあとに
        //   ほかの人が直していても、気づかずに直す前の中身で納品していた。記録の直前にも、もう一度確かめる（recordDelivery）
        const now = await check()
        if (typeof now === "string") return stop(now, AGAIN[now])
        const names = changedNames(shown, now)
        const taken = deliveredSince(shown, now, inspectionType)
        if (names.length > 0 || taken) {
            setPhase("idle")
            setChanged({ names, taken, unsure: false })
            return
        }

        setPhase("building")
        try {
            // 1) Blob を1回だけ生成（この blob を upload と download の両方に使う）
            const { blob, failures, fitFailures, shrinkWarnings, choiceWarnings, belowMinWarnings } = await buildMergedReport(input, (done, total) =>
                setProgress({ done, total }), PDF_SILENCE_MS,
            )

            // ★原因で分ける。枠に収まらない項目は業者が直せるので、直してから納品させる。
            //   ここで「それ以外を結合して納品」を選ばせると、様式が欠けた法定書類が
            //   オーナーに届き、しかも report_deliveries に版として記録されてしまう。
            if (fitFailures.length > 0) {
                setPhase("error")
                setMessage(fitText(fitFailures))
                return
            }

            // ★1 枚でも作れなければ、納品しない（2026-12-29・橋本さんが決めた）。2026-07-25 からは、サーバの不具合・通信断は
            //   業者に直せないので「それ以外を結合して納品しますか？」と選ばせていたが、抜けた報告書がオーナーに届く
            if (failures.length > 0) {
                const words = pdfFailedWords(failures)
                return stop(words.why, words.text)
            }

            // ★納品前の警告。PDFは有効なので**止めない**が、納品は
            //   「オーナーに届き、版として report_deliveries に記録される」不可逆な操作なので
            //   その瞬間に見せる。一括出力の側で見たかどうかに依存させない。
            //   （サーバが返した警告を UI が捨てる、はこれで3例目。マージ側の422／
            //     個別フォーム／今回。納品はオーナーに届く経路なので取りこぼしの影響が最大）
            //
            // ★不一致と縮小は視覚的に分ける。意味が違う:
            //     不一致 … ○が1つも描かれず、その項目は**消えている**
            //     縮小   … 小さく描かれているが**情報は残っている**
            //   同じ一覧に混ぜると、消えている方が埋もれる。
            // ★判定が 1 つも無い表（その1 だけ入れて続きが空など）。2026-10-06 の納品物は その2 以降の判定が
            //   空のまま届いた。止めずに、納品の瞬間に見せる（src/lib/blank-judgment-sections.ts）。
            const blankSections = findBlankJudgmentSections(bekkiPayloads, applicableStepIds)
            // ★総括表と点検種別の○が違う別記（src/lib/inspection-type-consistency.ts・総点検 A2 の残り）
            const typeMismatches = findInspectionTypeMismatches(inspectionType, bekkiPayloads, applicableStepIds)
            if (choiceWarnings.length > 0 || shrinkWarnings.length > 0 || belowMinWarnings.length > 0 || blankSections.length > 0 || typeMismatches.length > 0) {
                const lines: string[] = []
                if (typeMismatches.length > 0) {
                    lines.push("■ 点検種別が総括表と違う別記があります（同じ提出物の中で食い違います）")
                    for (const m of typeMismatches) lines.push(`【${m.form}】別記は「${m.bekki}」、総括表は「${m.soukatsu}」に○`)
                    lines.push("   ※別記の入力画面の「点検種別」を直して保存してください")
                }
                if (blankSections.length > 0) {
                    if (lines.length) lines.push("")
                    lines.push("■ 判定が 1 つも入っていない表があります（入れ忘れではありませんか）")
                    for (const b of blankSections) lines.push(`【${b.form}】${b.sections.join("・")}`)
                    lines.push("   ※設備が無いなどで空欄が正しい場合は、このままで構いません")
                }
                if (choiceWarnings.length > 0) {
                    if (lines.length) lines.push("")
                    lines.push("■ 選択肢と一致せず、様式に○が付いていません（この項目は出力されません）")
                    for (const w of choiceWarnings) {
                        lines.push(`【${w.label}】`)
                        for (const it of w.items) lines.push(`  ${it.hint}`)
                    }
                }
                // ★下限割れは縮小より深刻（判読できない＝実質欠落に近い）ので、縮小の前に出す。
                if (belowMinWarnings.length > 0) {
                    if (lines.length) lines.push("")
                    lines.push("■ 判読が難しい大きさ（5pt未満）で印字されている項目があります")
                    for (const w of belowMinWarnings) {
                        lines.push(`【${w.label}】`)
                        for (const it of w.items) lines.push(`  ${it.label}: ${it.size}pt「${it.text.slice(0, 24)}」`)
                    }
                }
                if (shrinkWarnings.length > 0) {
                    if (lines.length) lines.push("")
                    lines.push("― 次の項目は枠に収めるため小さく表示されています（内容は残っています）")
                    for (const w of shrinkWarnings) {
                        lines.push(`【${w.label}】`)
                        for (const it of w.items) {
                            lines.push(`  ${it.label}: ${it.design}pt → ${it.actual}pt（${Math.round(it.deviation)}%縮小）`)
                        }
                        if (w.omitted > 0) lines.push(`   …他 ${w.omitted} 件`)
                    }
                }
                lines.push("")
                lines.push("このまま納品しますか？（納品するとオーナーに届き、版として記録されます）")
                if (!window.confirm(lines.join("\n"))) {
                    setPhase("idle")
                    return
                }
            }

            // 2) upload（upsert:false）。★同じ番号のファイルがもうあれば、この端末が送り終えている（返事だけが切れて、送り直した）
            setPhase("uploading")
            const id = crypto.randomUUID()
            const path = `${matchId}/${id}/report.pdf`
            const up = await cutOff(uploadLimitMs(blob.size), () =>
                supabase.storage.from(BUCKET).upload(path, blob, { upsert: false, contentType: "application/pdf" }),
            ).catch(() => null)
            if (!up) return stop("network", AGAIN.network)
            if (up.error && !alreadyUploaded(up.error)) {
                console.error("[deliver] upload failed:", up.error)
                // ★番号が無ければ、届いていない。ログイン切れは返り方がまちまちなので、聞く口に確かめる
                const reached = "status" in up.error && !!up.error.status
                const why = !reached ? "network" : (await check()) === "auth" ? "auth" : "server"
                return stop(why, AGAIN[why])
            }

            // 3) 納品を記録
            attempt.current = { id, path, blob, shown, unsure: false }
            await recordAttempt()
        } catch (e) {
            if (e instanceof AllPdfFailed) {
                if (e.fitFailures.length > 0) {
                    setPhase("error")
                    setMessage(fitText(e.fitFailures))
                    return
                }
                const words = pdfFailedWords(e.failures, true)
                return stop(words.why, words.text)
            }
            console.error("[deliver] failed:", e)
            stop("server", AGAIN.server)
        }
    }

    return (
        <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 space-y-3">
            <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-teal-900">オーナーへ納品</h2>
            </div>

            {/* 種別ごとの納品状態 */}
            <div className="space-y-1">
                {allTypes.map((type) => {
                    const latest = latestFor(deliveries, type)
                    // ★できたか分からない間は「未納品」と言わない（信じて、もう一度納品してしまう）
                    const unsure = type === inspectionType && (phase === "confirming" || phase === "unknown")
                    if (unsure) return (
                        <div key={type} className="flex items-center gap-2 text-sm">
                            <HelpCircle className="h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
                            <span className="font-medium">{type}</span>
                            <span className="font-bold text-slate-700">{phase === "confirming" ? "納品できたか確かめています" : "まだ分かりません"}</span>
                        </div>
                    )
                    return (
                        <div key={type} className="flex items-center gap-2 text-sm">
                            {latest ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                            ) : (
                                <MinusCircle className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            <span className="font-medium">{type}</span>
                            {latest ? (
                                <span className="text-slate-600">
                                    納品済み（v{latest.version}・{formatDate(latest.delivered_at)}）
                                </span>
                            ) : (
                                <span className="text-slate-400">未納品</span>
                            )}
                            {type !== inspectionType && !latest && (
                                <span className="text-amber-600 text-xs">
                                    ← この報告書とは別に作成が必要
                                </span>
                            )}
                        </div>
                    )
                })}
            </div>

            {/* 複製由来の最終確認（★clonedAt があれば未確認0でも常に描画・無効化は未確認が残る間だけ） */}
            {isClone && (
                <label
                    className={`flex items-start gap-2 rounded-md border p-3 text-sm ${
                        hasUnconfirmed ? "border-slate-200 bg-slate-50 opacity-70" : "border-amber-300 bg-amber-50"
                    }`}
                >
                    <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4"
                        checked={confirmed}
                        // ★納品の途中と、できたか分からない間は触らせない（保存のし直しで「もう一度確かめる」が消えて、2 回目の納品ができてしまう）
                        disabled={confirmSaving || hasUnconfirmed || busy || phase === "unknown"}
                        onChange={(e) => toggleConfirm(e.target.checked)}
                    />
                    <span>
                        各様式の内容が、今回実施した点検の結果であることを確認しました。
                        <span className="block text-xs text-slate-500">
                            （この報告書は前回から複製されています。前回の内容のまま提出していないことをご確認ください）
                        </span>
                    </span>
                </label>
            )}

            {/* ★確定前は納品できない。ボタンは残し、何をすればいいかを添える。 */}
            {!canDeliver && (
                <p className="mb-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                    {gateMessage ?? "納品は、点検を確定してからになります。確定する前でも、内容はプレビューでご確認いただけます。"}
                </p>
            )}

            {problem && <ReportProblem title={problem.title} why={problem.why} calm={phase === "unknown"}>{problem.text}</ReportProblem>}

            {phase === "unknown" ? (
                // ★直されたあとは、確かめ直しても納品へ進めない。画面を新しくしてもらう（下の知らせのボタン）
                !changed && (
                    <Button onClick={recordAttempt} className={`${ACTION_BUTTON} bg-teal-700 hover:bg-teal-800 text-white`}>
                        <RotateCw className="h-5 w-5" aria-hidden="true" />
                        もう一度確かめる
                    </Button>
                )
            ) : (
                <Button
                    onClick={handleDeliver}
                    disabled={busy || confirmSaving || cloneBlocked || !canDeliver}
                    aria-busy={busy}
                    // ★幅の狭いスマホでは、文字に押されてアイコンが消えていた
                    className={`${ACTION_BUTTON} bg-teal-700 px-3 hover:bg-teal-800 text-white`}
                >
                    {busy ? (
                        <>
                            <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                            {BUSY_LABEL[phase] ?? `PDF生成中... (${progress.done}/${progress.total})`}
                        </>
                    ) : (
                        <>
                            <Send className="h-5 w-5 shrink-0" aria-hidden="true" />
                            {currentLatest
                                ? `${inspectionType}を再納品（v${currentLatest.version + 1}）`
                                : `${inspectionType}をオーナーへ納品`}
                        </>
                    )}
                </Button>
            )}

            {changed && (
                <ReportChanged taken={changed.taken ? "すでに納品されています。" : null} names={changed.names} onRefreshed={forget}>
                    {/* ★1 回でも記録を送ったあとは、前の分があとから届くことがあるので言わない */}
                    {!changed.unsure && !changed.taken && notYet}
                </ReportChanged>
            )}

            {cloneBlocked && (
                <p className="text-xs text-amber-600">
                    {hasUnconfirmed
                        ? "未確認の様式があります。各様式を開いて保存してから納品してください。"
                        : "「今回実施した点検の結果である」に最終確認のチェックを入れると納品できます。"}
                </p>
            )}

            {message && (
                <p
                    className={`text-sm ${phase === "error" ? "text-red-600" : "text-emerald-700"}`}
                >
                    {message}
                </p>
            )}
            {/* ★納品のあとの次の一歩（2026-10-21）。完了の報告はマッチングサイトの業者ホームで行う */}
            {phase === "done" && (
                <a
                    href={MATCHING_VENDOR_HOME_URL}
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-600 underline"
                >
                    次は、マモルマッチの業者ホームで「結果を報告する」→
                </a>
            )}
        </div>
    )
}
