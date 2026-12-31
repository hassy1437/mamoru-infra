import Link from "next/link"
import { ClipboardCheck, Pencil } from "lucide-react"

/**
 * 物件のカードのボタン。★消す・複製は物件の画面にある（delete-property.tsx・2027-01-01）。
 *   以前は 点検開始・編集・複製・削除 の 4 つがカードごとに並び、物件が増えるほど送る距離が長く、押し間違えやすかった
 */
export default function PropertyActionButtons({ propertyId }: { propertyId: string }) {
    return (
        <div className="grid grid-cols-2 gap-2 sm:w-36 sm:grid-cols-1">
            {/* ★次にやることは「点検開始」。いちばん先に・いちばん目立つ色で（2026-10-21・次に進む方法の洗い出し） */}
            <Link
                href={`/inspection/new?propertyId=${propertyId}`}
                className="inline-flex min-h-12 items-center justify-center gap-1.5 px-3 py-2 bg-cta-600 hover:bg-cta-700 text-white text-sm font-bold rounded-lg transition-colors whitespace-nowrap"
            >
                <ClipboardCheck className="w-4 h-4" />
                点検開始
            </Link>
            <Link
                href={`/properties/${propertyId}/edit`}
                className="inline-flex min-h-12 items-center justify-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
                <Pencil className="w-4 h-4" />
                編集
            </Link>
        </div>
    )
}
