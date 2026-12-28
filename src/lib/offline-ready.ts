import { COPY_MAX_AGE_MS } from "@/lib/draft-rules"
import { keepResending } from "@/lib/resend"
import { isSendingAny } from "@/lib/send-lane"

/**
 * 点検票の一覧を開いたら、その点検の点検票を 1 枚ずつ端末に入れておく（2026-12-27）。
 * ★以前は、一度も開いていない点検票は圏外で開けなかった。一覧だけ見て地下へ行くと、そこで止まっていた
 *
 *   ・入れるのは public/sw.js。ここは、頼む順番・やめるとき・やり直すとき・一覧に出す文を決める
 *   ・点検票へ移っても続ける（一覧を開いてすぐ 1 枚目に入る人が多い）。ログアウトでやめる
 */
export type FormToKeep = {
    path: string
    /** 一覧が知っている中身の版。同じ版の写しがあれば、取りに行かない */
    version: string
}
/** ready … 新しい写しがある／old … 開けるが、少し前の中身／none … 圏外では開けない */
export type KeptState = "ready" | "old" | "none"
type KeepAnswer = { state: KeptState; why?: "unreachable" | "refused" | "signed-out" | "stopped" }

export type Readiness = {
    /** null … まだ分からない・この端末では使えない（何も出さない） */
    states: ReadonlyMap<string, KeptState> | null
    busy: boolean
    /** 最後まで頼めたか。false … 途中で届かなくなった（電波のよい所で続きをする） */
    reached: boolean
}

const UNKNOWN: Readiness = { states: null, busy: false, reached: false }
/** ★これだけ待っても「いる」と返らなければ、前の版の部品が動いている（入れ替わったら、やり直す） */
const HERE_MS = 2_000
/** 答えを待つ上限。sw.js の待つ上限（画面 20 秒＋部品 20 秒）より長く */
const ANSWER_MS = 50_000
/** 「次へ」を出すまでに待つ上限 */
const CAN_OPEN_MS = 3_000
/** 写しを端末に入れた時刻（public/sw.js の KEPT_AT_HEADER） */
const KEPT_AT_HEADER = "x-kept-at"
/** 一覧を出したままのとき、写しが古くなっていないかを見直す間隔 */
const LOOK_AGAIN_MS = 60 * 60 * 1000
const SENDING_CHECK_MS = 500

let current = UNKNOWN
let job: { key: string; run: () => Promise<void>; stop: () => void } | null = null
const listeners = new Set<() => void>()

export const getReadiness = (): Readiness => current
export const noReadiness = (): Readiness => UNKNOWN
export function onReadinessChanged(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}
function show(next: Readiness) {
    current = next
    listeners.forEach((listener) => listener())
}

const allReady = ({ states }: Readiness) => states !== null && [...states.values()].every((s) => s === "ready")
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function ask<T>(worker: ServiceWorker, message: object): Promise<T | null> {
    return new Promise((resolve) => {
        const channel = new MessageChannel()
        const finish = (answer: T | null) => { clearTimeout(timer); channel.port1.close(); resolve(answer) }
        let timer = setTimeout(() => finish(null), HERE_MS)
        channel.port1.onmessage = (event: MessageEvent<T | "here">) => {
            if (event.data !== "here") return finish(event.data)
            clearTimeout(timer)
            timer = setTimeout(() => finish(null), ANSWER_MS)
        }
        worker.postMessage(message, [channel.port2])
    })
}

/**
 * その点検票が、いま圏外でも開けるか（分からなければ false）。
 * ★上の current は使わない。圏外でリンクを押すと画面ごと開き直すので、一覧で調べた結果は次の点検票に残っていない
 */
export async function canOpenOffline(path: string): Promise<boolean> {
    // ★ready は、部品が無い端末では返ってこない
    const worker = typeof navigator === "undefined" ? null : navigator.serviceWorker?.controller
    if (!worker) return false
    const form: FormToKeep = { path, version: "" }
    const found = await Promise.race([ask<KeptState[]>(worker, { type: "look-forms", forms: [form] }).catch(() => null), wait(CAN_OPEN_MS)])
    return Array.isArray(found) && found[0] !== "none"
}

/** 点検票の一覧の写しが、端末にあるか。★一覧を通らずに点検票を開いたときは無い */
export async function hasListCopy(path: string): Promise<boolean> {
    try {
        const kept = await caches.match(path, { ignoreVary: true })
        return !!kept && Math.abs(Date.now() - Number(kept.headers.get(KEPT_AT_HEADER) ?? 0)) < COPY_MAX_AGE_MS
    } catch {
        return false
    }
}

/** @param forms 入れたい順（まだ書いていないものから） */
export function prepareForms(forms: readonly FormToKeep[]): void {
    const key = forms.map((f) => `${f.path} ${f.version}`).sort().join("\n")
    if (job?.key === key) {
        void job.run()
        return
    }
    stopPreparing()
    if (forms.length > 0 && typeof navigator !== "undefined" && navigator.serviceWorker) job = start(key, forms)
}

/** やめる。★取っている途中の通信も切る（ログアウトのあとに、前の人の画面を取りに行かない） */
export function stopPreparing(): void {
    if (!job) return
    job.stop()
    job = null
    show(UNKNOWN)
}

