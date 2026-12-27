import { toTime } from "@/lib/draft-rules"

/**
 * このタブで最後にサーバーへ保存した、点検票の中身（控えの名前ごと）。
 *
 * ★ブラウザの「戻る」では、保存する前に読んだ画面がそのまま出る（Next の画面の覚え）。
 *   端末の控えが先に消えていても、古い中身を出して上書きしないように覚えておく（src/hooks/use-form-draft.ts）。
 *   一覧の「未入力」も、これと端末の控えを重ねて出す（src/lib/form-status.ts）
 * ★タブの中だけ（読み込み直せば消える。そのときは画面もサーバーから取り直す）。ログアウトで消す
 */
export type SavedState = { payload: unknown; updatedAt: string }

const saved = new Map<string, SavedState>()
const listeners = new Set<() => void>()

export const lastSavedOf = (key: string): SavedState | null => saved.get(key) ?? null
export const allLastSaved = (): [key: string, state: SavedState][] => [...saved]

export function rememberSaved(key: string, state: SavedState): void {
    // ★古い送信があとから届くことがあるので、新しいほうを残す
    if (toTime(saved.get(key)?.updatedAt) < toTime(state.updatedAt)) saved.set(key, state)
    formsChanged()
}

export const forgetSaved = (): void => saved.clear()

/** 保存・控えが変わったことを、開いている一覧へ知らせる。★「戻る」のあとに、前の画面の保存が終わることがある */
export const formsChanged = (): void => listeners.forEach((listener) => listener())

export function onFormsChanged(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}
