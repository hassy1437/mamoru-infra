import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { formName } from "@/lib/report-version"
import type { ItiranInputStepId } from "@/lib/itiran-input-flow"

/**
 * この点検に入っていない設備の点検票を開いたとき（外したあとの、しおり・戻る・前に開いた画面から）。
 * ★「見つかりません」にしない。何が起きたか分からず、そこで手が止まる
 */
export default function FormNotInReport({ soukatsuId, itiranId, stepId }: { soukatsuId: string; itiranId: string; stepId: ItiranInputStepId }) {
    return (
        <main className="min-h-screen bg-canvas p-4 md:p-8">
            <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6">
                <h1 className="text-xl font-bold leading-snug text-slate-900">{formName(stepId)}は、<span className="inline-block">この点検に入っていません</span></h1>
                <p className="mt-3 text-base leading-relaxed text-slate-700">使うときは、点検票の一覧の「設備を足す・外す」で足してください。書いた点検票は、消えていません。</p>
                <Link
                    href={`/inspection/${soukatsuId}/itiran/${itiranId}`}
                    className="mt-5 flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-base font-bold text-white hover:bg-brand-700"
                >
                    点検票の一覧へ
                    <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Link>
            </div>
        </main>
    )
}
