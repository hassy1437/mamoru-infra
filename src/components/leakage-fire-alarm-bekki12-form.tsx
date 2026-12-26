"use client"

import BekkiResultFormBase, { type BekkiBasePayload } from "@/components/bekki-result-form-base"

type LeakageFireAlarmBekki12Payload = BekkiBasePayload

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
    savedPayload?: Partial<LeakageFireAlarmBekki12Payload> | null
    savedUpdatedAt?: string | null
    /** 次の点検票（無ければ結果出力） */
    next: { href: string; label: string }
}

const PAGE1_ITEMS = [
    "受信機 周囲の状況",
    "受信機 外形",
    "受信機 表示",
    "受信機 電源表示灯",
    "受信機 スイッチ類",
    "受信機 ヒューズ類（Ａ）",
    "受信機 試験装置",
    "受信機 表示灯",
    "受信機 結線接続",
    "受信機 接地",
    "受信機 感度調整装置（mA）",
    "受信機 予備品等",
    "変流器 外形",
    "変流器 表示",
    "変流器 未警戒",
    "変流器 容量（Ａ）",
    "音響装置 外形",
    "音響装置 取付状態",
    "音響装置 音圧等",
    "漏電火災警報器の作動と連動して電流の遮断を行う装置 周囲の状況",
    "漏電火災警報器の作動と連動して電流の遮断を行う装置 外形",
    "漏電火災警報器の作動と連動して電流の遮断を行う装置 定格電流容量（Ａ）",
    "漏電火災警報器の作動と連動して電流の遮断を行う装置 作動状況",
] as const
const PAGE2_ITEMS = [
    "作動範囲（－％～＋％）",
    "漏電表示灯",
    "音響装置の音圧（db）",
    "漏電火災警報器の作動と連動して電流の遮断を行う装置",
] as const

export default function LeakageFireAlarmBekki12Form(props: Props) {
    return (
        <BekkiResultFormBase
            {...props}
            iframeTitle="漏電火災警報器点検票（別記様式12）PDFプレビュー"
            apiPath="/api/generate-leakage-fire-alarm-bekki12-pdf"
            dbTable="inspection_leakage_fire_alarm_bekki12"
            downloadFilenamePrefix="漏電火災警報器点検票"
            // ★様式の点検設備名の欄（受信機・変流器）。入力欄が無く、いつも空で出ていた（2026-10-20）
            extraFieldsTitle="受信機・変流器（製造者・型式）"
            extraFields={[
                { key: "receiver_maker", label: "受信機 製造者名" },
                { key: "receiver_model", label: "受信機 型式等" },
                { key: "ct_maker", label: "変流器 製造者名" },
                { key: "ct_model", label: "変流器 型式等" },
            ]}
            sections={[
                { key: "page1_rows", title: "（その1）機器点検", labels: PAGE1_ITEMS },
                {
                    key: "page2_rows", title: "（その2）総合点検", labels: PAGE2_ITEMS,
                    // ★行0「作動範囲」は刷り込みが「－ ___ ％ ～ ＋ ___ ％」で空欄が2つある。
                    //   route は content を －側、current_value を ＋側に描いているのに
                    //   入力欄が1つしか無く、＋側を入力する手段が存在しなかった。
                    currentValueRowIndex: 0,
                    currentValueFields: { first: "－側(％)", firstUnit: "％", second: "＋側(％)", secondUnit: "％" },
                },
            ]}
            notesCardTitle="（その2）備考・測定機器"
            notesRows={10}
        />
    )
}
