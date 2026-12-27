/** 備考を出す長さ（幅 320 の窓で 2 行まで） */
const NOTES_LENGTH = 24
/** 名前を出す「否」の行の数 */
const BAD_LENGTH = 4

/**
 * 点検票の中身を 1 行で（どちらを残すか選ぶときに、だれの分か見分けられるように・src/components/newer-save-dialog.tsx）。
 * badRows … 「否」の行の名前
 */
export function gistOf(badRows: readonly string[], notes: unknown): string {
    const rest = badRows.length - BAD_LENGTH
    const bad = badRows.length === 0 ? "否なし" : `否は ${badRows.slice(0, BAD_LENGTH).join("・")}${rest > 0 ? ` ほか ${rest} つ` : ""}`
    const letters = Array.from(typeof notes === "string" ? notes.replace(/\s+/g, " ").trim() : "")
    if (letters.length === 0) return `${bad}／備考なし`
    return `${bad}／備考「${letters.length > NOTES_LENGTH ? `${letters.slice(0, NOTES_LENGTH).join("")}…` : letters.join("")}」`
}
