"use client"

import BekkiResultFormBase, { PRESSURE_SWITCH_FIELDS, type BekkiFormProps } from "@/components/bekki-result-form-base"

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
    "手動式起動 操作部 周囲の状況",
    "手動式起動 操作部 外形",
    "手動式起動 操作部 標識",
    "手動式起動 操作部 機能",
    "起動用水圧 圧力スイッチ設定圧力",
    "起動用水圧 起動用圧力タンク",
    "起動用水圧 機能・作動圧力",
    "火災感知装置 感知器（専用/兼用）",
    "火災感知装置 閉鎖型SPヘッド",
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
    "配管等 管・管継手",
    "配管等 支持金具・つり金具",
    "配管等 バルブ類",
    "配管等 ろ過装置",
    "配管等 逃し配管",
    "配管等 標識",
] as const

const PAGE3_ITEMS = [
    "水噴霧ヘッド 外形",
    "水噴霧ヘッド 散水分布障害",
    "水噴霧ヘッド 未警戒部分",
    "圧力検知装置 バルブ本体等",
    "圧力検知装置 リターディング・チャンバー",
    "圧力検知装置 圧力スイッチ",
    "圧力検知装置 音響警報装置・表示装置",
    "圧力検知装置 一斉開放弁（電磁弁を含む）",
    "排水設備 排水溝・集水管",
    "排水設備 区画境界堤",
    "排水設備 消火ピット",
    "耐震措置",
    // ★12 行目は紙では全幅の見出し「総合点検」（ルートは blankPrintedRows で描かない）。
    //   「起動性能等」は加圧送水装置〜運転状況をまとめる左のくくりで、行ではない（#20・入れても載らない欄だった）
    "総合点検（見出し行・通常入力不要）",
    "総合点検 ポンプ方式 加圧送水装置",
    "総合点検 ポンプ方式 表示・警報等",
    "総合点検 ポンプ方式 電動機の運転電流",
    "総合点検 ポンプ方式 運転状況",
    "総合点検 ポンプ方式 一斉開放弁",
    "総合点検 ポンプ方式 放射圧力等",
    "総合点検 ポンプ方式 減圧のための措置",
    "総合点検 高架水槽方式 表示・警報等",
    "総合点検 高架水槽方式 一斉開放弁",
    "総合点検 高架水槽方式 放射圧力等",
    "総合点検 高架水槽方式 減圧のための措置",
] as const

export default function WaterSprayBekki4Form(props: BekkiFormProps) {
    return (
        <BekkiResultFormBase
            {...props}
            iframeTitle="水噴霧消火設備点検票（別記様式4）PDFプレビュー"
            apiPath="/api/generate-water-spray-bekki4-pdf"
            dbTable="inspection_water_spray_bekki4"
            downloadFilenamePrefix="水噴霧消火設備点検票"
            sections={[
                { key: "page1_rows", title: "（その1）機器点検", labels: PAGE1_ITEMS, currentValueRowIndex: 10 },
                { key: "page2_rows", title: "（その2）機器点検", labels: PAGE2_ITEMS, pumpPerfRowIndex: 19 },
                // ★圧力スイッチの行の刷り込みは「設定圧力 MPa ／ 作動圧力 MPa」の 2 つの空欄
                { key: "page3_rows", title: "（その3）機器点検・総合点検", labels: PAGE3_ITEMS, currentValueRowIndex: 5, currentValueFields: PRESSURE_SWITCH_FIELDS },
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
            notesRows={5}
        />
    )
}
