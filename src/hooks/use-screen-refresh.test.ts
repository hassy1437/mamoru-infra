import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const hook = read("src/hooks/use-screen-refresh.ts")

describe("読み直している間に、ほかの画面へ移る", () => {
    it("リンクは、少し待っても移らなければ画面ごと移る", () => {
        expect(hook).toContain("if (href) leave(() => window.location.assign(href))")
        expect(hook).toMatch(/timer = setTimeout\(\(\) => \{\s*go\(\)\s*if \(cutsOnLeave\(\)\) timer = setTimeout\(go, LEAVE_AGAIN_MS\)\s*\}, LEAVE_WAIT_MS\)/)
        expect(Number(hook.match(/LEAVE_WAIT_MS = (\d+)/)?.[1])).toBeLessThanOrEqual(2000)
    })

    it("「戻る」は、少し待って開き直す（アドレスだけ先に変わっている）", () => {
        expect(hook).toContain('window.addEventListener("popstate", onBack)')
        expect(hook).toContain("const onBack = () => leave(() => window.location.reload())")
    })

    it("読み直しが終われば、画面ごとは移らない（そのまま移る）。移ったあとは、残りの時計を止める", () => {
        expect(hook).toContain("const stay = () => clearTimeout(timer)")
        expect(hook).toMatch(/return \(\) => \{\s*stay\(\)/)
        expect(hook).toContain('window.addEventListener("pagehide", stay)')
    })

    it("新しいタブ・ダウンロード・同じ画面の中のリンクでは、移らない", () => {
        expect(hook).toContain('linkLeavesPage(event, { href, target, download: link.hasAttribute("download") }')
    })

    it("自動で読み直す画面は、移り始めたら読み直さない", () => {
        expect(hook).toContain("if (performance.now() - leftAt.current > LEAVING_MS) refresh()")
        expect(hook).toContain("if (leavingTo(event)) leaves()")
        expect(hook).toContain('window.addEventListener("popstate", leaves)')
        expect(read("src/components/itiran-progress.tsx")).toContain("useAfterSending(useScreenRefresh().refreshUnlessLeaving)")
        expect(read("src/components/output-freshness.tsx")).toMatch(/tried\.current = behind\s*refreshUnlessLeaving\(\)/)
    })
})
