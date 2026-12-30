// ★クライアントの型はアプリ既定の AppSupabaseClient を使う（スキーマは inspection 固定）。
//   inspection-progress.ts と同じ受け方に揃える。
import type { AppSupabaseClient } from "@/lib/supabase/server"

/**
 * 総括表の「確定」まわりの読み取り。
 *
 * ■ ★マイグレーション（20260811090000）が未適用の間は、機能ごと出さない
 *   規約ゲート（マッチング側 loadTermsGateInput）は「止める機能」なので、
 *   判定できないときは止めない（fail-open）側に倒した。
 *   ★今回は逆で「足す機能」なので、判定できないときは出さない側に倒す。
 *   どちらも原則は同じ ―― 不確かなときは利用者の操作を妨げないほうを選ぶ。
 *   出してしまうと「押せるのにエラーになるボタン」になり、業者は原因が分からない。
 *
 * ■ 判定の仕方
 *   preview_finalization を実際に呼び、関数が無いエラー（PostgREST の PGRST202 /
 *   Postgres の 42883）なら未適用とみなす。★存在確認の別経路（information_schema を
 *   引く等）を作らない。実際に呼ぶ経路と判定の経路が違うと、片方だけ通る状態が生まれる。
 */

export type FinalizationPreview = {
    equipment_codes: string[]
    billable_codes: string[]
    unit_price_yen: number
    amount_yen: number
    duplicate_of: string[] | null
    needs_duplicate_confirm: boolean
}

export type FinalizationRow = {
    id: string
    acted_at: string
    actor_id: string
    equipment_codes: string[]
    billable_codes: string[]
    unit_price_yen: number
    duplicate_confirmed: boolean
}

/** 設備ごとの確定の状態（マッチング側の equipment_status・20261231235930。決まりは DB の 1 か所） */
export type EquipmentStatus = {
    /** まだ確定していない設備（確定が無ければ全部） */
    unfinalized: string[]
    /** いま設備を足せるか（確定した報告書は、足した分を確定できる業者だけ） */
    addable: boolean
}

/** 関数そのものが無い＝マイグレーション未適用 */
function isMissingFunction(err: { code?: string; message?: string } | null): boolean {
    if (!err) return false
    if (err.code === "PGRST202" || err.code === "42883") return true
    return /Could not find the function|does not exist/i.test(err.message ?? "")
}

export type FinalizationState =
    /**
     * ★available:false は「確定の仕組みが使えない」。理由を2つに分けて残す。
     *   missing … マイグレーション未適用（関数が無い）
     *   error   … 判定そのものに失敗した（権限・ネットワーク等）
     * ★どちらも PDF のゲートは素通りさせる（fail-open）。区別するのは、
     *   ログと将来の読み手のため ―― 「未適用しか考えていない」と誤読させないこと。
     */
    | { available: false; reason: "missing" | "error" }
    | {
          available: true
          preview: FinalizationPreview | null
          finalized: FinalizationRow[]
          /** 解約日を迎えた業者なら解約日（YYYY-MM-DD）。迎えていなければ・判定できなければ null（loadFinalizeBlockedSince） */
          blockedSince: string | null
          /** 第1編の契約が無い（業者登録が無い・審査中）なら true。判定できなければ false（loadFinalizeNotContracted） */
          notContracted: boolean
          /**
           * 確定はあるのに、確定のあとで建物名・点検日・点検種別（物件）を変えたせいで、今の総括表の確定が無いなら true
           * （K2・マッチング側 20261108090000）。判定できなければ false。
           */
          identityChanged: boolean
          /** 設備ごとの確定の状態。★読めなければ null（「設備を足す・外す」を出さない） */
          equipment: EquipmentStatus | null
      }

