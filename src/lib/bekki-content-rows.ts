/**
 * 点検票の「種別・容量等の内容」の欄を、スマホではじめから開いておく行（2026-12-26・共通ベースの 22 様式）。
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
    "/api/generate-shokasen-bekki2-pdf": { page1_rows: [1, 10, 12], page2_rows: [11, 12, 13, 24, 25, 31, 32], page3_rows: [8, 9, 24, 26, 27, 29, 30] },
    "/api/generate-sprinkler-bekki3-pdf": { page1_rows: [1, 10, 11, 13], page2_rows: [4, 5, 6, 20, 21, 31, 32], page3_rows: [15, 17, 25], page4_rows: [2, 4, 7, 9, 13], page5_rows: [2, 4, 5, 8, 9] },
    "/api/generate-water-spray-bekki4-pdf": { page1_rows: [1, 10, 12], page2_rows: [4, 5, 6, 19, 20, 26, 27], page3_rows: [3, 5, 15] },
    "/api/generate-foam-bekki5-pdf": { page1_rows: [2, 11, 13], page2_rows: [4, 5, 6, 19, 20, 26, 27], page3_rows: [1, 2, 10, 12, 21], page4_rows: [3, 16] },
    "/api/generate-inert-gas-bekki6-pdf": { page1_rows: [4, 12, 24], page2_rows: [28, 30, 35], page3_rows: [24, 30], page4_rows: [2] },
    "/api/generate-halogen-bekki7-pdf": { page1_rows: [3, 17, 26], page2_rows: [2, 35, 37, 42], page3_rows: [15, 21], page4_rows: [1] },
    "/api/generate-powder-bekki8-pdf": { page1_rows: [3, 11, 18, 27], page2_rows: [2, 35, 37, 42], page3_rows: [13, 19], page4_rows: [1] },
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
    "/api/generate-shokasen-bekki2-pdf": { page1_rows: [0, 16] },
    "/api/generate-sprinkler-bekki3-pdf": { page1_rows: [0, 17] },
    "/api/generate-water-spray-bekki4-pdf": { page1_rows: [0] },
    "/api/generate-foam-bekki5-pdf": { page1_rows: [1, 17] },
    "/api/generate-okugai-shokasen-bekki9-pdf": { page1_rows: [0, 16] },
    "/api/generate-standpipe-bekki20-pdf": { page1_rows: [23] },
}

/**
 * 刷り込みは無いが、測った値などを書きそうな行。★行の名前から選んだもので、現場の人にはまだ確かめていない
 *   （放水圧力・放水量／音圧／感度・音圧／呼水槽／誘導灯の種類／水噴霧の放射圧力等／泡の発泡倍率等）
 */
export const BEKKI_LIKELY_ROWS: RowIndexes = {
    "/api/generate-water-spray-bekki4-pdf": { page3_rows: [18, 22] },
    "/api/generate-foam-bekki5-pdf": { page4_rows: [19, 21] },
    "/api/generate-doryoku-pump-bekki10-pdf": { page2_rows: [10, 11] },
    "/api/generate-emergency-alarm-bekki14-pdf": { page3_rows: [0] },
    "/api/generate-jidou-kasai-houchi-bekki11-1-pdf": { page3_rows: [9, 10] },
    "/api/generate-standpipe-bekki20-pdf": { page2_rows: [19] },
    "/api/generate-guidance-lights-signs-bekki16-pdf": { page1_rows: [0] },
}

/**
 * 数字を書く行の、紙に刷ってある単位（行の名前に（単位）が付いていない様式だけ）。欄の名前に使う。
 * ★雛形の刷り込みと同じか scripts/check-numeric-rows-declaration.py が見張る。2〜3 個に分かれる行（電圧と電流・ホースなど）は書かない
 */
