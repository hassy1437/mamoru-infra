/**
 * 同じ点検票の送信を 1 本ずつにする（src/lib/draft-saver.ts）。
 * ★待っているのは 1 つだけ。待っている間にもっと新しい保存が来たら、新しいほうだけを送る（結果は、どちらにも返す）
 */
type Work<T> = () => Promise<T>
type Waiting = { work: Work<unknown>; done: Promise<unknown>; settle: (result: unknown) => void }

const lanes = new Map<string, { waiting: Waiting | null }>()

export const isSending = (key: string): boolean => lanes.has(key)
/** どれか 1 つでも送っているか */
export const isSendingAny = (): boolean => lanes.size > 0

export function inTurn<T>(key: string, work: Work<T>): Promise<T> {
    const lane = lanes.get(key)
    if (!lane) {
        lanes.set(key, { waiting: null })
        const running = work()
        const next = () => {
            const waiting = lanes.get(key)?.waiting
            lanes.delete(key)
            if (waiting) waiting.settle(inTurn(key, waiting.work))
        }
        running.then(next, next)
        return running
    }
    if (lane.waiting) {
        lane.waiting.work = work
    } else {
        let settle: Waiting["settle"] = () => {}
        const done = new Promise<unknown>((resolve) => { settle = resolve })
        lane.waiting = { work, done, settle }
    }
    return lane.waiting.done as Promise<T>
}
