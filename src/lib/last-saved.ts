/**
 * このタブで最後にサーバーへ保存した、点検票の中身（控えの名前ごと）。
 *
 * ★ブラウザの「戻る」では、保存する前に読んだ画面がそのまま出る（Next の画面の覚え）。
 *   端末の控えが先に消えていても、古い中身を出して上書きしないように覚えておく（src/hooks/use-form-draft.ts）。
 * ★タブの中だけ（読み込み直せば消える。そのときは画面もサーバーから取り直す）。ログアウトで消す
 */
export type SavedState = { payload: unknown; updatedAt: string }

const saved = new Map<string, SavedState>()

export const lastSavedOf = (key: string): SavedState | null => saved.get(key) ?? null

export function rememberSaved(key: string, state: SavedState): void {
    // ★古い送信があとから届くことがあるので、新しいほうを残す
    if ((saved.get(key)?.updatedAt ?? "") < state.updatedAt) saved.set(key, state)
}

export const forgetSaved = (): void => saved.clear()
