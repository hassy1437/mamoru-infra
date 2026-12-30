import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import FireDepartmentNotificationBekki13Form from "@/components/fire-department-notification-bekki13-form"
import { hasItiranInputStep, type ItiranInputStepId } from "@/lib/itiran-input-flow"
import ItiranFormNav, { ItiranFormNavBottom, nextFormOf } from "@/components/itiran-form-nav"
import FormNotInReport from "@/components/form-not-in-report"
import { equipmentNames } from "@/lib/soukatsu-equipment"
import { bekkiInspectorInitial } from "@/lib/inspector-helpers"
import { bekkiWitnessFromSoukatsu } from "@/lib/bekki-witness"


const CURRENT_STEP_ID: ItiranInputStepId = "fire-department-notification"

export default async function FireDepartmentNotificationBekki13Page({
    params,
}: {
    params: Promise<{ id: string; itiranId: string }>
}) {
    const { id, itiranId } = await params
    const supabase = await createClient()

    const { data: soukatsu } = await supabase
        .from("inspection_soukatsu")
        .select("id, property_id, building_name, building_address, notifier_name, inspection_date, inspection_period_start, inspection_period_end, inspection_type, equipment_results")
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
            .select("fire_manager_name")
            .eq("id", soukatsu.property_id)
            .single()
        : { data: null as { fire_manager_name: string | null } | null }

    const equipmentTypes = equipmentNames(soukatsu.equipment_results)
    if (!hasItiranInputStep(CURRENT_STEP_ID, equipmentTypes)) {
        return <FormNotInReport soukatsuId={id} itiranId={itiranId} stepId={CURRENT_STEP_ID} />
    }


    const { data: saved } = await supabase
        .from("inspection_fire_department_notification_bekki13")
        .select("payload, updated_at")
        .eq("itiran_id", itiranId)
        .maybeSingle()

    const inspector = bekkiInspectorInitial(itiran?.inspector1)

    return (
        <main className="min-h-screen bg-canvas py-4 md:py-8">
            <div className="max-w-6xl mx-auto px-4">
                <ItiranFormNav
                    brief
                    soukatsuId={id}
                    itiranId={itiranId}
                    currentStepId={CURRENT_STEP_ID}
                    equipmentTypes={equipmentTypes}
                />

                <FireDepartmentNotificationBekki13Form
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
                        inspection_type: soukatsu.inspection_type,
                    }}
                    soukatsuId={id}
                    itiranId={itiranId}
                    propertyId={soukatsu.property_id}
                    savedPayload={(saved?.payload as Record<string, unknown> | null) ?? null}
                    savedUpdatedAt={saved?.updated_at ?? null}
                    next={nextFormOf(id, itiranId, CURRENT_STEP_ID, equipmentTypes)}
                />
                {/* いちばん下にも「次へ」（録音 102） */}
                <ItiranFormNavBottom
                    brief
                    soukatsuId={id}
                    itiranId={itiranId}
                    currentStepId={CURRENT_STEP_ID}
                    equipmentTypes={equipmentTypes}
                />
            </div>
        </main>
    )
}
