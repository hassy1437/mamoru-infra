/** 重ねて書けなかったとき（ほかの人が続けて保存している）の文 */
export const WRITE_AGAIN_MESSAGE = "ほかの人も保存しています。もう一度、保存を押してください。"

const TRIES = 3

/**
 * いまの中身を読んで、その上に重ねて書く（2026-12-30）。
 * ★読んでから書くまでの間に、点検票の一覧の「設備を足す・外す」などで変わっていたら、読み直してもう一度書く（ほかで足した分を消さない）
 * @param write … 読んだときの保存の時刻（updated_at）のままなら書く。書けた行の数を返す
 */
export async function writeOnLatest<T>(read: () => Promise<T>, write: (latest: T) => Promise<number>): Promise<void> {
    for (let i = 0; i < TRIES; i++) if ((await write(await read())) > 0) return
    throw new Error(WRITE_AGAIN_MESSAGE)
}

/** この画面で足した・外した分だけを、いまの設備に重ねる（ほかで足した分を消さない） */
export function mergeEquipmentTypes(opened: readonly string[], chosen: readonly string[], latest: readonly string[]): string[] {
    const removed = opened.filter((name) => !chosen.includes(name))
    const kept = latest.filter((name) => !removed.includes(name))
    return [...kept, ...chosen.filter((name) => !opened.includes(name) && !kept.includes(name))]
}
