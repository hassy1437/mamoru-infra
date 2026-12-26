"use client"

import BekkiResultFormBase, { type BekkiBasePayload } from "@/components/bekki-result-form-base"

type FireWaterBekki17Payload = BekkiBasePayload

interface Props {
    initial: {
        building_name?: string | null
        building_address?: string | null
        notifier_name?: string | null
        fire_manager_name?: string | null
        inspector_name?: string | null
        inspector_company?: string | null
        inspector_address?: string | null
        inspector_tel?: string | null
        inspection_date?: string | null
        /** 総括表の点検期間。別記の期間の初期値にする（src/lib/bekki-period.ts） */
        inspection_period_start?: string | null
        inspection_period_end?: string | null
        /** 総括表の設備の行から引き継いだ立会者（点検票に保存が無いときの初期値・src/lib/bekki-witness.ts） */
        witness?: string | null
        inspection_type?: string | null
    }
    soukatsuId: string
    itiranId: string
    propertyId?: string | null
    savedPayload?: Partial<FireWaterBekki17Payload> | null
    savedUpdatedAt?: string | null
    /** 次の点検票（無ければ結果出力） */
    next: { href: string; label: string }
}

const PAGE1_ITEMS = [
    // ★0 行目は紙では全幅の見出し「機器点検」（ルートは blankPrintedRows で描かない）。
    //   「水源」は貯水槽〜給水装置をまとめる左のくくりで、行ではない（#20・入れても載らない欄だった）
    "機器点検（見出し行・通常入力不要）",
    "貯水槽",
    "水量",
    "水状",
    "給水装置",
    "周囲の状況",
    "吸管投入口",
    "本体",
    "開閉弁",
    "標識",
] as const

export default function FireWaterBekki17Form(props: Props) {
    return (
        <BekkiResultFormBase
            {...props}
            iframeTitle="消防用水点検票（別記様式17）PDFプレビュー"
            apiPath="/api/generate-fire-water-bekki17-pdf"
            kikiOnly
            dbTable="inspection_fire_water_bekki17"
            downloadFilenamePrefix="消防用水点検票"
            sections={[
                { key: "page1_rows", title: "点検項目", labels: PAGE1_ITEMS },
            ]}
            notesCardTitle="備考"
            notesRows={8}
        />
    )
}