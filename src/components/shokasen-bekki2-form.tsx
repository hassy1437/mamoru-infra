"use client"

import BekkiResultFormBase, { type BekkiFormProps } from "@/components/bekki-result-form-base"

const PAGE1_ITEMS = [
    "貯水槽 種別",
    "貯水槽 水量",
    "貯水槽 水状",
    "水源 給水装置",
    "水源 水位計",
    "水源 圧力計",
    "水源 バルブ類",
    "加圧送水装置 周囲の状況",
    "加圧送水装置 外形",
    "加圧送水装置 表示",
    "加圧送水装置 電圧計・電流計",
    "加圧送水装置 開閉器・スイッチ類",
    "加圧送水装置 ヒューズ類",
    "加圧送水装置 継電器",
    "加圧送水装置 表示灯",
    "加圧送水装置 結線接続",
    "加圧送水装置 接地",
    "加圧送水装置 予備品等",
] as const

const PAGE2_ITEMS = [
    "直接操作部 周囲の状況",
    "直接操作部 外形",
    "直接操作部 表示",
    "直接操作部 機能",
    "遠隔操作部 周囲の状況",
    "遠隔操作部 外形",
    "遠隔操作部 表示",
    "遠隔操作部 機能（専用/兼用）",
    "遠隔起動部 周囲の状況",
    "遠隔起動部 外形",
    "遠隔起動部 機能",
    "起動用水圧 圧力スイッチ設定圧力",
    "起動用水圧 起動用圧力タンク",
    "起動用水圧 機能",
    "電動機 外形",
    "電動機 回転軸",
    "電動機 軸受部",
    "電動機 軸継手",
    "電動機 機能",
    "ポンプ 外形",
    "ポンプ 回転軸",
    "ポンプ 軸受部",
    "ポンプ グランド部",
    "ポンプ 連成計・圧力計",
    "ポンプ 性能",
    "呼水装置 呼水槽",
    "呼水装置 バルブ類",
    "呼水装置 自動給水装置",
    "呼水装置 減水警報装置",
    "呼水装置 フート弁",
    "性能試験装置",
    "高架水槽方式",
    "圧力水槽方式",
    "減圧のための措置",
] as const

const PAGE3_ITEMS = [
    "配管等 管・管継手",
    "配管等 支持金具・つり金具",
    "配管等 バルブ類",
    "配管等 ろ過装置",
    "配管等 逃し配管",
    "消火栓箱 周囲の状況",
    "消火栓箱 外形",
    "消火栓箱 表示",
    "ホース・ノズル 外形（1号）",
    "ホース・ノズル 外形（易操作1/2号）",
    "ホース・ノズル 操作性",
    "ホース・ノズル 耐圧性能",
    "消火栓開閉弁",
    "表示灯（専用/兼用）",
    "始動表示灯",
    "使用方法の表示",
    "降下装置 周囲の状況",
    "降下装置 外形",
    "降下装置 表示灯",
    "降下装置 表示",
    "降下装置 機能",
    "耐震措置",
    "総合点検 加圧送水装置",
    "総合点検 表示・警報等",
    "総合点検 電動機の運転電流",
    "総合点検 運転状況",
    "総合点検 放水圧力",
    "総合点検 放水量",
    "総合点検 減圧のための措置",
    "高架水槽方式 放水圧力",
    "高架水槽方式 放水量",
    "圧力水槽方式 減圧のための措置",
] as const

export default function ShokasenBekki2Form(props: BekkiFormProps) {
    return (
        <BekkiResultFormBase
            {...props}
            iframeTitle="屋内消火栓設備点検票（別記様式2）PDFプレビュー"
            apiPath="/api/generate-shokasen-bekki2-pdf"
            dbTable="inspection_shokasen_bekki2"
            downloadFilenamePrefix="屋内消火栓設備点検票"
            sections={[
                { key: "page1_rows", title: "（その1）機器点検", labels: PAGE1_ITEMS, currentValueRowIndex: 10 },
                { key: "page2_rows", title: "（その2）機器点検", labels: PAGE2_ITEMS, pumpPerfRowIndex: 24 },
                // ★以前の保存は「長さ/本数/口径」（例 20/2/19）が 1 つの欄に入っている（2026-10-20 に 3 つの欄へ分けた）
                { key: "page3_rows", title: "（その3）配管等・総合点検", labels: PAGE3_ITEMS, hoseRowIndexes: [8, 9], legacyHoseText: true },
            ]}
            extraFieldsOnTop
            extraFields={[
                { key: "equipment_name", label: "設備名", type: "carried" },
                { key: "pump_maker", label: "ポンプ 製造者名" },
                { key: "pump_model", label: "ポンプ 型式等" },
                { key: "motor_maker", label: "電動機 製造者名" },
                { key: "motor_model", label: "電動機 型式等" },
            ]}
            notesCardTitle="備考・測定機器"
            notesRows={3}
        />
    )
}
