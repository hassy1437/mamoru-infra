import { getAuthenticatedClient } from "@/lib/supabase/auth-server"
import { notFound } from "next/navigation"
import Link from "next/link"
import { DeleteFromLedger } from "@/components/delete-section"
import InspectorMasterForm from "@/components/inspector-master-form"
import { normalizeInspectorData } from "@/lib/inspector-helpers"
import type { Inspector } from "@/types/database"

export default async function EditInspectorPage({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    const { supabase } = await getAuthenticatedClient()
    const { id } = await params

    const { data: inspector } = await supabase
        .from("inspectors")
        .select("*")
        .eq("id", id)
        .single()

    if (!inspector) {
        return notFound()
    }

    return (
        <main className="min-h-screen bg-canvas py-4 md:py-10">
            <div className="container mx-auto px-4">
                <div className="mb-6 max-w-4xl mx-auto">
                    <Link href="/inspectors" className="text-sm text-brand-600 hover:underline inline-flex min-h-11 items-center">
                        ← 点検者マスタに戻る
                    </Link>
                    <h1 className="text-2xl font-bold text-slate-900 mt-2">点検者の編集</h1>
                    <p className="lead-note mt-0.5">
                        登録済みの点検者情報を編集して更新できます。
                    </p>
                </div>
                <InspectorMasterForm inspector={inspector as Inspector} />
                <DeleteFromLedger table="inspectors" id={id} name={(inspector as Inspector).label?.trim() || normalizeInspectorData((inspector as Inspector).inspector_data).name?.trim() || "（無題）"} backTo="/inspectors" />
            </div>
        </main>
    )
}
