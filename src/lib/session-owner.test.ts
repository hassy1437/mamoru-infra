import { describe, expect, it } from "vitest"
import { sessionOwnerId } from "@/lib/session-owner"

const session = { access_token: "x", expires_at: 1, user: { id: "me", user_metadata: { name: "見本 太郎" } } }
const encoded = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`

describe("ログインの印から利用者の ID を読む", () => {
    it("今の形（base64）・以前の形（そのまま）", () => {
        expect(sessionOwnerId(`a=1; sb-abc-auth-token=${encoded}; b=2`)).toBe("me")
        expect(sessionOwnerId(`sb-abc-auth-token=${encodeURIComponent(JSON.stringify(session))}`)).toBe("me")
    })
    it("分かれているとき（順番どおりでなくても・10 個を超えても）", () => {
        const size = Math.ceil(encoded.length / 12)
        const parts = Array.from({ length: 12 }, (_, i) => `sb-abc-auth-token.${i}=${encoded.slice(i * size, (i + 1) * size)}`)
        expect(sessionOwnerId(parts.sort().join("; "))).toBe("me")
    })
    it("無い・読めない・ほかのクッキーは null", () => {
        for (const c of ["", "a=1", "sb-abc-auth-token=base64-!!!", "sb-abc-auth-token=null", `sb-abc-auth-token-code-verifier=${encoded}`, `x-sb-abc-auth-token=${encoded}`]) expect(sessionOwnerId(c), c).toBeNull()
    })
})
