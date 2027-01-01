import { itiranHubOf } from "@/lib/itiran-input-flow"

/**
 * 「困ったとき」で選ぶ、よくある困りごとと答え（2027-01-01）。
 *
 * ■ ★答えはアプリの中に持つ（圏外でも読める・外とつながない）
 * ■ ★読むのは、現場の人。わからなければ、すぐやめる。短く、画面にある字のとおりに書く
 *   「」の中の字は、いまの画面にあるかを src/lib/help-answers.test.ts が見張る（ボタンの名前を替えたら落ちる）
 * ■ ** で囲んだ所は太字
 */
export type HelpPoint = {
    text: string
    /** スマホだけ・パソコンだけ（判定の入れ方が違う）。無ければ両方 */
    on?: "phone" | "pc"
    /** その画面へのリンクを、下に出す */
    place?: "list" | "output"
    /** 押す前に知らないと困ること（下に太字で出す） */
    caution?: string
}
export type HelpTopic = {
    id: string
    question: string
    answer: string
    /** 順番にすること */
    steps?: readonly HelpPoint[]
    /** 順番の無いこと */
    points?: readonly HelpPoint[]
    /** 端末に残せないときは、NOT_KEPT_ANSWER に替える */
    aboutKeeping?: true
}

const ON_THE_WAY: readonly HelpTopic[] = [
    {
        id: "offline",
        question: "電波の無い所で書きたい",
        answer: "書けます。",
        aboutKeeping: true,
        steps: [
            // ★その日に: 端末の写しは 24 時間で使えなくなる（src/lib/draft-rules.ts）
            { text: "その日に、電波のある所で**点検票の一覧**を開く", place: "list" },
            { text: "**「点検票は全部、圏外でも書けます」**と出るまで待つ" },
            { text: "書いた点検票は、電波が戻ってアプリを開くと、**自動で送ります**" },
        ],
    },
    {
        id: "keep",
        question: "書いたものが消えないか心配",
        answer: "点検票は、書くたびに残ります。",
        aboutKeeping: true,
        points: [
            { text: "**電波があるとき**は、自動で保存します。" },
            { text: "**圏外のとき**は、この端末に残ります。電波が戻ってアプリを開くと、送ります。" },
            { text: "**点検写真**は、この端末にだけ残ります。" },
            { text: "**点検票のほか**（物件・総括表など）は、自動では残りません。画面の下のボタンで、保存（登録・更新）してください。" },
        ],
    },
    {
        id: "equipment",
        question: "設備を足したい・外したい",
        answer: "点検票の一覧で、できます。",
        steps: [
            { text: "電波のある所で**点検票の一覧**を開く", place: "list" },
            { text: "下のほうの**「設備を足す・外す」**を押す" },
            { text: "設備の右の**「足す」**か**「外す」**を押す" },
        ],
        points: [{ text: "確定した設備は、外せません。" }],
    },
    {
        id: "wrong-bad",
        question: "まちがえて「否」を押した",
        answer: "「良」にすると、直ります。",
        points: [
            { text: "その行に書いた不良内容は、消えます。消火器は、個数も消えます。" },
            { text: "見ていない行は、**「否」**をもう一度押して、**「空欄にする」**を押します。", on: "phone" },
            { text: "見ていない行は、判定で**「未入力」**を選びます。", on: "pc" },
            { text: "行が見つからないときは、下の**「行をさがす」**を押します。", on: "phone" },
        ],
    },
    {
        id: "pdf",
        question: "報告書（PDF）を出したい",
        answer: "「結果出力」で出します。",
        steps: [
            { text: "電波のある所で**「結果出力」**を開く", place: "output" },
            {
                text: "確定がまだなら、**「この点検を確定する」**を押す。金額が出るので、見てから決められます",
                caution: "確定は、自分では取り消せません。",
            },
            { text: "**「PDF一括出力」**を押す" },
        ],
    },
]

/** ログインの前の画面だけ、いちばん上に出す（上の帯は、その画面にも出る） */
const BEFORE_LOGIN: readonly HelpTopic[] = [
    {
        id: "login",
        question: "ログインできない",
        answer: "パスワードは、決め直せます。",
        steps: [
            { text: "ログインの画面の**「パスワードをお忘れの方」**を押す" },
            { text: "メールアドレスを入れて、**「リセットメールを送信」**を押す" },
            // ★決め直しに要る印は、メールを頼んだブラウザの中にある（別のブラウザで開くと「リンクが無効か期限切れです」）
            { text: "届いたメールのリンクを、**同じ端末の、同じブラウザ**で開いて、新しいパスワードを決める" },
        ],
        points: [
            { text: "リンクが使えないと出たら、Safari などのブラウザでこのアプリを開き、1 からやり直してください。" },
            { text: "マモルマッチの方は、マッチングの画面の**「点検アプリで開く」**からも入れます。" },
        ],
    },
]

/** この端末に残せていないとき（src/lib/not-kept.ts）の答え。★残せていないのに「残ります」と言わない */
export const NOT_KEPT_ANSWER: Pick<HelpTopic, "answer" | "points"> = {
    answer: "まだ、残せていません。",
    // ★「この点検票を」: この窓の「閉じる」を押してはいけない、と読ませない
    points: [{ text: "この点検票を閉じずに、電波の届く所で**「保存」**を押してください。" }],
}

export const isBeforeLogin = (pathname: string) => /^\/(login|signup|forgot-password|update-password)\/?$/.test(pathname)

export const helpTopicsAt = (pathname: string): readonly HelpTopic[] =>
    isBeforeLogin(pathname) ? [...BEFORE_LOGIN, ...ON_THE_WAY] : ON_THE_WAY

/**
 * 答えの中の「点検票の一覧」「結果出力」の行き先。
 *   here … いま開いている画面／href … 開くリンク／ask-home … 点検の外（どの点検か分からない）
 */
export function helpPlaceOf(pathname: string, to: "list" | "output"): { kind: "here" | "ask-home" } | { kind: "href"; href: string } {
    const list = itiranHubOf(pathname)
    if (!list) return { kind: "ask-home" }
    const href = to === "list" ? list : `${list}/output`
    return pathname.replace(/\/$/, "") === href ? { kind: "here" } : { kind: "href", href }
}

/** 太字の所で切る */
export const splitBold = (text: string): { text: string; bold: boolean }[] =>
    text.split("**").map((part, i) => ({ text: part, bold: i % 2 === 1 })).filter((part) => part.text !== "")