/** 確定のあとに建物名などを変えたか（K2）。★判定できない（関数が無い＝未適用・失敗）ときは false */
async function loadIdentityChanged(supabase: AppSupabaseClient, soukatsuId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc("finalization_identity_changed", { p_soukatsu_id: soukatsuId })
    if (error) {
        if (!isMissingFunction(error)) {
            console.error("[loadFinalizationState] finalization_identity_changed failed:", error)
        }
        return false
    }
    return data === true
}

/**
 * ★第1編の契約が無いか（業者登録が無い・審査中・業務提携規約 第4条2項・第12条1項・マッチング側 20261107090000・K1）。
 *   止めるのは DB（finalize_soukatsu が 'VENDOR_NOT_CONTRACTED ' で弾く）。ここは画面の案内のためだけ。
 *   ＝ 判定できない（関数が無い＝未適用・失敗）ときは false（今までどおりボタンを出す）。
 */
async function loadFinalizeNotContracted(supabase: AppSupabaseClient): Promise<boolean> {
    const { data, error } = await supabase.rpc("finalize_not_contracted")
    if (error) {
        if (!isMissingFunction(error)) {
            console.error("[loadFinalizationState] finalize_not_contracted failed:", error)
        }
        return false
    }
    return data === true
}

/**
 * ★解約日を迎えた業者か（業務提携規約 第26条・マッチング側のマイグレーション 20261105090000）。
 *   迎えていれば解約日（YYYY-MM-DD）、迎えていなければ null。
 *
 * ■ ★止めるのは DB（finalize_soukatsu が 'VENDOR_CANCELLED ' で弾く）。ここは画面の案内のためだけ
 *   確定のボタンを「押すとエラーになるボタン」のまま出さず、理由の案内に替える。
 *   ＝ 判定できない（関数が無い＝未適用・失敗）ときは null（今までどおりボタンを出す）。
 *   読み違えても確定はできないので、止める側に倒す必要が無い。
 */
async function loadFinalizeBlockedSince(supabase: AppSupabaseClient): Promise<string | null> {
    const { data, error } = await supabase.rpc("finalize_blocked_since")
    if (error) {
        if (!isMissingFunction(error)) {
            console.error("[loadFinalizationState] finalize_blocked_since failed:", error)
        }
        return null
    }
    return typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : null
}

/** equipment_status の返事を読む（画面とブラウザの両方が使う）。読めなければ null */
export function readEquipmentStatus(reply: { data: unknown; error: { code?: string; message?: string } | null }): EquipmentStatus | null {
    if (reply.error) {
        if (!isMissingFunction(reply.error)) console.error("[readEquipmentStatus] equipment_status failed:", reply.error)
        return null
    }
    const row = (Array.isArray(reply.data) ? reply.data[0] : reply.data) as Partial<EquipmentStatus> | null | undefined
    return Array.isArray(row?.unfinalized) ? { unfinalized: row.unfinalized, addable: row.addable === true } : null
}

/**
 * 確定の状態を読む。★未適用なら { available: false } を返し、画面は導線を出さない。
 */