export const BEKKI_UNIT_NAMES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<number, string>>>>>> = {
    "/api/generate-shokasen-bekki2-pdf": { page1_rows: { 1: "ｍ3", 12: "Ａ" }, page2_rows: { 11: "設定圧力（MPa）", 12: "MPa", 13: "作動圧力（MPa）", 25: "L", 31: "MPa", 32: "MPa" }, page3_rows: { 24: "Ａ", 26: "MPa", 27: "L/min", 29: "MPa", 30: "L/min" } },
    "/api/generate-sprinkler-bekki3-pdf": { page1_rows: { 1: "ｍ3", 11: "r/min", 13: "Ａ" }, page2_rows: { 4: "設定圧力（MPa）", 5: "MPa", 6: "作動圧力（MPa）", 21: "L", 31: "MPa", 32: "MPa" }, page3_rows: { 15: "MPa" }, page4_rows: { 2: "Ａ", 4: "MPa", 7: "MPa", 9: "MPa", 13: "Ａ" }, page5_rows: { 2: "Ａ", 4: "MPa", 5: "L/min", 8: "MPa", 9: "L/min" } },
    "/api/generate-water-spray-bekki4-pdf": { page1_rows: { 1: "ｍ3", 12: "Ａ" }, page2_rows: { 4: "設定圧力（MPa）", 5: "MPa", 6: "作動圧力（MPa）", 20: "L", 26: "MPa", 27: "MPa" }, page3_rows: { 3: "MPa", 15: "Ａ" } },
    "/api/generate-foam-bekki5-pdf": { page1_rows: { 2: "ｍ3", 13: "Ａ" }, page2_rows: { 4: "設定圧力（MPa）", 5: "MPa", 6: "作動圧力（MPa）", 20: "L", 26: "MPa", 27: "MPa" }, page3_rows: { 1: "L", 2: "MPa", 10: "MPa" }, page4_rows: { 3: "Ａ", 16: "Ａ" } },
    "/api/generate-inert-gas-bekki6-pdf": { page1_rows: { 4: "本", 12: "kg", 24: "本" }, page2_rows: { 28: "Ｖ", 30: "Ａ", 35: "秒" }, page3_rows: { 24: "Ｖ", 30: "ｍ" }, page4_rows: { 2: "秒" } },
    "/api/generate-halogen-bekki7-pdf": { page1_rows: { 3: "本", 17: "kg", 26: "本" }, page2_rows: { 2: "本", 35: "Ｖ", 37: "Ａ", 42: "秒" }, page3_rows: { 15: "Ｖ", 21: "ｍ" }, page4_rows: { 1: "秒" } },
    "/api/generate-powder-bekki8-pdf": { page1_rows: { 3: "本", 11: "MPa", 18: "kg", 27: "本" }, page2_rows: { 2: "本", 35: "Ｖ", 37: "Ａ", 42: "秒" }, page3_rows: { 13: "Ｖ", 19: "ｍ" }, page4_rows: { 1: "秒" } },
}

const has = (rows: RowIndexes, apiPath: string, rowsKey: string, idx: number): boolean =>
    rows[apiPath]?.[rowsKey]?.includes(idx) ?? false

/** 数字を書く行か（空のとき、表の最後の箱で知らせる） */
export const isUnitRow = (apiPath: string, rowsKey: string, idx: number): boolean => has(BEKKI_UNIT_ROWS, apiPath, rowsKey, idx)

/**
 * 数字を書く行の欄の名前（「数字（MPa）」「設定圧力（MPa）」）。数字を書く行でなければ undefined
 * ★「放水圧力」の下が「種別・容量等の内容」だと、圧力をここに書いてよいのか迷う（2026-12-26 の模擬の人の試し）
 */
export const unitFieldName = (apiPath: string, rowsKey: string, idx: number, label: string): string | undefined => {
    if (!isUnitRow(apiPath, rowsKey, idx)) return undefined
    const unit = BEKKI_UNIT_NAMES[apiPath]?.[rowsKey]?.[idx] ?? label.match(/（([^（）]+)）$/)?.[1]
    return unit && (unit.includes("（") ? unit : `数字（${unit}）`)
}

/** はじめから開いておく行か */
export const isContentShown = (apiPath: string, rowsKey: string, idx: number): boolean =>
    [BEKKI_UNIT_ROWS, BEKKI_PRINTED_TEXT_ROWS, BEKKI_LIKELY_ROWS].some((rows) => has(rows, apiPath, rowsKey, idx))
