// ログアウトが「この端末だけ」になっているかを検査する（#4・2026-10-06）。
//
// ■ なぜ要るか
//   supabase.auth.signOut() の既定は global（同じ口座の全セッションを切る）。点検アプリとマッチング側は
//   同じ Supabase の口座なので、片方でログアウトすると、もう片方まで切れていた（2026-10-05 の通し確認）。
//   ★画面には何も起きず、別の画面で突然ログインし直しになるだけなので、元に戻っても気付きにくい。
//
// ■ 見るもの（2026-12-25 に、ログアウトを src/lib/end-session.ts の 1 か所にまとめた）
//   ・end-session.ts が scope: "local" で切る
//   ・サーバーに届かないときは leaveSignedOut で移る（遅れて書き直されたログインの印も消す）
//   ・ログアウトのボタンと招待の画面が、signOut を直接呼ばず、同じ流れ（logout-flow）を使う
//
// 使い方: node scripts/check-logout-scope.mjs [--self-test]
import fs from "fs"
import path from "path"

const CORE = "src/lib/end-session.ts"
const FLOW = "src/components/logout-flow.tsx"
const USERS = ["src/components/logout-button.tsx", "src/components/invite-accept.tsx"]
const LOCAL = 'signOut({ scope: "local" })'

const judge = (files) => {
    const problems = []
    if (!files[CORE].includes(LOCAL)) problems.push(`${CORE}: ログアウトが scope: "local" でない`)
    if (!/endSession\(/.test(files[FLOW])) problems.push(`${FLOW}: ログアウトが ${CORE} を通っていない`)
    if (!/leaveSignedOut\(/.test(files[FLOW])) problems.push(`${FLOW}: サーバーに届かないときに、${CORE} の leaveSignedOut で移っていない`)
    for (const f of USERS) if (!/useLogoutFlow\(/.test(files[f])) problems.push(`${f}: ログアウトが ${FLOW} を通っていない`)
    for (const f of [CORE, FLOW, ...USERS]) {
        if (/signOut\(\s*\)/.test(files[f])) problems.push(`${f}: 範囲を指定しない signOut()（既定は global）がある`)
    }
    return problems
}
const files = Object.fromEntries([CORE, FLOW, ...USERS].map((f) => [f, fs.readFileSync(path.join(process.cwd(), f), "utf8")]))

if (process.argv.includes("--self-test")) {
    if (judge(files).length) {
        console.log("自己診断: 現状が既にNG（陰性対照が成立しない）")
        process.exit(1)
    }
    const broken = [
        ["既定（global）に戻す", { ...files, [CORE]: files[CORE].replace(LOCAL, "signOut()") }],
        ["サーバーに届かないときに、ただ移るだけにする", { ...files, [FLOW]: files[FLOW].replace(/leaveSignedOut\(/g, "window.location.replace(") }],
        ...USERS.map((f) => [`${f} で直接 signOut する`, { ...files, [f]: files[f].replace(/useLogoutFlow\(/g, "signOut()(") }]),
    ]
    for (const [name, changed] of broken) {
        if (!judge(changed).length) {
            console.log(`自己診断: 「${name}」を検出できない`)
            process.exit(1)
        }
    }
    console.log("  陰性対照: ログアウトはこの端末だけ")
    for (const [name] of broken) console.log(`  陽性対照: ${name} → 検出`)
    console.log("SELF_TEST_OK")
    process.exit(0)
}
const problems = judge(files)
console.log("ログアウトの範囲を検査")
if (problems.length) {
    console.log("★NG:")
    for (const p of problems) console.log("   ", p)
    process.exit(1)
}
console.log("LOGOUT_SCOPE_OK")