export async function loadFinalizationState(
    supabase: AppSupabaseClient,
    soukatsuId: string,
): Promise<FinalizationState> {
    const { data, error } = await supabase.rpc("preview_finalization", {
        p_soukatsu_id: soukatsuId,
    })

    if (error) {
        if (isMissingFunction(error)) return { available: false, reason: "missing" }
        // ★関数はあるが失敗した。原因を残して、機能は出さない（黙って0円にしない）。
        console.error("[loadFinalizationState] preview_finalization failed:", error)
        return { available: false, reason: "error" }
    }

    // setof を返すので配列で来る
    const preview = (Array.isArray(data) ? data[0] : data) as FinalizationPreview | undefined

    // ★有効な確定は DB の active_finalizations が正（取り消されていない＋確定したときと建物名・点検日・点検種別が同じ・K2）。
    //   以前は表を直に読んでいて、取り消された確定や、建物名を変えて使い回した総括表の確定も「確定あり」と数えていた。
    const { data: rows, error: rErr } = await supabase.rpc("active_finalizations", { p_soukatsu_id: soukatsuId })
    if (rErr) {
        // ★確定の記録が読めないときに「確定 0 件」として返すと、確定済みなのに PDF が止まり、
        //   確定ボタンがもう一度出る（総点検 B5）。判定できない＝error に倒す（PDF は fail-open で通る）。
        console.error("[loadFinalizationState] finalizations select failed:", rErr)
        return { available: false, reason: "error" }
    }

    const [blockedSince, notContracted, identityChanged, equipment] = await Promise.all([
        loadFinalizeBlockedSince(supabase),
        loadFinalizeNotContracted(supabase),
        loadIdentityChanged(supabase, soukatsuId),
        supabase.rpc("equipment_status", { p_soukatsu_id: soukatsuId }).then(readEquipmentStatus),
    ])
    return {
        available: true,
        preview: preview ?? null,
        finalized: ((rows ?? []) as unknown as FinalizationRow[]),
        blockedSince,
        notContracted,
        identityChanged,
        equipment,
    }
}

/** 確定したあとに足して、まだ確定していない設備（確定が無い・読めなかったときは空） */
export const addedAfterFinalize = (state: FinalizationState): string[] =>
    state.available && state.finalized.length > 0 ? (state.equipment?.unfinalized ?? []) : []

/** 2026-11-30 → 2026年11月30日 */
function formatJaDate(isoDate: string): string {
    const [y, m, d] = isoDate.split("-").map(Number)
    return `${y}年${m}月${d}日`
}

/**
 * ★解約日を迎えたときに、確定のボタンの代わりに出す案内（業務提携規約 第26条）。
 *   ★見る・確定済みの PDF は止めていないことを必ず書く（止めたのは新しい確定だけ）。
 */
export function finalizeBlockedMessage(blockedSince: string): string {
    return (
        `解約日（${formatJaDate(blockedSince)}）を迎えたため、新しい報告書は確定できません（業務提携規約 第26条）。`
        + "確定済みの報告書は、これまでどおり見る・PDF を出力できます。"
        // ★「下の」と書かない。総括表の確認画面ではプレビューが確定の欄より上に来た（2026-10-19 打合せ #101）うえ、
        //   この文は PDF のボタン（上端）と出力画面（プレビューが無い）にも出る。どの画面でも正しい言い方にする
        + "確定していない報告書は、総括表の確認画面の「プレビュー」で内容をご確認いただけます。"
    )
}

/**
 * ★第1編の契約が無い（業者登録が無い・審査中）ときに、確定のボタンの代わりに出す案内（K1）。
 */
export const FINALIZE_NOT_CONTRACTED_MESSAGE =
    "報告書の確定は、マモルマッチで業者登録の承認を受けたあとにご利用いただけます（業務提携規約 第4条2項・第12条1項）。"
    + "下書きの保存とプレビューは、このままご利用いただけます。"

/**
 * ★確定のあとに建物名・点検日・点検種別を変えたときの案内（K2・業務提携規約 第12条2項・3項）。
 *   確定のボタンの上に出す（ボタンは出す＝別の点検として確定し直せる）。
 */
export const IDENTITY_CHANGED_MESSAGE =
    "確定したときから、建物名・点検日・点検種別のいずれかが変わっています。別の点検として、もう一度確定が必要です（利用料がかかります・業務提携規約 第12条3項）。"
    + "誤りを直しただけの場合は、確定する前に運営までご連絡ください。"

/** 編集の画面に出す注意（確定済みの総括表で、建物名などを変える前に） */
export const EDIT_AFTER_FINALIZE_NOTICE =
    "この総括表は確定済みです。建物名・点検日・点検種別を変えると、別の点検として確定し直し（利用料）が必要になります（業務提携規約 第12条3項）。"
    + "点検結果の書き直しは、確定し直しの対象になりません。"

