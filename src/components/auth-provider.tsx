"use client"

import { createContext, useContext, useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import type { User } from "@supabase/supabase-js"

const AuthContext = createContext<{
    user: User | null
    /**
     * 利用者の ID。★圏外でも分かる（user は、圏外でログインの印の期限が切れていると null になる）。
     * 端末に残す控え・写真の持ち主に使う（src/lib/draft-rules.ts）
     */
    ownerId: string | null
    loading: boolean
}>({
    user: null,
    ownerId: null,
    loading: true,
})

export function AuthProvider({
    children,
    initialUser,
}: {
    children: React.ReactNode
    initialUser: User | null
}) {
    const [user, setUser] = useState<User | null>(initialUser)
    const [ownerId, setOwnerId] = useState<string | null>(initialUser?.id ?? null)
    const [loading, setLoading] = useState(!initialUser)

    useEffect(() => {
        try {
            const supabase = createClient()
            const {
                data: { subscription },
            } = supabase.auth.onAuthStateChange((event, session) => {
                setUser(session?.user ?? null)
                if (session?.user) setOwnerId(session.user.id)
                else if (event === "SIGNED_OUT") setOwnerId(null)
                setLoading(false)
            })

            return () => subscription.unsubscribe()
        } catch {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- Supabase の初期化に失敗したときだけ、読み込み中を解く（外の失敗を画面へ伝える）
            setLoading(false)
        }
    }, [])

    return (
        <AuthContext.Provider value={{ user, ownerId, loading }}>
            {children}
        </AuthContext.Provider>
    )
}

export const useAuth = () => useContext(AuthContext)
