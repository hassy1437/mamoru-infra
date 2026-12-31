"use client"

import { DeleteSection } from "@/components/delete-section"
import { supabase } from "@/lib/supabase"

/** 物件を消す枠。物件の画面のいちばん下に置く（以前は一覧のカードにあった） */
export default function DeleteProperty({ propertyId, propertyName, fromActiveMatch }: {
    propertyId: string
    propertyName: string
    /**
     * 成約から作った物件か（取り消された成約は除く・src/lib/match-withdrawn.ts）。★true なら削除ボタンを出さない（2026-10-08）。
     *   納品ボタンは物件に残る成約の結び付き（source_match_id）で出す（output/page.tsx）。物件を消すと総括表から
     *   物件へのひもづけが外れて納品できなくなり、作り直しても結び付きは戻らない（成約したときにしか作られない）。
     *   取り消された成約（withdrawn_at あり）はもともと納品できないので、消してよい。
     */
    fromActiveMatch: boolean
}) {
    return (
        <DeleteSection
            title="この物件を削除"
            note="この物件の報告書（別記）も表示できなくなります。消防設備プロット図も消えます。"
            blocked={fromActiveMatch ? "成約から作った物件は削除できません（消すと報告書を納品できなくなります）" : null}
            // ★消すと総括表の property_id が NULL になり（ON DELETE SET NULL）、別記の入力ページは 404、
            //   一括 PDF からも別記が落ちる（総括表は残る）。★確認文で先に伝える（2026-09-23・総点検 B4）。
            confirmText={`「${propertyName || "この物件"}」を削除しますか？\nこの物件の報告書（別記）も表示できなくなります。消防設備プロット図（図の写真と設備の印）も消えます。\nこの操作は取り消せません。`}
            backTo="/properties"
            remove={async () => {
                // ★見取り図の写真を先に置き場から消す（表の行は物件から CASCADE で消えるが、置き場のファイルは SQL から消せない・
                //   地図などの改善 6）。★表がまだ無い（DB を当てる前）・読めないときは飛ばす
                const { data: plans } = await supabase.from("floor_plans").select("image_path").eq("property_id", propertyId)
                const paths = ((plans ?? []) as { image_path: string }[]).map((p) => p.image_path).filter(Boolean)
                if (paths.length) await supabase.storage.from("floor-plans").remove(paths)

                const { data, error } = await supabase
                    .from("properties")
                    .delete()
                    .eq("id", propertyId)
                    .select("id")
                return { error, count: data?.length ?? 0 }
            }}
        />
    )
}