/** 確定のボタンの代わりに出す案内（解約日を迎えた・契約が無い）。止めていなければ null */
export function finalizeBlockNotice(blockedSince: string | null, notContracted: boolean): string | null {
    if (blockedSince) return finalizeBlockedMessage(blockedSince)
    if (notContracted) return FINALIZE_NOT_CONTRACTED_MESSAGE
    return null
}

/**
 * 確定したあとに足した設備が残っているときの案内（PDF・納品のボタンが使う）。
 * @param blocked … いま確定できない（解約日を迎えた・契約が無い）。★「確定してください」と、できないことを求めない
 */
export function addedGateMessage(added: readonly string[], blocked: boolean): string {
    const names = added.join("・")
    return blocked
        ? `${names}は、いまは確定できません。点検票の一覧の「設備を足す・外す」で外すと、PDF の出力と納品ができます。`
        : `${names}が、まだ確定していません。先に「結果出力」の「増えた分を確定する」を押してください。`
}

const addedGate = (state: FinalizationState): string | null => {
    const added = addedAfterFinalize(state)
    return state.available && added.length > 0
        ? addedGateMessage(added, finalizeBlockNotice(state.blockedSince, state.notContracted) !== null)
        : null
}

/**
 * ★まだ確定していない報告書で、「確定してから」と案内できないとき（解約日を迎えた・契約が無い・あとから設備を足した）の案内
 *   （納品のボタンが使う）。それ以外は null。できないことを求めない。
 */
export function finalizeBlockedGateMessage(state: FinalizationState): string | null {
    if (state.available && state.finalized.length === 0) {
        return finalizeBlockNotice(state.blockedSince, state.notContracted)
    }
    return addedGate(state)
}

/**
 * ★出力の画面で確定する（2026-10-19・本番の通しチェック D）。
 *   出力の画面は「納品は、点検を確定してからになります」と言うのに、確定のボタンは総括表の画面にしか無く、
 *   出力の画面からそこへ行く道も無かった（パンくずの「総括表」だけ）。
 *   ★はじめは総括表の画面の確定の欄（#finalize）へのリンクにしたが、総括表の画面は中身が後から出て、
 *     上の PDF のプレビューも後から大きくなるので、移っても確定の欄が画面の外に押し出された（本番で確かめた）。
 *   ＝ 確定できるのにまだ確定していないときだけ、出力の画面に確定のボタン（総括表の画面と同じ部品）を置く。
 *   ★確定できないとき（解約日を迎えた・契約が無い）は出さない ―― できないことを求めない（finalizeBlockedGateMessage が理由を出す）。
 *   ★確定の状態が分からないとき（available:false）も出さない（PDF は fail-open で出せる）。
 */
export const FINALIZE_ON_OUTPUT_NOTE =
    "PDFの出力と納品は、点検を確定してからです。ここで確定できます（押すと、利用料の金額を確かめる画面が出ます）。"

export function needsFinalizeOnOutput(state: FinalizationState): state is Extract<FinalizationState, { available: true }> {
    if (!state.available) return false
    return (state.finalized.length === 0 || addedAfterFinalize(state).length > 0) && finalizeBlockNotice(state.blockedSince, state.notContracted) === null
}

/** あとから足した設備の分の箱に出す文（金額は、押した先の窓でも出る）。★0 円もはっきり書く（返金なしで取り消された分の確定し直し） */
export const addedFeeNote = (count: number, amountYen: number): string =>
    `${amountYen > 0 ? `足した ${count} 項目だけ、利用料がかかります（${formatAmount(amountYen)}・税抜）。` : "利用料は増えません。"}確定すると、PDF と納品ができます。`

