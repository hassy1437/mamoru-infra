import Link from "next/link"
import { Building2 } from "lucide-react"
import type { Metadata } from "next"

export const metadata: Metadata = {
    title: "プライバシーポリシー | マモルインフラ",
}

export default function PrivacyPage() {
    return (
        <div className="min-h-screen bg-canvas">
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex h-16 max-w-4xl items-center px-4">
                    <Link href="/" className="flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white">
                            <Building2 className="h-4 w-4" />
                        </div>
                        <span className="text-lg font-bold text-slate-800">マモルインフラ</span>
                    </Link>
                </div>
            </header>

            <main className="mx-auto max-w-4xl px-4 py-12">
                <h1 className="mb-8 text-3xl font-bold text-slate-900">プライバシーポリシー</h1>
                <div className="prose prose-slate max-w-none space-y-6 text-sm leading-relaxed text-slate-700">
                    {/* ★中身を変えたら、この日付も、本番に出す日に変える */}
                    <p>最終更新日: 2027年1月1日</p>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">1. 収集する情報</h2>
                        <p>本サービスでは、以下の情報を収集します。</p>
                        <ul className="list-disc pl-6 space-y-1">
                            <li><strong>アカウント情報</strong>: メールアドレス、パスワード（暗号化して保存）</li>
                            <li><strong>点検データ</strong>: 物件情報、点検結果、撮影写真など、ユーザーが入力した情報</li>
                            <li><strong>物件の位置と見取り図</strong>: 物件の現場の位置（緯度・経度）、前回の点検の月、階ごとの見取り図の写真と、その上に付けた設備の印。同じ会社の利用者だけが見られます</li>
                            <li><strong>利用ログ</strong>: アクセス日時、利用機能の情報、点検の画面を操作していた時間（1 分単位。入力した内容は含みません。報告書の作成にかかる時間を把握し、サービスの改善に使います）</li>
                        </ul>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">2. 情報の利用目的</h2>
                        <p>収集した情報は以下の目的で利用します。</p>
                        <ul className="list-disc pl-6 space-y-1">
                            <li>本サービスの提供・運営</li>
                            <li>ユーザーサポートへの対応</li>
                            <li>サービスの改善・新機能の開発</li>
                            <li>利用規約に違反する行為への対応</li>
                            <li>不正な利用の防止（ロボットによる不正な送信の防止を含みます）</li>
                        </ul>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">3. 情報の第三者提供</h2>
                        <p>ユーザーの同意がある場合、または法令に基づく場合を除き、個人情報を第三者に提供することはありません。</p>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">4. データの保管</h2>
                        <p>ユーザーデータはSupabase（クラウドデータベース）上に暗号化通信（HTTPS/TLS）を通じて保管されます。データは会社ごとに分けて保管され、同じ会社に招待された人だけが見られます。ほかの会社からは見られません。</p>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">5. ローカルデータ</h2>
                        {/* ★2026-12-25（写しと控えの決まり: public/sw.js・src/lib/offline-ready.ts・src/lib/draft-rules.ts・src/components/logout-flow.tsx）。動きを変えたら、ここも直す */}
                        <p>電波の無い場所でも使えるように、次のデータを、お使いの端末のブラウザに保存します。</p>
                        <ul className="list-disc pl-6 space-y-1">
                            <li>ログイン後に開いた画面と、ホームの画面の写し（建物名・住所・点検者名などを含みます）。点検票の一覧を開くと、その点検の点検票は、まだ開いていないものも含めて、すべて写しを残します。これらの写しは、ログアウトしたとき、ログインの期限が切れてログインの画面が開いたとき、別の方がログインしたときに消します。端末に入れてから 24 時間を過ぎた写しは表示せず、次に本サービスを開いたときに消します。</li>
                            <li>点検票に入力した内容の控え。サーバーに保存できたものは、画面の写しと同じように消します（期限は、保存してから 24 時間です）。まだ保存できていないものは、入力を失わないように端末に残します。</li>
                            <li>点検票の「点検写真」に入れた写真とメモ。サーバーには送らず、お使いの端末にだけ保存します。本サービスが自動で消すことはありませんが、ブラウザの設定や動きによって消えることがあります。</li>
                        </ul>
                        <p>まだ保存できていない入力や写真が端末に残っているときは、ログアウトのときに、消すかどうかを選べます。</p>
                        <p>電波の無い場所で付けた見取り図の印は、送るまでの間だけブラウザ（localStorage）に保存し、通信できるようになったら送って消します。</p>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">6. 地図と位置</h2>
                        <ul className="list-disc pl-6 space-y-1">
                            <li>地図の表示に国土地理院の地図を使います。地図を表示するとき、表示している場所の地図の画像を国土地理院から読み込みます。</li>
                            <li>「地図で選ぶ」「住所の場所」を押したときは、物件の住所を国土地理院の住所検索に送り、位置を調べます。</li>
                            <li>端末の位置は「いまここ」を押したときだけ取得し、物件の位置として保存します。利用者の位置の記録は残しません。</li>
                            <li>「ナビ」「地図で開く」を押すと Google マップが開き、物件の位置または住所が Google に渡ります。</li>
                        </ul>
                    </section>

                    {/* ★2026-12-01（M-B1・src/components/turnstile.tsx・src/lib/captcha.test.ts）: ロボットよけ（Cloudflare Turnstile）。
                        ★部品は NEXT_PUBLIC_TURNSTILE_SITE_KEY を入れるまで出ない。出す順番は「このポリシー → 鍵 → Supabase でオン」（マッチング側の docs/DEPLOYMENT_NOTES.md）。
                        ★使う所: ログイン・新規登録・パスワードを忘れた（再設定のメールを送る画面）。パスワードを入れ直す画面（update-password）では使わない。
                        ★山本さん（弁護士）の確認が要る点:
                          1. Cloudflare の Turnstile Privacy Addendum（2025-06-18 版）では、ロボットの判定は「処理者」だが、判定の仕組みの改善は同社が自ら「管理者」として使う。
                             委託か提供か（「3. 情報の第三者提供」の「同意がある場合、または法令に基づく場合を除き、提供しない」との関係）。情報はブラウザから同社へ直接送られる
                          2. 電気通信事業法の外部送信の決まりの対象か
                          3. 国名（米国）。web の /privacy の作り直し（P1）でそろえる
                        ★入力を読まないことは Cloudflare の説明（developers.cloudflare.com/turnstile/ の「does not access, store, or transmit … form entries」）による。
                        ★「ブラウザの種類・使える機能」は Turnstile Privacy Addendum の User-Agent・TLS の指紋と、開発者の文書の「probing for web APIs」による（マッチング側の /privacy と同じ言い方）。
                        ★Cookie を使うかは、同社の文書に明言が無かったので「場合があります」 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">7. ロボットによる不正な利用の防止</h2>
                        <ul className="list-disc pl-6 space-y-1">
                            <li>ログイン・新規登録の画面と、パスワードの再設定のメールを送る画面では、自動で送信するプログラム（ロボット）による不正な利用を防ぐため、Cloudflare, Inc. の確かめ（Turnstile）を使います。</li>
                            <li>このとき、IP アドレスや、ブラウザの種類・使える機能など、ロボットかどうかを見分けるための情報が同社へ送られます。同社の説明では、この確かめは、入力したメールアドレスやパスワードを読み取りません。</li>
                            <li>同社は、これらの情報を、ロボットを見分ける仕組みの改善にも利用します。また、ロボットを見分けるために、同社が自社の Cookie などを使う場合があります。</li>
                        </ul>
                    </section>

                    {/* ★2027-01-01（src/lib/help-ask-server.ts・src/app/api/help/ask/route.ts）。送る先・送るもの・残す日数を変えたら、ここも直す（日数は DB の purge-help-questions と同じ）。
                        送る先の会社・学習に使わないこと・残すかは同社の定めによることは、Anthropic の商用の規約とデータの扱いのページによる（同日に読んだ） */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">8. 「困ったとき」の「文で聞く」</h2>
                        <ul className="list-disc pl-6 space-y-1">
                            <li>「文で聞く」では、AI が答えを作ります。書いた文（続けて聞いたときは、それまでのやり取りも）と、開いていた画面の種類を、本サービスから Anthropic, PBC（米国）へ送ります。利用者のお名前・メールアドレスや、点検の内容を、本サービスが付けて送ることはありません。</li>
                            <li>同社は、送られた文を、運営の許可なく AI の学習に使いません。同社で残すかどうかと、その期間は、同社の定めによります。</li>
                            <li>書いた文と答えは、聞いた方・日時・画面の種類と一緒に、本サービスに 90 日残し、そのあと自動で消します。回数と費用の確認と、答えをよくするために、運営が見ます。</li>
                            <li>お客様のお名前・ご連絡先・物件の住所などの個人の情報は、書かないでください。</li>
                        </ul>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">9. データの削除</h2>
                        {/* ★「関連する全てのデータを速やかに削除」と書いていたが、そうする仕組みが無かった（第3編の読み合わせ・2026-10-17）。
                            web のプライバシーポリシーに一本化するまでの間、事実どおりに書く */}
                        <p>アカウントの削除をご希望の場合は、運営までご連絡ください。点検の記録や報告書、ご請求の記録など、法令や料金のお支払い・紛争への対応のために必要な情報は、その目的に必要な期間保存したうえで削除します。</p>
                    </section>

                    <section className="space-y-3">
                        <h2 className="text-lg font-bold text-slate-900">10. お問い合わせ</h2>
                        <p>プライバシーに関するお問い合わせは、<Link href="/contact" className="font-semibold text-brand-700 underline">お問い合わせのページ</Link>からご連絡ください。</p>
                    </section>
                </div>
            </main>
        </div>
    )
}
