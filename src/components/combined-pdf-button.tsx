"use client"

import { Button } from "@/components/ui/button"
import { ACTION_BUTTON } from "@/lib/action-button"
import { FileDown, Loader2 } from "lucide-react"
import { useState } from "react"
import {
    ALL_PDF_FAILED,
    buildMergedReport,
    reportTaskCount,
    triggerDownload,
    type ReportInputs,
} from "@/lib/build-merged-report"
import { ReportChanged, ReportProblem } from "@/components/report-notice"
import { PDF_GATE_MESSAGE } from "@/lib/finalization"
import { fetchReportVersion, type Why } from "@/lib/report-check"
import { changedNames, type ReportVersion } from "@/lib/report-version"
import { AGAIN } from "@/lib/report-words"

interface CombinedPdfButtonProps {
    soukatsuData: Record<string, unknown>
    itiranData: Record<string, unknown>
    bekkiPayloads: Record<string, Record<string, unknown>>
    applicableStepIds: string[]
    buildingName?: string
    equipmentTypes?: string[]
    soukatsuId: string
    itiranId: string
    /** この画面の中身の版。★出力の前に、いまの版と比べる（src/lib/report-version.ts） */
    version: ReportVersion
    /** ★既定 true（通す）。呼び出し側を触り忘れても本番は止まらない＝fail-open。 */
    canDownload?: boolean
    /** 確定前に押したときの案内（解約日を迎えた業者には「確定してから」と言わない・pdfGateMessage） */
    gateMessage?: string
    /**
     * ★確定できない理由を、呼び出し側がボタンの上に先に出しているときの、その要素の id（2026-10-20）。
     *   渡されたらボタンは押せなくし（押しても同じ文が下にもう一度出るだけ）、理由の文とつなぐ（aria-describedby）
     */
    gateNoteId?: string
}

