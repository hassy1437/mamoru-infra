/**
 * 日付文字列ユーティリティ（クライアント安全・純粋関数）。
 *
 * 注意: PDF描画用の `pdf-form-helpers.ts` は pdf-lib を import するため、
 * フォーム（クライアント）からは流用しない。日付の表示正規化はここに集約する。
 */

/**
 * 任意の日付文字列を `<input type="date">` 用の `yyyy-MM-dd` に正規化する。
 * - "2026/1/31"  -> "2026-01-31"
 * - "2026-01-15" -> "2026-01-15"
 * - "2026/12/5"  -> "2026-12-05"
 * - ""           -> ""
 * - 解析不能/範囲外 -> ""（type=date は無効値を表示できないため空にする）
 *
 * 年は4桁前提。月日はゼロ埋め。区切りは非数字なら何でも可（/ - . 年月日 等）。
 * 既存の手入力データ（スラッシュ区切り等）との後方互換のために用いる。
 */
export function toDateInputValue(value: unknown): string {
    const raw = String(value ?? "").trim()
    if (!raw) return ""

    const m = raw.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/)
    if (!m) return ""

    const month = Number(m[2])
    const day = Number(m[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return ""

    return `${m[1]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/**
 * 年/月/日 別フィールド (3 分割) を `<input type="date">` 用の `yyyy-MM-dd` に組み立てる。
 * - "2026","2","15"  -> "2026-02-15"
 * - "2026","12","5"  -> "2026-12-05"
 * - "","","" or 部分入力 -> ""（type=date は無効値を表示できないため空にする）
 *
 * 既存の年/月/日 別フィールドデータ（itiran-form の交付年月日 / 有効期限）からの
 * 後方互換組み立てに用いる。
 */
export function toDateInputValueFromParts(year: unknown, month: unknown, day: unknown): string {
    const y = String(year ?? "").trim()
    const m = String(month ?? "").trim()
    const d = String(day ?? "").trim()
    if (!y || !m || !d) return ""
    if (!/^\d{4}$/.test(y)) return ""
    const mn = Number(m)
    const dn = Number(d)
    if (!Number.isFinite(mn) || !Number.isFinite(dn)) return ""
    if (mn < 1 || mn > 12 || dn < 1 || dn > 31) return ""
    return `${y}-${String(mn).padStart(2, "0")}-${String(dn).padStart(2, "0")}`
}

/**
 * `<input type="date">` の戻り値 (`yyyy-MM-dd` or `""`) を年/月/日に分解する。
 * - "2026-02-15" -> { year: "2026", month: "2", day: "15" }
 * - "" or 不正  -> { year: "", month: "", day: "" }
 *
 * 月日はゼロ埋めなしの数値文字列（既存 PDF 描画 / 別フィールド保存と互換）。
 */
export function splitDateInputValue(value: unknown): { year: string; month: string; day: string } {
    const raw = String(value ?? "").trim()
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (!m) return { year: "", month: "", day: "" }
    return { year: m[1], month: String(Number(m[2])), day: String(Number(m[3])) }
}

/**
 * 年/月 別フィールド (2 分割) を `<input type="month">` 用の `yyyy-MM` に組み立てる。
 * - "2026","3"  -> "2026-03"
 * - "" or 部分入力 -> ""
 *
 * 講習受講年月の組み立てに用いる。
 */
export function toMonthInputValueFromParts(year: unknown, month: unknown): string {
    const y = String(year ?? "").trim()
    const m = String(month ?? "").trim()
    if (!y || !m) return ""
    if (!/^\d{4}$/.test(y)) return ""
    const mn = Number(m)
    if (!Number.isFinite(mn) || mn < 1 || mn > 12) return ""
    return `${y}-${String(mn).padStart(2, "0")}`
}

/**
 * `<input type="month">` の戻り値 (`yyyy-MM` or `""`) を年/月に分解する。
 * - "2026-03" -> { year: "2026", month: "3" }
 * - "" or 不正 -> { year: "", month: "" }
 */
export function splitMonthInputValue(value: unknown): { year: string; month: string } {
    const raw = String(value ?? "").trim()
    const m = raw.match(/^(\d{4})-(\d{2})$/)
    if (!m) return { year: "", month: "" }
    return { year: m[1], month: String(Number(m[2])) }
}

/**
 * ★日本時間の日付（yyyy-MM-dd）。2026-10-20・本番の通しチェック（2 回目）。
 *
 * ■ なぜ要るか
 *   `iso.slice(0, 10)` や `new Date().toISOString().split("T")[0]` は★世界標準時の日付になる。
 *   日本時間の 0〜9 時は前日になり、納品済みの日付（deliver-report-button）と、
 *   総括表を新しく作るときの点検年月日の初期値（soukatsu-form）が前日にずれていた。
 * ■ ★サーバ（UTC）とブラウザで同じ値になるよう、時間帯を Asia/Tokyo に決め打ちする（描画の食い違いを起こさない）。
 */
const JST_YMD = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })

/** 日時（ISO 文字列・Date）を日本時間の yyyy-MM-dd に。読めなければ空 */
export function formatJstYmd(at: string | number | Date): string {
    const d = new Date(at)
    if (Number.isNaN(d.getTime())) return ""
    return JST_YMD.format(d)
}

/** 日本時間の今日（yyyy-MM-dd） */
export function jstTodayYmd(now: Date = new Date()): string {
    return formatJstYmd(now)
}

const JST_DATE_TIME = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
})

/**
 * 日時を日本時間の「2026/11/11 16:05:09」に（以前の toLocaleString("ja-JP") と同じ見た目）。読めなければ空。
 * ■ ★時間帯を Asia/Tokyo に決め打ちする（全機能チェック 59）
 *   以前は時間帯を書いていなかったため、サーバ（世界標準時）とブラウザ（日本時間）で「最終保存:」の時刻が
 *   9 時間ずれ、保存したことのある点検票を開くと画面の組み直し（hydration）のエラーが出た。
 */
export function formatJstDateTime(at: string | number | Date): string {
    const d = new Date(at)
    if (Number.isNaN(d.getTime())) return ""
    return JST_DATE_TIME.format(d)
}

const JST_TIME = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false })

/** 日本時間の時刻だけ（HH:mm）。幅の狭いスマホの帯に出す「保存済み 12:22」用 */
export function formatJstTime(at: string | number | Date): string {
    const d = new Date(at)
    return Number.isNaN(d.getTime()) ? "" : JST_TIME.format(d)
}

const JST_DAY = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" })

/** 日本時間で、きょうなら「16:04」・ほかの日なら「12/26 16:04」（帯に入り切らず、いちばん見たい時刻が「16:…」と切れていた） */
export function formatJstShort(at: string | number | Date, now: Date = new Date()): string {
    const time = formatJstTime(at)
    if (!time) return ""
    const d = new Date(at)
    // ★年も見る（去年の同じ日を、きょうと書かない）
    const today = JST_DAY.format(d) === JST_DAY.format(now) && Math.abs(now.getTime() - d.getTime()) < 48 * 60 * 60 * 1000
    return today ? time : `${JST_DAY.format(d)} ${time}`
}
