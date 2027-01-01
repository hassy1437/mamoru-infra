/**
 * 運営への問い合わせ先（2027-01-01）。★書くのはここ 1 か所。
 *   マモルマッチ（mamoruinfra.com）に出しているアドレスと同じ。前はお問い合わせの画面だけ、別のアドレスが書いてあった。
 */
export const SUPPORT_EMAIL = "info@nihon-bousai-infra.jp"

/** メールを開くリンク。★件名と本文は書きかけ。送るのは本人 */
export function supportMailto(subject: string, body?: string): string {
    const q = [`subject=${encodeURIComponent(subject)}`, ...(body ? [`body=${encodeURIComponent(body)}`] : [])]
    return `mailto:${SUPPORT_EMAIL}?${q.join("&")}`
}
