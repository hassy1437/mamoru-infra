import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import { PAGE_OWNER_HEADER } from "@/lib/page-owner"
import { updateSession } from "./middleware"

const USER = "44444444-4444-4444-8444-444444444444"

/** ログインしている人の要求。Supabase は偽物（ログインの確かめに、いつも USER と答える） */
function signedIn(path: string) {
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
    const exp = Math.floor(Date.now() / 1000) + 3600
    const session = {
        access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER, exp })}.x`,
        refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
        user: { id: USER, email: "a@example.test" },
    }
    return new NextRequest(`https://app.example.test${path}`, { headers: { cookie: `sb-127-auth-token=base64-${b64(session)}` } })
}

/** 画面を作る側へ渡す要求のヘッダー（Next.js が応答に書く一覧） */
const passedOn = (response: Response) => (response.headers.get("x-middleware-override-headers") ?? "").split(",")

describe("端末に残す写しと、だれの画面か", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:1")
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "dummy")
        vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: USER, aud: "authenticated", email: "a@example.test" })))
    })
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
    })

    it("「オフラインです」の画面は、ログインしていても、ログインの印を渡さずに作る（写しがログアウトのあとも残るため）", async () => {
        const response = await updateSession(signedIn("/offline"))
        expect(passedOn(response)).not.toContain("cookie")
        expect(response.headers.get("x-middleware-override-headers")).not.toBeNull()
        expect(response.headers.get(PAGE_OWNER_HEADER)).toBeNull()
    })

    it("ほかの画面は、ログインの印を渡し、だれの画面かを付ける", async () => {
        const response = await updateSession(signedIn("/tool"))
        expect(passedOn(response)).toContain("cookie")
        expect(response.headers.get(PAGE_OWNER_HEADER)).toBe(USER)
    })
})
