import Link from "next/link"
import { User, Phone, Building, Pencil } from "lucide-react"
import type { Inspector } from "@/types/database"
import { normalizeInspectorData } from "@/lib/inspector-helpers"

interface InspectorListProps {
    items: Inspector[]
}

/** 点検者の一覧。★消すのは編集の画面のいちばん下（delete-section.tsx） */
export default function InspectorList({ items }: InspectorListProps) {
    return (
        <div className="space-y-4">
            {items.map((inspector) => {
                // ★形が欠けた行でも一覧を出す（補完は normalizeInspectorData 1 本）。
                const data = normalizeInspectorData(inspector.inspector_data)
                // 表示名: label → name → 「（無題）」
                const displayName = inspector.label?.trim() || data.name?.trim() || "（無題）"
                return (
                    <div
                        key={inspector.id}
                        className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:shadow-md transition-shadow"
                    >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                            <div className="min-w-0 sm:flex-1">
                                <h2 className="text-lg font-bold text-slate-900 truncate flex items-center gap-2">
                                    <User className="w-4 h-4 text-brand-600 shrink-0" />
                                    {displayName}
                                </h2>
                                <div className="mt-1.5 space-y-1 text-sm text-slate-500">
                                    {data.company && (
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <Building className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{data.company}</span>
                                        </div>
                                    )}
                                    {data.phone && (
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <Phone className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{data.phone}</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="shrink-0 w-full sm:w-auto">
                                <Link
                                    href={`/inspectors/${inspector.id}/edit`}
                                    className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap sm:w-auto"
                                >
                                    <Pencil className="w-4 h-4" />
                                    編集
                                </Link>
                            </div>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}
