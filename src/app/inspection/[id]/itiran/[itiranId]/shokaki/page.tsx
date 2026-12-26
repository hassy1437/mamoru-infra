import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import ShokakiBekki1Form from "@/components/shokaki-bekki1-form"
import { hasItiranInputStep, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import ItiranFormNav, { ItiranFormNavBottom, forwardOf } from "@/components/itiran-form-nav"
import { bekkiInspectorInitial } from "@/lib/inspector-helpers"
import { bekkiWitnessFromSoukatsu } from "@/lib/bekki-witness"


const CURRENT_STEP_ID: ItiranInputStepId = "shokaki"

export default async function ShokakiBekki1Page({
    params,
}: {
    params: Promise<{ id: string; itiranId: string }>
}) {
    const { id, itiranId } = await params
    const supabase = await createClient()

    const { data: soukatsu } = await supabase
        .from("inspection_soukatsu")
        .select("id, property_id, building_name, building_address, notifier_name, inspection_date, inspection_period_start, inspection_period_end, equipment_results")
        .eq("id", id)
        .single()

    if (!soukatsu) return notFound()

    const { data: itiran } = await supabase
        .from("inspection_itiran")
        .select("inspector1")
        .eq("id", itiranId)
        .single()

    const { data: property } = soukatsu.property_id
        ? await supabase
            .from("properties")
            .select("equipment_types, fire_manager_name")
            .eq("id", soukatsu.property_id)
            .single()
        : { data: null as { equipment_types: unknown; fire_manager_name: string | null } | null }

    if (!hasItiranInputStep(CURRENT_STEP_ID, property?.equipment_types)) {
        return notFound()
    }


    const { data: saved } = await supabase
        .from("inspection_shokaki_bekki1")
        .select("payload, updated_at")
        .eq("itiran_id", itiranId)
        .maybeSingle()

    const inspector = bekkiInspectorInitial(itiran?.inspector1)

    const forward = forwardOf(id, itiranId, CURRENT_STEP_ID, property?.equipment_types)

    return (
        <main className="min-h-screen bg-canvas py-4 md:py-8">
            <div className="max-w-6xl mx-auto px-4">
                <ItiranFormNav
                    brief
                    soukatsuId={id}
                    itiranId={itiranId}
                    currentStepId={CURRENT_STEP_ID}
                    equipmentTypes={property?.equipment_types}
                />

                <ShokakiBekki1Form
                    initial={{
                        building_name: soukatsu.building_name,
                        building_address: soukatsu.building_address,
                        notifier_name: soukatsu.notifier_name,
                        fire_manager_name: property?.fire_manager_name ?? null,
                        ...inspector,
                        inspection_date: soukatsu.inspection_date,
                        inspection_period_start: soukatsu.inspection_period_start,
                        inspection_period_end: soukatsu.inspection_period_end,
                        // ★総括表の設備の行の立会者を引き継ぐ（2026-10-20・src/lib/bekki-witness.ts）
                        witness: bekkiWitnessFromSoukatsu(soukatsu.equipment_results, CURRENT_STEP_ID),
                    }}
                    soukatsuId={id}
                    itiranId={itiranId}
                    propertyId={soukatsu.property_id}
                    savedPayload={(saved?.payload as Record<string, unknown> | null) ?? null}
                    savedUpdatedAt={saved?.updated_at ?? null}
                    // 知らせの中では「（別記様式2）を入力」を省く（字が大きく、途中で折れて読みにくい）
                    next={{ href: forward.forwardHref, label: forward.forwardLabel.replace(/（別記様式[^）]*）を入力$/, "") }}
                />
                {/* いちばん下にも「次へ」（録音 102） */}
                <ItiranFormNavBottom
                    brief
                    soukatsuId={id}
                    itiranId={itiranId}
                    currentStepId={CURRENT_STEP_ID}
                    equipmentTypes={property?.equipment_types}
                />
            </div>
        </main>
    )
}