export default function CombinedPdfButton({
    soukatsuData,
    itiranData,
    bekkiPayloads,
    applicableStepIds,
    buildingName,
    equipmentTypes,
    soukatsuId,
    itiranId,
    version,
    canDownload = true,
    gateMessage = PDF_GATE_MESSAGE,
    gateNoteId,
}: CombinedPdfButtonProps) {
    const [loading, setLoading] = useState(false)
    const [progress, setProgress] = useState({ done: 0, total: 0 })
    const [gateMsg, setGateMsg] = useState<string | null>(null)
    const [why, setWhy] = useState<Why | null>(null)
    const [changed, setChanged] = useState<string[]>([])
    // ★画面が新しくなったら、前の中身についての知らせをやめる
    const versionKey = JSON.stringify(version)
    const [seenKey, setSeenKey] = useState(versionKey)
    if (seenKey !== versionKey) {
        setSeenKey(versionKey)
        setChanged([])
    }

    const input: ReportInputs = {
        soukatsuData,
        itiranData,
        bekkiPayloads,
        applicableStepIds,
        equipmentTypes,
    }
    const taskCount = reportTaskCount(input)

    const handleDownload = async () => {
        // ★確定前は出力しない（規約 第12条3項）。ボタンは消さずに案内を出す。
        if (!canDownload) {
            setGateMsg(gateMessage)
            return
        }
        setLoading(true)
        setProgress({ done: 0, total: 0 })
        setWhy(null)
        setChanged([])

        try {
            // ★画面を開いたあとに直されていたら、直す前の中身で出してしまう（2026-12-29）
            const now = await fetchReportVersion(soukatsuId, itiranId)
            if (typeof now === "string") return setWhy(now)
            const names = changedNames(version, now)
            if (names.length > 0) return setChanged(names)

            const { blob, failures, fitFailures, shrinkWarnings, choiceWarnings, belowMinWarnings } = await buildMergedReport(
                input,
                (done, total) => setProgress({ done, total }),
            )
            triggerDownload(blob, `点検報告書_一括_${buildingName || "報告書"}.pdf`)
            // ★選択肢欄の値がどの選択肢とも一致せず、○が1つも描かれていない。
            //   PDFは正常に出ているので止めないが、**黙って情報が落ちている**ので最初に知らせる。
            //   縮小警告とは意味が違う（縮小は情報が残っている／これは消えている）ので、
            //   同じ一覧に混ぜず別のメッセージにする。
            if (choiceWarnings.length > 0) {
                alert(
                    [
                        "次の項目は選択肢と一致せず、様式に○が付いていません（値は出力されません）:",
                        ...choiceWarnings.flatMap((w) => [
                            `【${w.label}】`,
                            ...w.items.map((it) => `  ${it.hint}`),
                        ]),
                    ].join("\n"),
                )
            }
            // ★絶対下限(5.0pt)を割って描かれた項目。縮小警告より深刻なので先に出す。
            //   縮小警告は「設計より30%以上縮んだ」が条件で純数値を除外するため、
            //   数値欄や元から小さいセルの下限割れはそちらには出ない（別経路が要る理由）。
            if (belowMinWarnings.length > 0) {
                alert(
                    [
                        "次の項目は判読が難しい大きさ（5pt未満）で印字されています。印刷して確認してください:",
                        ...belowMinWarnings.flatMap((w) => [
                            `【${w.label}】`,
                            ...w.items.map((it) => `  ${it.label}: ${it.size}pt「${it.text.slice(0, 24)}」`),
                        ]),
                    ].join("\n"),
                )
            }
            // ⑨ 設計より大きく縮んで描かれた項目。PDFは出ているので止めず、確認を促すだけ。
            //   重複はサーバ側で畳んである（同じ値が何行にも出るため）。
            if (shrinkWarnings.length > 0) {
                alert(
                    [
                        "次の項目は枠に収めるため小さく表示されています。印刷して読めるかご確認ください:",
                        ...shrinkWarnings.flatMap((w) => [
                            `【${w.label}】`,
                            ...w.items.map(
                                (it) =>
                                    `  ${it.label}: ${it.design}pt → ${it.actual}pt（${Math.round(it.deviation)}%縮小）\n${it.text.slice(0, 24)}`,
                            ),
                            ...(w.omitted > 0 ? [`   …他 ${w.omitted} 件`] : []),
                        ]),
                    ].join("\n"),
                )
            }
            if (failures.length > 0) {
                const failedLabels = failures.map((f) => f.label)
                alert(
                    [
                    // ★枠に収まらない項目は「どの様式のどの項目が何字超過か」まで出す。
                    //   ここを「PDF出力に失敗しました」で潰すと業者は直しようがなくなる。
                    ...fitFailures.flatMap((f) => [
                        `【${f.label}】`,
                        ...f.items.map(
                            (it) =>
                                `  ${it.label}: ${it.input}文字（${it.over}文字超過・${it.fits}文字まで）\n→ ${it.hint}`,
                        ),
                    ]),
                    ...(failedLabels.filter((l) => !fitFailures.some((f) => f.label === l)).length
                        ? [`PDF生成に失敗しました: ${failedLabels.filter((l) => !fitFailures.some((f) => f.label === l)).join(", ")}`]
                        : []),
                    "それ以外のPDFは結合されています。",
                    ].filter(Boolean).join("\n"),
                )
            }
        } catch (e) {
            if (e instanceof Error && e.message === ALL_PDF_FAILED) {
                alert("全てのPDF生成に失敗しました")
            } else {
                alert("PDF結合中にエラーが発生しました")
            }
        } finally {
            setLoading(false)
            setProgress({ done: 0, total: 0 })
        }
    }

    // ★確定の前は枠だけのボタン（2026-11-12・定期テスト 第7回 63）。押すと「確定してから」の案内が出るのは今までどおり。
    //   以前は「この点検を確定する」と同じ塗りの大きいボタンが縦に並び、はじめての人はどちらを先に押すか迷った
    const tone = canDownload ? "bg-brand-600 hover:bg-brand-700 text-white" : "border-2 border-brand-600 bg-white text-brand-700 hover:bg-brand-50"

    return (
        <div>
        <Button
            onClick={handleDownload}
            disabled={loading || taskCount === 0 || (!canDownload && !!gateNoteId)}
            aria-busy={loading}
            aria-describedby={!canDownload && gateNoteId ? gateNoteId : undefined}
            className={`${ACTION_BUTTON} ${tone}`}
        >
            {loading ? (
                <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {progress.total > 0 ? `PDF結合中... (${progress.done}/${progress.total})` : "確かめています…"}
                </>
            ) : (
                <>
                    <FileDown className="mr-2 h-4 w-4" />
                    PDF一括出力 ({taskCount}件)
                </>
            )}
        </Button>
        {/* ★ボタンは消さずに案内を出す。消すと「なぜ無いのか」が分からない。 */}
        {!canDownload && gateMsg && (
            <p className="mt-2 max-w-md rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                {gateMsg}
            </p>
        )}
        {why && (
            <div className="mt-3">
                <ReportProblem title="まだ出力していません。" why={why}>{AGAIN[why]}</ReportProblem>
            </div>
        )}
        {changed.length > 0 && <ReportChanged names={changed} onRefreshed={() => setChanged([])}>まだ出力していません。</ReportChanged>}
        </div>
    )
}
