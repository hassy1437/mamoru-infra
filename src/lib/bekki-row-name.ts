/**
 * 点検票の行の名前を「どこの」と「なに」に分ける（2026-12-26・スマホで長い名前を読めるように）。
 *   「加圧送水装置 / 起動装置 / 直接操作部 / 外形」 → 前置き「加圧送水装置 / 起動装置 / 直接操作部」・名前「外形」
 *
 * ★見せ方だけに使う。名前の文字は 1 つも変えない・省かない（※も残す）。保存・PDF・候補の引き当ては、元の行の名前のまま。
 * ★区切りは様式で 3 通りある: 「 / 」（多くの様式）・「：」（第15・第16）・空白（第12・第19・第21・第22）
 */
const SEPARATORS = [" / ", "：", " "] as const

export function splitRowName(label: string): { path: string; name: string } {
    for (const sep of SEPARATORS) {
        const at = label.lastIndexOf(sep)
        if (at > 0 && at + sep.length < label.length) return { path: label.slice(0, at), name: label.slice(at + sep.length) }
    }
    return { path: "", name: label }
}

/**
 * 1 枚の中で見分けられる、短い名前（labels と同じ並び）。★「外形」のように同じ名前の行があるときだけ、どこのかを足す。
 *   「外形」「本体容器の外形」。それでも同じなら、元の行の名前のまま
 */
export function distinctRowNames(labels: readonly string[]): string[] {
    const rows = labels.map((label) => ({ label, ...splitRowName(label) }))
    const short = rows.map(({ name }) => name)
    const placed = rows.map(({ path, name }) => (path ? `${path.split(" / ").at(-1)}の${name}` : name))
    const once = (names: readonly string[], i: number) => names.indexOf(names[i]) === names.lastIndexOf(names[i])
    return rows.map(({ label }, i) => (once(short, i) ? short[i] : once(placed, i) ? placed[i] : label))
}
