import { formatJstDateTime } from "@/lib/date-utils"

/** 点検票の保存の結果の文（src/hooks/use-form-draft.ts を使う点検票で同じ） */
export const savedOnDeviceText = (now = new Date()) => `ローカル保存済み (オフライン): ${formatJstDateTime(now)}`

/** 幅の狭い帯に出す短い形（時刻まで出すと途中で切れて、送れていないことが読めない） */
export const SAVED_ON_DEVICE_SHORT = "この端末に保存・まだ送れていません"

/** 圏外で、端末の保存先も使えないとき */
export const NOT_SAVED_ANYWHERE =
    "電波が無く、この端末にも保存できませんでした。この画面を開いたまま、電波の届く所で「保存」を押してください。"
