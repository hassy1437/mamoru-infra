/** 点検票の保存の結果の文（src/hooks/use-form-draft.ts を使う点検票で同じ）。★スマホの幅の狭い帯に出すので短く・途中で切れても困らないように、大事なほうを先に */
export const SAVED_ON_DEVICE_SHORT = "まだ送れていません（端末に保存）"

/** まだ送れていない控えから戻したとき */
export const RESTORED_FROM_DEVICE = "端末に残っていた分を戻しました"

/** 届かず、端末にも残せなかったとき（★iPhone の幅の帯で、2 行に入る長さ） */
export const NOT_SAVED_ANYWHERE = "保存できませんでした。閉じずに、電波の届く所で「保存」を押してください。"

/** 失敗したとき、下の帯のボタンの下に出す字（わけは、ボタンの上に出す） */
export const NOT_SAVED_SHORT = "まだ保存できていません"
export const NOT_SENT_SHORT = "まだ送れていません"

/** 「確かめました」のあと、返事を待つ間 */
export const SAVING_NOW = "保存しています…"

/** 開いたあとに、ほかの人が保存していて、どちらを残すか選んでもらっている間 */
export const CHOOSE_FIRST = NOT_SENT_SHORT

/** 送り直して、サーバーに入ったとき */
export const SENT_LATER = "まだ送れていなかった分を送りました"
/** その知らせの名前（★開いている点検票と、まとめて送る所の両方から出るので、重ねない） */
export const SENT_TOAST = "sent-later"

/** 「まだ送れていない N 枚を送る」を押したが、届かなかったとき */
export const NOT_REACHED = "まだ届きません。電波の良い所で、もう一度押してください。"

/** 「ほかの人の分を残す」で、端末の控えを替えられなかったとき */
export const NOT_SWAPPED = "ほかの人の分にできませんでした。もう一度押してください。"
