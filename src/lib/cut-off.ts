/**
 * 待つ長さを決めて、過ぎたら切り上げる（2026-12-29）。
 * ★弱い電波では、エラーにもならずに、いつまでも返事が来ないことがある（「納品を記録中...」のまま動かなかった）。
 */
export class TimedOut extends Error {
    constructor() {
        super("TIMED_OUT")
        this.name = "TimedOut"
    }
}

/** ms を過ぎたら TimedOut を投げる。run には、切り上げたことを伝える signal を渡す */
export function cutOff<T>(ms: number, run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(new TimedOut())
            controller.abort()
        }, ms)
    })
    return Promise.race([(async () => run(controller.signal))(), late]).finally(() => clearTimeout(timer))
}

/** 「何も届かないまま」の見張り */
export type SilenceWatch = {
    signal: AbortSignal
    /** 何か届いた（時計を戻す） */
    heard: () => void
    stop: () => void
}

/**
 * どこからも何も届かないまま ms を過ぎたら、signal で知らせる。
 * ★PDF は全部を同時に取りに行く。1 枚ごとの長さで切ると、遅い回線では、届き続けているのに切ってしまう
 */
export function watchSilence(ms: number): SilenceWatch {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const stop = () => clearTimeout(timer)
    const heard = () => {
        stop()
        if (!controller.signal.aborted) timer = setTimeout(() => controller.abort(), ms)
    }
    heard()
    return { signal: controller.signal, heard, stop }
}
