/** 点検票の保存の結果の文（src/hooks/use-form-draft.ts を使う点検票で同じ）。★スマホの幅の狭い帯に出すので短く・途中で切れても困らないように、大事なほうを先に */
export const SAVED_ON_DEVICE_SHORT = "まだ送れていません（端末に保存）"

/** まだ送れていない控えから戻したとき */
export const RESTORED_FROM_DEVICE = "端末に残っていた分を戻しました"

/** 届かず、端末にも残せなかったとき */
export const NOT_SAVED_ANYWHERE =
    "電波が無く、この端末にも保存できませんでした。この画面を開いたまま、電波の届く所で「保存」を押してください。"

/** 開いたあとに、ほかの人が保存していて、どちらを残すか選んでもらっている間 */
export const CHOOSE_FIRST = "まだ送れていません"

/** 送り直して、サーバーに入ったとき */
export const SENT_LATER = "まだ送れていなかった分を送りました"

/** 「ほかの人の分を残す」で、端末の控えを替えられなかったとき */
export const NOT_SWAPPED = "ほかの人の分にできませんでした。もう一度押してください。"
