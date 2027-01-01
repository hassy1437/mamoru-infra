/**
 * 運営への問い合わせ先（2027-01-01）。★書くのはここ 1 か所。マモルマッチ（mamoruinfra.com）に出しているアドレスと同じ。
 *
 * ■ ★アドレスを、つながった字で書かない（ここにも、説明やテストにも）
 *   迷惑メールの送り手は、機械でページや公開のコードを回って「○○@○○」を拾う。1 字ずつ文字の番号（36 進）に直し、後ろから並べて置く。
 *   画面を本当に開いて読む機械は止められない（隠すための暗号ではない）。
 * ■ ★画面に出すときは useSupportContact（src/hooks/use-support-contact.ts）を通す。描くときにここを直に呼ぶと、サーバーが返すページに字のまま載る
 *   押したあとにだけ動く所（お問い合わせの送信など）は、直に呼んでよい
 */
const SUPPORT_EMAIL_CODE = "34-2y-1a-2p-36-2u-32-2x-19-2x-2p-37-39-33-2q-19-32-33-2w-2x-32-1s-33-2u-32-2x"

/** 番号の並びを、アドレスの字に戻す */
export const supportEmail = (): string => SUPPORT_EMAIL_CODE.split("-").reverse().map((n) => String.fromCharCode(parseInt(n, 36))).join("")

/** メールを開くリンク。★件名と本文は書きかけ。送るのは本人 */
export function supportMailto(subject: string, body?: string): string {
    const q = [`subject=${encodeURIComponent(subject)}`, ...(body ? [`body=${encodeURIComponent(body)}`] : [])]
    return `mailto:${supportEmail()}?${q.join("&")}`
}
