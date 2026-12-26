/**
 * 点検票の「種別・容量等の内容」の欄を、スマホではじめから開いておく行（2026-12-26・共通ベースの 15 様式）。
 *
 * ■ なぜ要るか
 *   ほとんどの行は書かないのに欄が並ぶと、全部書くのかと思ってやめる人がいる。ふだんは畳み、行の名前の右のボタンで開く。
 *   ★ただし、書く行まで畳むと書き忘れる。次の行は開いておく。
 */
type RowIndexes = Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>

/**
 * 紙の欄に単位（V・A・MPa など）が刷ってある行 ＝ 数字を書く行。
 * ★中身は各ルートの NUMERIC_ROWS と同じ（雛形の刷り込みを測って決めたもの）。ルートは画面から読み込めないので、ここにも書く。
 *   片方だけ直すと src/lib/bekki-content-rows.test.ts が落ちる
 */
export const BEKKI_UNIT_ROWS: RowIndexes = {
    "/api/generate-okugai-shokasen-bekki9-pdf": { page1_rows: [1, 10, 12], page2_rows: [8, 9, 10, 21, 22, 28, 29], page3_rows: [3, 14, 16, 17, 19, 20] },
    "/api/generate-doryoku-pump-bekki10-pdf": { page1_rows: [2, 10, 14], page2_rows: [3] },
    "/api/generate-jidou-kasai-houchi-bekki11-1-pdf": { page1_rows: [2, 10, 12] },
    "/api/generate-gas-leak-fire-alarm-bekki11-2-pdf": { page1_rows: [3, 11, 13], page2_rows: [17] },
    "/api/generate-leakage-fire-alarm-bekki12-pdf": { page1_rows: [5, 10, 15, 21], page2_rows: [0, 2] },
    "/api/generate-fire-department-notification-bekki13-pdf": { page1_rows: [3, 9] },
    "/api/generate-emergency-alarm-bekki14-pdf": { page1_rows: [2, 12, 14], page2_rows: [8, 11] },
    "/api/generate-evacuation-equipment-bekki15-pdf": {},
    "/api/generate-guidance-lights-signs-bekki16-pdf": {},
    "/api/generate-fire-water-bekki17-pdf": { page1_rows: [2] },
    "/api/generate-smoke-control-bekki18-pdf": { page1_rows: [15, 17], page2_rows: [16] },
    "/api/generate-connected-sprinkler-bekki19-pdf": {},
    "/api/generate-standpipe-bekki20-pdf": { page1_rows: [7, 17, 19], page2_rows: [18], page3_rows: [1] },
    "/api/generate-emergency-power-outlet-bekki21-pdf": { page1_rows: [6] },
    "/api/generate-radio-communication-support-bekki22-pdf": {},
}

/** 紙の欄に「種別」「種接地」と刷ってあり、その空きに書く行。★書かずに出すと、紙に「種接地」だけが残る */
export const BEKKI_PRINTED_TEXT_ROWS: RowIndexes = {
    "/api/generate-okugai-shokasen-bekki9-pdf": { page1_rows: [0, 16] },
    "/api/generate-standpipe-bekki20-pdf": { page1_rows: [23] },
}

/**
 * 刷り込みは無いが、測った値などを書きそうな行。★行の名前から選んだもので、現場の人にはまだ確かめていない
 *   （放水圧力・放水量／音圧／感度・音圧／呼水槽／誘導灯の種類）
 */
export const BEKKI_LIKELY_ROWS: RowIndexes = {
    "/api/generate-doryoku-pump-bekki10-pdf": { page2_rows: [10, 11] },
    "/api/generate-emergency-alarm-bekki14-pdf": { page3_rows: [0] },
    "/api/generate-jidou-kasai-houchi-bekki11-1-pdf": { page3_rows: [9, 10] },
    "/api/generate-standpipe-bekki20-pdf": { page2_rows: [19] },
    "/api/generate-guidance-lights-signs-bekki16-pdf": { page1_rows: [0] },
}

const has = (rows: RowIndexes, apiPath: string, rowsKey: string, idx: number): boolean =>
    rows[apiPath]?.[rowsKey]?.includes(idx) ?? false

/** 数字を書く行か（空のとき、表の最後の箱で知らせる） */
export const isUnitRow = (apiPath: string, rowsKey: string, idx: number): boolean => has(BEKKI_UNIT_ROWS, apiPath, rowsKey, idx)

/** はじめから開いておく行か */
export const isContentShown = (apiPath: string, rowsKey: string, idx: number): boolean =>
    [BEKKI_UNIT_ROWS, BEKKI_PRINTED_TEXT_ROWS, BEKKI_LIKELY_ROWS].some((rows) => has(rows, apiPath, rowsKey, idx))
