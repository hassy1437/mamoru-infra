/**
 * 送れなかった分を、触らなくても送り直す（2026-12-27）。
 * ★以前は中身が変わったときだけ送っていたので、地下で書いて上がっても、次に触るまで送られなかった
 */

/** 電波が戻った知らせの直後は、まだつながらないことがある */
const AGAIN_MS = 3_000
/** ★端末が「電波あり」と答えたままつながらないことがあり、そのときは戻った知らせも来ない。画面が出ている間は、間をおいて試す */
const EVERY_MS = 30_000
/** サーバーに続けて断られたら、この回数で本人に知らせる（ログインが切れているなど、待っても送れないとき） */
const TELL_AFTER = 3

type Resend = {
    /** 送り直すものがあるか */
    waiting: () => boolean
    /** 送り直す。quiet … 失敗しても画面に出さない／back … 電波が戻った・画面に戻った（false … 間をおいて試す）。サーバーに断られたら false */
    resend: (quiet: boolean, back: boolean) => Promise<unknown>
}

/** @returns やめる */
export function keepResending({ waiting, resend }: Resend): () => void {
    let refused = 0
    let again: ReturnType<typeof setTimeout> | undefined
    const attempt = async (back: boolean) => {
        if (document.visibilityState !== "visible" || !navigator.onLine || !waiting()) return
        const result = await resend(refused + 1 !== TELL_AFTER, back)
        refused = result === false ? refused + 1 : 0
    }
    const onBack = () => {
        void attempt(true)
        clearTimeout(again)
        again = setTimeout(attempt, AGAIN_MS, true)
    }
    const every = setInterval(attempt, EVERY_MS, false)
    window.addEventListener("online", onBack)
    document.addEventListener("visibilitychange", onBack)
    return () => {
        clearInterval(every)
        clearTimeout(again)
        window.removeEventListener("online", onBack)
        document.removeEventListener("visibilitychange", onBack)
    }
}
