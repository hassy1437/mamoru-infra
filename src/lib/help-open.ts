/**
 * 「困ったとき」の窓を開く。窓は 1 つだけ（src/components/help-chat.tsx）で、開くボタンは上の帯と圏外の帯の 2 か所にある。
 * ★窓を圏外の帯の中に作らない。電波が戻ると帯が消えて、読んでいる途中で閉じてしまう
 */
let openWindow: (() => void) | null = null

export const askHelp = (): void => openWindow?.()

export function onHelpAsked(open: () => void): () => void {
    openWindow = open
    return () => { if (openWindow === open) openWindow = null }
}