function start(key: string, forms: readonly FormToKeep[]) {
    const workers = navigator.serviceWorker
    let stopped = false
    let running = false
    let again = false

    const run = async () => {
        if (stopped) return
        if (running) { again = true; return }
        running = true
        try {
            do {
                again = false
                await once()
            } while (again && !stopped)
        } catch {
            // 頼めない端末では、何も出さない
        } finally {
            running = false
        }
    }

    const once = async () => {
        const worker = (await workers.ready).active
        if (!worker || stopped) return
        const found = await ask<KeptState[]>(worker, { type: "look-forms", forms })
        if (stopped) return
        if (!found) return show(UNKNOWN)

        // ★やり直しのたびに「準備中」とちらつかせない。はじめてか、全部あったのに古くなったか、1 枚でも進んだときだけ出す
        let moving = current.states === null || allReady(current)
        const states = new Map(forms.map((f, i) => [f.path, found[i]]))
        const tell = (busy: boolean, reached: boolean) => show({ states: new Map(states), busy, reached })
        const left = forms.filter((f) => states.get(f.path) !== "ready")
        tell(moving && left.length > 0 && navigator.onLine, left.length === 0)

        for (const form of left) {
            // ★弱い電波で、書いたものの送信と取り合わない
            while (isSendingAny()) {
                await wait(SENDING_CHECK_MS)
                if (stopped) return
            }
            const answer = navigator.onLine ? await ask<KeepAnswer>(worker, { type: "keep-form", form }) : null
            if (stopped) return
            if (answer) states.set(form.path, answer.state)
            if (answer?.why === "signed-out") return stopPreparing()
            if (!answer || answer.why === "unreachable" || answer.why === "stopped") return tell(false, false)
            // サーバーに断られた 1 枚のために、残りを止めない
            moving ||= !answer.why
            tell(moving, false)
        }
        tell(false, true)
    }

    const newWorker = () => void run()
    workers.addEventListener("controllerchange", newWorker)
    // ★一覧を開いたまま一晩おくと、写しは古くなって消える。画面に戻ったら、終わっていても見直す（全部新しければ、通信しない）。
    //   途中で止まっているときは、下の keepResending が続きをする
    const onBack = () => { if (document.visibilityState === "visible" && (allReady(current) || current.reached)) void run() }
    document.addEventListener("visibilitychange", onBack)
    // 画面を離れないまま長くおいたときのため
    const lookAgain = setInterval(onBack, LOOK_AGAIN_MS)
    const stopRetrying = keepResending({
        waiting: () => !running && !allReady(current) && !current.reached,
        resend: () => run(),
    })
    void run()

    return {
        key,
        run,
        stop: () => {
            stopped = true
            stopRetrying()
            workers.removeEventListener("controllerchange", newWorker)
            document.removeEventListener("visibilitychange", onBack)
            clearInterval(lookAgain)
            workers.controller?.postMessage({ type: "stop-forms" })
        },
    }
}

/** この一覧の点検票の状態だけを返す。★別の点検の一覧へ移った直後に、前の点検の「全部、書けます」を出さない */
export const readinessOf = (now: Readiness, paths: readonly string[]): Readiness =>
    paths.every((path) => now.states?.has(path)) ? now : UNKNOWN

/** 一覧に出す 1 行。null … 出さない */
export type ReadyLine = { tone: "ready" | "busy" | "notice"; text: string; more?: string }

export function readyLine({ states, busy, reached }: Readiness, online: boolean): ReadyLine | null {
    if (!states || states.size === 0) return null
    const all = [...states.values()]
    const ready = all.filter((s) => s === "ready").length
    if (ready === all.length) return { tone: "ready", text: "点検票は全部、", more: "圏外でも書けます" }
    if (busy) return { tone: "busy", text: "圏外でも書けるように", more: `準備中（${ready + 1}／${all.length}）` }
    // ★「まだ途中」「開けないものがある」とだけ言うと、いつまで待つのか、何が書けるのかが分からず、あきらめてしまう。書ける数と、どうすればよいかを言う
    const open = all.filter((s) => s !== "none").length
    if (open === all.length) return { tone: "ready", text: "点検票は、圏外でも書けます。", more: "少し前の中身のものがあります。" }
    if (online && !reached) return { tone: "notice", text: `圏外で書けるのは、まだ ${open} 枚です。`, more: "電波の良い所で、お待ちください。" }
    return open > 0
        ? { tone: "notice", text: `圏外で書けるのは、${open} 枚だけです。`, more: "ほかは、電波の届く所で開けます。" }
        : { tone: "notice", text: "圏外では、点検票を開けません。", more: "電波の届く所で開けます。" }
}

/** その行に「圏外では開けません」と出すか。★準備している間は出さない（すぐ変わる札で慌てさせない） */
export const cannotOpenOffline = ({ states, busy }: Readiness, path: string): boolean => !busy && states?.get(path) === "none"

/** その行に「圏外でも書けます」と出すか。★開けない点検票があるときだけ（どれなら書けるかが、すぐ分かるように） */
export const canWriteOffline = ({ states, busy }: Readiness, path: string): boolean =>
    !busy && !!states?.has(path) && states.get(path) !== "none" && [...states.values()].includes("none")