/**
 * 結果出力の画面で、確定したあとに出す文（定期テスト第11回の 80・2026-11-16）。
 *   以前は「まだ確定していません」の箱が消えるだけで、はじめての人は確定できたかが分からなかった
 *   （総括表の確認の画面には「確定済み・最終確定・確定した回数」が出る）。
 *   ★確定が 1 回も無い・判定できない・足した設備がまだ残っているときは null（何も出さない）
 *   ★日時の書き方（formatJstDateTime）は呼ぶ側が渡す。このファイルは検査のスクリプトが単体で読み込むので、実行時の import を足さない
 */
export function finalizedNoticeText(state: FinalizationState, formatAt: (at: string) => string): string | null {
    if (!state.available || state.finalized.length === 0 || addedAfterFinalize(state).length > 0) return null
    const n = state.finalized.length
    // ★並びに頼らず、いちばん新しい確定の日時を出す
    const latest = state.finalized.reduce((a, f) => (Date.parse(f.acted_at) > Date.parse(a.acted_at) ? f : a))
    const at = formatAt(latest.acted_at)
    return `確定済みです（最終確定 ${at}${n > 1 ? `・${n} 回確定` : ""}）。PDF の一括出力ができます。`
}

/** PDF のボタンを確定前に押したときの案内 */
export function pdfGateMessage(state: FinalizationState): string {
    return finalizeBlockedGateMessage(state) ?? PDF_GATE_MESSAGE
}

/** 金額の表示（★0円も必ず出す。出ないと「課金されたのか分からない」になる） */
export function formatAmount(yen: number): string {
    return `${yen.toLocaleString("ja-JP")}円`
}

/**
 * ★PDF をダウンロードしてよいか（ゲートの判断はここだけが持つ）。
 *
 * ■ ★fail-open
 *   規約 第12条3項は「確定前の下書き作成には課金しない」と定めており、
 *   確定を挟むのはそのため。だが確定の仕組みが使えないときに止めると、
 *   ★確定しようがないのに PDF が出せない ―― 本番が止まる。
 *   ＝ 判定できないときは必ず通す。
 *
 *   通す:  available:false（missing も error も）／確定済みが1件以上で、足した設備が残っていない
 *   止める: available:true かつ 確定が0件（＝確定できる状態なのに、していない）／確定したあとに足した設備がまだ
 *
 * ■ ★「判定できない」と「確定していない」の区別
 *   前者は available:false、後者は available:true && finalized.length===0。
 *   型で分かれているので、取り違えるとコンパイルが通らない。
 */
export function canDownloadPdf(state: FinalizationState): boolean {
    if (!state.available) return true // ★fail-open
    return state.finalized.length > 0 && addedAfterFinalize(state).length === 0
}

/**
 * ★確定前にPDFを押したときの案内。
 *   「確定してください」だけでは、内容を確認する手段が無いように読める。
 *   下書きの確認手段がプレビューであることが、確定を必須にした判断の根拠なので、
 *   そこを必ず併記する。
 */
/**
 * ★確定の状態を読めなかったとき（available:false・reason:"error"）に、確定の導線の代わりに出す案内（総点検 B5）。
 *   以前は導線が黙って消え、業者には「確定ボタンが無い」としか見えなかった。
 *   ★PDF は fail-open で出せる（canDownloadPdf）ので、そのことも書く。
 *   ★reason:"missing"（マイグレーション未適用）には出さない ―― 機能が無いだけで、業者に伝えることが無い。
 */
export const FINALIZATION_ERROR_MESSAGE =
    "確定の状態を読み込めなかったため、確定のボタンを表示できません。少し待ってから画面を読み込み直してください。続くときは運営にお問い合わせください（PDF の出力はこのまま行えます）。"

// ★「下の」とは書かない（2026-10-21）。結果出力の画面や総括表の確認画面のいちばん下のボタンでは、プレビューが下に無かった
export const PDF_GATE_MESSAGE =
    "PDFの出力は、点検を確定してからになります。確定は「結果出力」の画面（または総括表の確認画面）で行えます。確定する前でも、各画面の「プレビュー」で内容はそのままご確認いただけます。"
