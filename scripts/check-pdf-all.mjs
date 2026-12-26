// 帳票PDFの検査を1つの入口から全部走らせる。`npm run check:pdf`
//
// ══════════════════════════════════════════════════════════════════
// ■ なぜ要るか（2026-07-26 に分かったこと）
//   検出器が「何を見ていないか」は10種類つぶしてきたが、その全部が
//   **検出器が動いている前提**の話だった。実測したところ
//   scripts/check-*.{py,mjs} 12本のうち **12本すべてがどこからも実行されていなかった**。
//   （4本は他ファイルから参照されているように見えたが、いずれもコメント内の言及だけ）
//   ＝ 緑と言えるのは「その日たまたま人間が全部手で叩いたから」でしかなかった。
//   実害も出ている: check-bekki2-content-overflow.py は素のテンプレートでも
//   OVERFLOW を返す壊れた状態で長期間残っていた。誰も走らせていなかったからである。
//
// ■ 設計の3点
//   1. 単一の入口にまとめる
//      入口が1つなら「網羅」は "入口を通っていないものが0件" という
//      単純な不変条件になる。docs/BACKLOG.md の fetchPdf() 単一入口と同じ解法。
//   2. ★孤立検査の検出をランナー自身に入れる（STAGE 0）
//      scripts/ の検査スクリプトを列挙し、CHECKS に載っていないものがあれば失敗する。
//      これが無いと、次に検査を足した人がまた孤立させて同じ穴が再発する。
//   3. 期待終了コードと成功センチネルを両方見る
//      終了コードだけだと「走ったが黙って失敗していた」を拾えない。
//      センチネルだけだと途中でクラッシュしたのに残骸を拾う。両方要る。
//
// ■ 鮮度ゲート（STAGE 1）
//   生成PDFがソースより古いまま検査すると「古いものを測って緑」になる。
//   実際に一度踏んでいる（生成スクリプトが stderr を隠していて、
//   構文エラーで生成に失敗したのに古いPDFを測り続けた）。
//   ソースの最新更新時刻 > 生成物の最古更新時刻 なら止める。--regen で作り直す。
//
// 使い方:
//   node scripts/check-pdf-all.mjs            # 検査だけ（生成物が古ければ止まる）
//   node scripts/check-pdf-all.mjs --regen    # PDFを作り直してから検査
//   node scripts/check-pdf-all.mjs --list     # 実行内容を出すだけ（走らせない）
//   … --shard 2/3 --report <file>            # CI: 3 台に分けた 2 台目の分だけ流し、何を流したかを書く
//   … --verify-shards <dir>                  # CI: 全部の台の記録を突き合わせる（「台に分ける」を参照）
import { spawn, spawnSync } from "child_process"
import os from "os"
import { createHash } from "crypto"
import fs from "fs"
import path from "path"

const ROOT = process.cwd()
const REGEN = process.argv.includes("--regen")
const LIST_ONLY = process.argv.includes("--list")
/**
 * ★ベースライン照合だけを外す口。CI 用。
 *
 *   ベースライン照合は登録済みPNGとの画素比較で、差分が出たら**人が目で見て承認する**。
 *   CI に載せると「赤いまま放置」か「無条件更新」のどちらかになり、判断が消えて
 *   儀式だけが残る。＝ 載せないのは技術的制約ではなく運用上の判断。
 *   （Linux と Windows で描画は 132ページすべて1ピクセルも違わないことを実測済み。
 *     つまり技術的には載る。載せないのは上の理由による）
 *
 * ★外したことは必ず大きく出す。黙って減らすと「緑＝全部見た」と誤読される。
 *   ローカルでは付けないこと。付けると退行検出が丸ごと消える。
 */
const SKIP_BASELINE = process.argv.includes("--skip-baseline")

const PY = process.platform === "win32" ? "python" : "python3"

/** baseline.py と同じ選定（debug を除く）。検査対象を1か所で決める */
const SET_DIRS = {
    stress: ["tmp/pdf-test-bekki234", "tmp/pdf-test-bekki5678", "tmp/pdf-test-bekki9to12",
             "tmp/pdf-test-bekki13to22", "tmp/pdf-test-extra"],
    realistic: ["tmp/pdf-realistic"],
}

const pdfsOf = (set) =>
    SET_DIRS[set]
        .flatMap((d) => {
            const abs = path.join(ROOT, d)
            if (!fs.existsSync(abs)) return []
            return fs.readdirSync(abs).filter((f) => f.endsWith(".pdf") && !f.includes("debug"))
                .sort().map((f) => path.join(d, f))
        })

/**
 * 長文セットを作り直すスクリプト。全部そろって25様式になる。
 * ★GENERATORS どうしは書き出し先が別（tmp/pdf-test-<組>）なので並行に作る（2026-10-23。逐次 40 秒 → 最長の 1 本ぶん）。
 * ★現実値セット（GENERATORS_AFTER）は、長文セットの job.json・payload.json を読んで作るので、必ずその後。
 */
const GENERATORS = [
    "scripts/generate-bekki234-route-tests.mjs",
    "scripts/generate-bekki5678-route-tests.mjs",
    "scripts/generate-bekki9to12-route-tests.mjs",
    "scripts/generate-bekki13to22-route-tests.mjs",
    "scripts/generate-extra-route-tests.mjs",
]
const GENERATORS_AFTER = [
    "scripts/generate-realistic-route-tests.mjs",
]

/** 生成物より新しければ作り直しが要るソース */
const SOURCE_GLOBS = [
    ["src/app/api", (p) => p.endsWith("route.ts")],
    ["src/lib", (p) => /pdf-.*\.ts$/.test(p)],
    ["public/PDF", (p) => p.endsWith(".pdf")],
    ["scripts", (p) => /^(generate-.*-route-tests\.mjs|run-route-pdf\.mjs)$/.test(path.basename(p))],
    ["scripts/fixtures", () => true],
]

/**
 * 検査の登録簿。★ここに載っていない scripts/check-* があると STAGE 0 で失敗する。
 *   file     … scripts/ 配下のファイル名。孤立検出の突き合わせキー
 *   runs     … 実際の実行単位（同じスクリプトを長文/現実値で2回走らせる等）
 *   sentinel … 標準出力にこれが出ていなければ失敗（終了コード0でも）
 */
/** check-warning-field-labels.mjs の本番の実行を分ける数（下の CHECKS） */
const WARNING_LABEL_PARTS = 4
/** check-device-maker-wrap.mjs の本番の実行を分ける数（下の CHECKS） */
const DEVICE_MAKER_WRAP_PARTS = 4

const CHECKS = [
    {
        file: "check-header-rows.py", stage: "静的",
        why: "ラベル配列 ↔ blankPrintedRows ↔ テンプレートの罫線の三者整合。"
            + "★ベースライン照合では原理的に検出できない種類の欠陥だから。"
            + "刷り込みは payload.pageN_rows[i] を ROW_BOUNDS[i] の位置に描き、"
            + "ラベル配列は入力画面と⑧の文言にしか使われない。"
            + "ラベルが1つ多い/少ないと、画面で入れた値が紙では隣の行に出るのに、"
            + "描かれるピクセルは1ドットも変わらない＝画像を突き合わせても永久に出ない。"
            + "実際 bekki1 その2 と bekki20 その3 がこれで消防署提出物に載った",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-header-rows.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-header-rows.py"], sentinel: "HEADER_ROWS_OK" },
        ],
    },
    // ── 静的検査（PDFを作らなくても走る。速いので先に落とす）
    {
        file: "check-python-deps.py", stage: "静的",
        // ★排他。自己診断が requirements.txt を書き換えるので、
        //   本体と同時に走ると書き換わった途中状態を読む（クリーン環境で実際に踏んだ）。
        exclusive: true,
        why: "検査スクリプトの外部依存が requirements.txt と一致しているか。"
            + "★CI に「依存は PyMuPDF だけ」と書いて 42件中15件が numpy 不足で落ちた。"
            + "依存の調査を grep でやって取りこぼした＝人が列挙する限り再発する",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-python-deps.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-python-deps.py"], sentinel: "PYTHON_DEPS_OK" },
        ],
    },
    {
        file: "check-row-notes.py",
        // ★排他。自己診断が注記の参照を一時的に消すので、同時に走る検査に壊れた途中状態を読ませない。
        exclusive: true, stage: "静的",
        why: "※印の条件文が、正典どおりの行にだけ出ているか。"
            + "★行ラベルには※があるのに条件文がアプリのどこにも無く、業者は様式PDFを見ないと"
            + "判断できなかった。両方向（※があるのに出ていない／※が無いのに出ている）で見る。"
            + "さらに表示側も見る（データ側だけだと専用フォームの bekki6/7/8 が"
            + "1文字も表示していない状態で 39/39 の緑になっていた）",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-row-notes.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-row-notes.py"], sentinel: "ROW_NOTES_OK" },
        ],
    },
    {
        file: "check-field-labels.py", stage: "静的",
        why: "⑧のエラーに出す項目ラベルが入力画面の表記とズレていないか",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-field-labels.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-field-labels.py"], sentinel: "FIELD_LABELS_OK" },
        ],
    },
    {
        file: "check-pdf-error-handling.py", stage: "静的",
        why: "PDF のルートを呼ぶのが src/lib/pdf-client.ts の fetchPdf だけか（生 fetch の取りこぼし）・"
            + "PDF とプレビューの失敗を見せる catch が pdfErrorText を通っているか（2026-10-23 に呼ぶ口を 1 つにした）",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-pdf-error-handling.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-pdf-error-handling.py"], sentinel: "PDF_ERROR_HANDLING_OK" },
        ],
    },
    {
        file: "check-latin-font-coverage.py", stage: "静的",
        why: "英数字がラン分割を経ずに描かれている経路が無いか（字化けの上流）",
        runs: [{ cmd: [PY, "scripts/check-latin-font-coverage.py"], sentinel: "LATIN_FONT_COVERAGE_OK" }],
    },

    // ── インク層（グリフ実体の欠落。ToUnicode と /W だけ見ていると通り抜ける）
    {
        file: "check-ink-coverage.py", stage: "インク層",
        why: "文字が実際に描かれているか。subset:true でグリフが消えた事故の再発防止",
        needs: ["tmp/digit-regression.pdf", "tmp/digit-regression.json"],
        runs: [{ cmd: [PY, "scripts/check-ink-coverage.py"], sentinel: "INK_COVERAGE_PASSED" }],
    },

    // ── 生成PDFの実測
    {
        file: "check-overflow.py", stage: "生成PDF", needsPdfs: true,
        why: "罫線をまたぐ文字（はみ出し）",
        runs: ["stress", "realistic"].map((s) => ({
            label: s, cmd: () => [PY, "scripts/check-overflow.py", ...pdfsOf(s)], sentinel: "OVERFLOW_NONE",
        })),
    },
    {
        file: "check-truncation.py", stage: "生成PDF", needsPdfs: true,
        why: "「収まって見えるが情報が欠落」した切り詰め",
        runs: ["stress", "realistic"].map((s) => ({
            label: s, cmd: () => [PY, "scripts/check-truncation.py", "--summary",
                ...(s === "stress" ? ["--expect-known"] : []), ...pdfsOf(s)], sentinel: "NO_TRUNCATION",
        })),
    },
    {
        file: "check-mangled-glyphs.py", stage: "生成PDF", needsPdfs: true,
        why: "英数字が日本語フォント側に流れて別字形になる化け",
        runs: ["stress", "realistic"].map((s) => ({
            label: s, cmd: () => [PY, "scripts/check-mangled-glyphs.py", ...pdfsOf(s)], sentinel: "NO_MANGLED_GLYPHS",
        })),
    },
    {
        file: "check-bekki2-content-overflow.py", stage: "生成PDF", needsPdfs: true,
        why: "bekki2 容量等セルが判定セルへはみ出していないか（素テンプレート対照）",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-bekki2-content-overflow.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { label: "stress", cmd: [PY, "scripts/check-bekki2-content-overflow.py", "tmp/pdf-test-bekki234/bekki2_test.pdf"], sentinel: "BEKKI2_CONTENT_OVERFLOW_OK" },
            { label: "realistic", cmd: [PY, "scripts/check-bekki2-content-overflow.py", "tmp/pdf-realistic/bekki2_test.pdf"], sentinel: "BEKKI2_CONTENT_OVERFLOW_OK" },
        ],
    },
    {
        file: "check-cell-definition-audit.py", stage: "静的",
        why: "セル定義そのものが刷り込みに掛かっていないか。値に依存しないので、短い値でたまたま当たっていない潜在箇所も出る",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-cell-definition-audit.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-cell-definition-audit.py"], sentinel: "CELL_DEFINITION_AUDIT_OK" },
        ],
    },
    {
        file: "check-numeric-rows-declaration.py",
        // ★排他。自己診断がソース（ルート/生成物）を一時的に書き換えるので、
        //   他の検査と同時に走らせると壊れた途中状態を読ませてしまう（並列化で実際に踏んだ）。
        exclusive: true, stage: "静的",
        why: "テストデータのどのセルに数値を入れるかの宣言が、実装・テンプレートと合っているか。"
            + "ここが嘘だと現実値セット（＝合否の基準）が偽の値で埋まり、その範囲の検査が空振りしたまま緑になる",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-numeric-rows-declaration.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-numeric-rows-declaration.py"], sentinel: "NUMERIC_ROWS_DECLARATION_OK" },
        ],
    },
    {
        file: "check-row-cells.py",
        // ★排他。自己診断がソース（ルート/生成物）を一時的に書き換えるので、
        //   他の検査と同時に走らせると壊れた途中状態を読ませてしまう（並列化で実際に踏んだ）。
        exclusive: true, stage: "静的",
        why: "行ループ（drawResultRows）が描くセルの定義が刷り込みに掛かっていないか。"
            + "check-cell-definition-audit はリテラル座標の drawInCell しか見ず、この領域では一度も鳴っていなかった",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-row-cells.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-row-cells.py"], sentinel: "ROW_CELLS_OK" },
        ],
    },
    {
        file: "check-banner-rows.py", stage: "生成PDF", needsPdfs: true,
        why: "全幅の刷り込み見出し行（機器点検/総合点検）に値が描かれていないか。"
            + "止め方が3通りに割れ、bekki4 p3 だけ skipContentRows（内容列しか止まらない）で"
            + "「総合点検」の上に ×／不良内容／措置内容 が出ていた",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-banner-rows.py", "--self-test"], sentinel: "BANNER_ROWS_SELFTEST_OK" },
            { cmd: [PY, "scripts/check-banner-rows.py"], sentinel: "BANNER_ROWS_OK" },
        ],
    },
    {
        file: "check-generation-health.py", stage: "生成PDF", needsPdfs: true,
        why: "生成が成功し、ページ数がテンプレートと一致し、全ルートがテストセットに入っているか。"
            + "★画素比較ではないので人の承認が要らず、CI に載せられる（ベースライン照合との違い）",
        runs: [{ cmd: [PY, "scripts/check-generation-health.py"], sentinel: "GENERATION_HEALTH_OK" }],
    },
    {
        file: "check-route-mechanisms.py", stage: "静的",
        why: "各ルートが持つべき配管（コレクタ・警告・422）の欠けを検出する。"
            + "★報告書ルートだけコレクタが無く、『警告0件』が『測っていない』の意味だったのに緑が出ていた。"
            + "optional chaining なので欠けても型検査も実行時エラーも出ない",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-route-mechanisms.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-route-mechanisms.py"], sentinel: "ROUTE_MECHANISMS_OK" },
        ],
    },
    {
        file: "check-below-min.py", stage: "生成PDF", needsPdfs: true,
        why: "⑧⑨の第3条件。絶対下限(5.0pt)を割った描画が現実値セットに無いか。"
            + "★⑧(切り詰め)と⑨(逸脱30%・純数値除外)の隙間に落ちるものがあり、"
            + "判読困難なサイズのまま黙って法定書類に出ていた。長文セットは長さ由来が501件出るので"
            + "全体は条件にしないが、『NUMERIC_ROWS で宣言された欄の中』だけは2件なので"
            + "座標で切り出してゲートに載せている（文字種の軸が生む穴。文字列一致では分けない）",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-below-min.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-below-min.py"], sentinel: "BELOW_MIN_OK" },
        ],
    },
    {
        file: "check-printed-overlap.py", stage: "生成PDF", needsPdfs: true,
        why: "アプリの文字が刷り込み（選択肢欄・単位・ラベル）に重なっていないか。罫線基準の検査では出ない次元",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-printed-overlap.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            ...["stress", "realistic"].map((s) => ({
                label: s, cmd: () => [PY, "scripts/check-printed-overlap.py", ...pdfsOf(s)], sentinel: "NO_PRINTED_OVERLAP",
            })),
        ],
    },
    {
        file: "check-start-on-rule.py", stage: "生成PDF", needsPdfs: true,
        why: "アプリが描いた字の描き始めが縦罫線の上に乗っていないか（1 字ずつ・雛形の罫線基準）。"
            + "★字の左の余白でインクがほぼ載らず、重なりの検査は鳴らない。専用の描画関数はセル定義の監査の対象外"
            + "（別記2/3 の測定機器の製造者名が罫線に乗っていた・2026-10-07）",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-start-on-rule.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            ...["stress", "realistic"].map((s) => ({
                label: s, cmd: () => [PY, "scripts/check-start-on-rule.py", ...pdfsOf(s)], sentinel: "NO_START_ON_RULE",
            })),
        ],
    },
    {
        file: "check-circle-coverage.py", stage: "生成PDF", needsPdfs: true,
        why: "★○を『描かれた結果』から全部拾い、静的検査が届いていない範囲を件数で固定する。"
            + "★同じ穴が5回開いた（罫線／アプリの図形／記号の除外／定数を通さない○／"
            + "読み落とした呼び出し）。★列挙をやめられるのは描画の結果を見る側だけで、"
            + "静的側は値を実行時に計算するため原理的に届かない。"
            + "★その差を数として見張り、増えたら落とす",
        runs: [
            { cmd: [PY, "scripts/check-circle-coverage.py"], sentinel: "CIRCLE_COVERAGE_OK" },
        ],
    },
    {
        file: "check-choice-clearance.py",
        // ★排他。自己診断がソース（ルート/生成物）を一時的に書き換えるので、
        //   他の検査と同時に走らせると壊れた途中状態を読ませてしまう（並列化で実際に踏んだ）。
        exclusive: true, stage: "静的",
        why: "○が隣の刷り込み語に触れていないか（全様式・定数すべて）。1つのセルに丸は1つしか付かないので"
            + "生成PDFでは選択肢の一部しか踏めない。使われていない定数こそ黙って壊れる",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-choice-clearance.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-choice-clearance.py"], sentinel: "CHOICE_CLEARANCE_OK" },
        ],
    },
    {
        file: "check-bekki14-choice-clearance.py", stage: "生成PDF", needsPdfs: true,
        why: "選択肢を囲む○が隣の刷り込み語に触れていないか。触れると「一斉と区分の両方が選ばれている」ように見え、"
            + "法定書類として意味が壊れる。罫線越えでも刷り込みへの重なりでも出ない次元",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-bekki14-choice-clearance.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-bekki14-choice-clearance.py"], sentinel: "CHOICE_CLEARANCE_OK" },
        ],
    },
    {
        file: "check-model-cell-overflow.py", stage: "生成PDF", needsPdfs: true,
        why: "型式セルのはみ出し",
        // ★既定値は tmp/pdf-test-fixed/bekki1_debug_test.pdf（保守されていない残骸）なので
        //   ランナーからは必ず維持対象のPDFを明示して渡す
        runs: [
            { label: "stress", cmd: [PY, "scripts/check-model-cell-overflow.py", "tmp/pdf-test-extra/bekki1_test.pdf"], sentinel: "MODEL_CELL_OVERFLOW_OK" },
            { label: "realistic", cmd: [PY, "scripts/check-model-cell-overflow.py", "tmp/pdf-realistic/bekki1_test.pdf"], sentinel: "MODEL_CELL_OVERFLOW_OK" },
        ],
    },

    // ── 挙動（ルートを実際に叩く。遅いので最後）
    {
        file: "check-fit-error.mjs", stage: "挙動",
        why: "収まらない値を黙って切り詰めず422で返すか（正常200／超過422の両方向）",
        runs: [{ cmd: ["node", "scripts/check-fit-error.mjs"], sentinel: "FIT_ERROR_CHECK_OK" }],
    },
    {
        file: "check-soukatu-marks.mjs", stage: "挙動",
        why: "総括表の期間の数字・判定「良」の○・点検種別の○が、刷り込みの字や罫線に触れず、○が語の中心にあるか"
            + "（1 桁・2 桁の期間を実際に描き、1200dpi の画素で隙間を測る）。"
            + "★重なりにならない近さ（0.06pt）や 8pt の横ずれは、重なりの検査にもピクセル比較にも出なかった（2026-10-07）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-soukatu-marks.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-soukatu-marks.mjs"], sentinel: "SOUKATU_MARKS_OK" },
        ],
    },
    {
        file: "check-soukatu-row-warnings.mjs", stage: "挙動",
        why: "総括表の設備の行で出た警告・エラーが、どの設備の行かを設備名で示すか（ルートを実際に動かす・「該当なし」を挟む）。"
            + "★行の位置を渡しておらず「不良内容（ほか1か所）」とだけ出て、設備名の欄は英語の「name」のまま出ていた（2026-10-22）。"
            + "PDF は正しく出るので画像の検査では出ない種類",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-soukatu-row-warnings.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-soukatu-row-warnings.mjs"], sentinel: "SOUKATU_ROW_WARNINGS_OK" },
        ],
    },
    {
        file: "check-houkoku-layout.mjs", stage: "挙動",
        why: "報告書（様式第1）の届出者欄が記入用の下線の右端を越えないか・所在地/名称/用途が欄の縦の中央にあるか"
            + "（短い値・長い値で実際に描いて測る。罫線は雛形から毎回測る）。"
            + "★報告書は別記用の検査の外で、下線の先へ 15pt はみ出し・値が上の罫線に張りついたまま出ていた（2026-10-07）。"
            + "宛名が日付（年）に重ならないか（画面の上限いっぱいの全角で・2026-10-19）。"
            + "敬称の無い宛名が表題・刷り込みから 2pt 以上離れているか（2026-11-11・全機能チェック 49: 表題に接していた）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-houkoku-layout.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-houkoku-layout.mjs"], sentinel: "HOUKOKU_LAYOUT_OK" },
        ],
    },
    {
        file: "check-shrink-warning.mjs", stage: "挙動",
        why: "設計値から大きく縮小したとき警告を返すか（PDFは返す）",
        runs: [{ cmd: ["node", "scripts/check-shrink-warning.mjs"], sentinel: "SHRINK_WARNING_CHECK_OK" }],
    },
    {
        file: "check-choice-mismatch-warning.mjs", stage: "挙動", needsPdfs: true,
        why: "選択肢欄の値がどれとも一致せず○が1つも描かれないとき、業者に警告が届くか。"
            + "PDFは正常に出て罫線越えも重なりもベースライン差分も出ない＝全検査が緑のまま情報だけ落ちる唯一の経路",
        runs: [{ cmd: ["node", "scripts/check-choice-mismatch-warning.mjs"], sentinel: "CHOICE_MISMATCH_WARNING_CHECK_OK" }],
    },
    {
        file: "check-warning-field-labels.mjs", stage: "挙動", needsPdfs: true,
        why: "PDF 出力の警告・エラーの欄名が英語のキー（inspection_type・license_number 等）のまま出ないか（全ルートを長い値・合わない値で動かす）。"
            + "★表に足し忘れても何も落ちず、約 50 欄が英語のまま業者に出ていた（2026-10-22）。PDF は正しく出るので画像の検査では出ない種類",
        // ★本番の実行は様式の組を WARNING_LABEL_PARTS に分けて並べる（2026-10-23）。1 本で 212 秒かかり、
        //   CI 全体の待ちを決めていた。★組は 1〜N をここで作る（書き並べると組の抜け＝測らない様式が出うる）。
        //   ★測れないルートの確認は、どの組も分ける前の全体で見る（scripts/check-warning-field-labels.mjs の --part）
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-warning-field-labels.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            ...Array.from({ length: WARNING_LABEL_PARTS }, (_, i) => ({
                label: `組 ${i + 1}/${WARNING_LABEL_PARTS}`,
                cmd: ["node", "scripts/check-warning-field-labels.mjs", "--part", `${i + 1}/${WARNING_LABEL_PARTS}`],
                sentinel: "WARNING_FIELD_LABELS_OK",
            })),
        ],
    },
    {
        file: "check-inspector-shape.mjs", stage: "静的",
        // ★排他。自己診断が itiran-form.tsx を一時的に書き換えるので、
        //   同時に走る検査に壊れた途中状態を読ませない。
        exclusive: true,
        why: "形が欠けた inspector_data（DB 側に CHECK が無く API/SQL からは作れる）で"
            + "画面が落ちないか。★{\"name\":\"…\"} だけの行で点検者一覧の作成ページが"
            + "TypeError: reading 'toku' の白画面になった。免状エディタが"
            + "value.shoubou_licenses[key] を無条件に読むため、キー1つで全体が落ちる。"
            + "★本題は補完の中身より★読む箇所が全部そこを通っているか ―― 当時は"
            + "同じ補完を1箇所にだけ書き、他2箇所に書き忘れて起きた。"
            + "だから inspector_data を読むファイルを全部列挙し、分類されていなければ落とす"
            + "（新しい読み手が増えたら、分類するまで緑にならない）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-inspector-shape.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-inspector-shape.mjs"], sentinel: "INSPECTOR_SHAPE_OK" },
        ],
    },
    {
        file: "check-map-link.mjs", stage: "静的",
        // ★排他にしない。自己診断は src の写し（OS の一時ディレクトリ）で回し、本物の src に書かない。
        //   以前は src/app に一時ファイルを置いていて、並列に src を列挙する検査が ENOENT で落ちた（2026-09-27）
        why: "Google マップのリンク（URL に住所が入る）が「住所を見せてよい画面」にだけあるか。"
            + "使ってよい場所を理由つきの一覧で固定し、一覧に無いファイルで使ったら落とす"
            + "（将来 別の相手に見せる画面が増えたとき、黙ってリンクが付かないように）。"
            + "部品の target=_blank・rel=noopener・番地が無ければ描かない、URL の形・キー無しも見る",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-map-link.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-map-link.mjs"], sentinel: "MAP_LINK_OK" },
        ],
    },
    {
        file: "check-equipment-default.mjs", stage: "静的",
        why: "物件登録で選べる設備の既定が全種か。★既定が 7 種だった間、端末ごとの設定（localStorage）が"
            + "無い新しい端末では残り 16 種のチェックボックスが描かれず、業者は「設備が無い」で止まる"
            + "（2026-09-23・先行利用の前の総点検 A1）。設定画面の絞り込みは残し、"
            + "絞り込み中でも「この物件に付いている設備」は描くことも見る",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-equipment-default.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-equipment-default.mjs"], sentinel: "EQUIPMENT_DEFAULT_OK" },
        ],
    },
    {
        file: "check-pdf-api-auth.mjs", stage: "静的",
        why: "PDF 生成の口（/api/generate-*）がログインしている人だけに開いているか（2026-09-23・C3）。"
            + "★未ログインの空 POST に 200・3.4MB の PDF が返っていた。middleware で止め、この口だけ fail-closed。"
            + "新しい口が接頭辞から外れる・matcher が拾わない・401 の分岐が消える・例外で通す、のどれでも落とす。"
            + "★ルートの中で止めると検査（run-route-pdf が POST を直に呼ぶ）が全部落ちるので、中で止めていないことも見る",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-pdf-api-auth.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-pdf-api-auth.mjs"], sentinel: "PDF_API_AUTH_OK" },
        ],
    },
    {
        file: "check-bekki-inspection-type.mjs", stage: "静的",
        why: "別記様式の点検種別の既定が総括表の値から来ているか。★別記の既定が「機器・総合」で固定だった間、"
            + "総括表「機器点検」の提出物の中で別記だけ両方に○が付いた（2026-09-03 実測・総点検 A2）。"
            + "総括表の値は 22 ページ → 22 フォーム → 既定 と流れるので、1 本でも切れると"
            + "その様式だけ黙って元に戻る。配線を全本数ぶん見張り、既定を直書きしたら落とす",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki-inspection-type.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki-inspection-type.mjs"], sentinel: "BEKKI_INSPECTION_TYPE_OK" },
        ],
    },
    {
        file: "check-photo-notice.mjs", stage: "静的",
        // ★排他。自己診断が src/lib に一時ファイルを置くので、同時に走る検査に読ませない。
        exclusive: true,
        why: "「写真は端末内の控えで報告書には付きません」の一言が、実装と食い違わないか（総点検 A3）。"
            + "写真は IndexedDB にしか入らず PDF にも他端末にも出ない。一言は『実装していないこと』を言っているので、"
            + "将来 写真を報告書に付ける仕組みを作ると一言のほうが嘘になる。写真を読む口が撮影欄の外に増えたら落とす",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-photo-notice.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-photo-notice.mjs"], sentinel: "PHOTO_NOTICE_OK" },
        ],
    },
    {
        file: "check-merge-order.mjs", stage: "静的",
        why: "結合PDFの綴じ順が様式番号順か。★指標には出ない種類（罫線も越えず切り詰めも無いので"
            + "全検査が緑のまま「綴じたときに目的の様式を探せない」だけが残る）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-merge-order.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-merge-order.mjs"], sentinel: "MERGE_ORDER_OK" },
        ],
    },
    {
        file: "check-current-value-labels.mjs", stage: "静的",
        why: "1行に値を2つ入れる行の入力欄の見出しが、行の意味と合っているか。★描かれるピクセルは正常なので"
            + "画像では出ない種類（様式21 の端子電圧で、画面が「電流(A)」と案内した値が提出書類の「非常 V」に載っていた #21）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-current-value-labels.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-current-value-labels.mjs"], sentinel: "CURRENT_VALUE_LABELS_OK" },
        ],
    },
    {
        file: "check-soukatsu-cover.mjs", stage: "静的",
        why: "表紙（様式第１）へ総括表の報告年月日・宛名を渡し、作る画面・直す画面の両方で保存しているか。"
            + "★報告年月日に点検日を印字していた（正しい形の日付が描かれるので PDF を見ても気付けない・2026-10-19 録音 101）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-soukatsu-cover.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-soukatsu-cover.mjs"], sentinel: "SOUKATSU_COVER_OK" },
        ],
    },
    {
        file: "check-auth-handoff.mjs", stage: "静的",
        why: "ログインの戻り先がこのアプリの中の相対パスだけか（callback・login・confirm）／マッチング側からログインした状態で入る口"
            + "（/auth/confirm）が magiclink・email だけを受け、token_hash 入りの URL を残さないか。"
            + "★callback は next に「@evil.example」を入れるとよそへ飛ばせた。画面には何も出ない種類（2026-10-19・録音 101）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-auth-handoff.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-auth-handoff.mjs"], sentinel: "AUTH_HANDOFF_OK" },
        ],
    },
    {
        file: "check-jst-dates.mjs", stage: "静的",
        why: "画面に出す日付が日本時間か（納品済みの日付・総括表を作るときの点検年月日の初期値）。★iso.slice(0, 10)・toISOString は"
            + "世界標準時の日付で、日本時間の朝 9 時より前は前日になる（2026-10-20・本番で 10/20 朝の納品が 10/19 と出た）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-jst-dates.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-jst-dates.mjs"], sentinel: "JST_DATES_OK" },
        ],
    },
    {
        file: "check-warning-row-attribution.mjs", stage: "静的",
        why: "PDF 出力の警告（選択肢の不一致・縮小・5pt 未満）が実際に起きた行を指すか。★値の文字列一致で欄を当てており、"
            + "「40個」「専用」のように同じ値が並ぶ様式では同じ値を持つ最初の行を指した（2026-10-20・本番の通しチェック。"
            + "不活性ガスの 5pt 未満と鳴動方式の選択肢の警告が別の行を指した）。PDF は正しく出るので画像の検査では出ない種類",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-warning-row-attribution.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-warning-row-attribution.mjs"], sentinel: "WARNING_ROW_ATTRIBUTION_OK" },
        ],
    },
    {
        file: "check-bekki-witness-inherit.mjs", stage: "静的",
        why: "点検票の立会者が総括表（設備の行の立会者）から引き継がれ、畳んだ基本情報の 1 行にも出るか。★点検票の立会者は空で始まり、"
            + "欄は畳んだ中にあった。本番の通しで 23 様式すべてが立会者の空欄で出た（2026-10-20）。PDF は空欄を正しく描くので画像の検査では出ない種類",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki-witness-inherit.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki-witness-inherit.mjs"], sentinel: "BEKKI_WITNESS_OK" },
        ],
    },
    {
        file: "check-condense-min-size.mjs", stage: "挙動", needsPdfs: true,
        // ★排他。自己診断が src/lib/pdf-form-helpers.ts と第3 の route.ts を一時的に書き換えるので、ほかの PDF の検査と同時に走らせない
        exclusive: true,
        why: "背の低い行で 1 行のまま 5pt を割る値を、5pt のまま横を縮めて（長体・最大 15%）入れているか。収まっている値は縮めない／"
            + "縮めても入らない値は今までどおり 5pt 未満の警告。★第6・第7 の不良内容（17〜18 字）が 4.6〜4.9pt まで縮んでいた"
            + "（2026-10-20・本番の通しチェック。行の高さに 5pt の 2 行が入らない）。"
            + "★1 行の欄も同じ（2026-11-11・全機能チェック 48）: 第3 その2 ポンプ性能の吐出量 4 桁が 4.3pt まで縮んでいた",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-condense-min-size.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-condense-min-size.mjs"], sentinel: "CONDENSE_MIN_SIZE_OK" },
        ],
    },
    {
        file: "check-autotest-rows.mjs", stage: "挙動", needsPdfs: true,
        why: "別記11の1 で「自動試験機能あり」のとき、※の付いた行（点検対象外）だけが PDF から消えるか（2026-10-23）。"
            + "★以前は「現実値セットのケースとベースライン照合が捕まえる」として作らなかったが、そのケースは無く、照合は CI で走らない"
            + "＝ ※行を消す処理を壊してもどこにも引っかからなかった（docs/BACKLOG.md「※行の専用検査」）",
        runs: [
            { label: "自己診断", cmd: ["node", "--experimental-strip-types", "scripts/check-autotest-rows.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "--experimental-strip-types", "scripts/check-autotest-rows.mjs"], sentinel: "AUTOTEST_ROWS_OK" },
        ],
    },
    {
        file: "check-bekki2-hose-row.mjs", stage: "挙動", needsPdfs: true,
        why: "別記2 のホース・ノズルの行が長さ・本数・口径の 3 つの欄で入り、以前の \"/\" 区切りと同じ位置・同じ文字で出るか。"
            + "★入力欄が 1 つで「20/2/19」と書く決まりが画面に無く、値を 1 つ書くと長さの空欄にだけ出た（2026-10-20・本番の通しチェック）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki2-hose-row.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki2-hose-row.mjs"], sentinel: "BEKKI2_HOSE_ROW_OK" },
        ],
    },
    {
        file: "check-measure-headers.mjs", stage: "静的",
        why: "別記6・7・8 の その5 で、点検年月日（別記6 は容器表面温度も）を測定の列の見出しに 1 回だけ書き、容器の行は値だけにするか"
            + "（以前に行ごとに入れた日付は、見出しと違うときだけ行に残す）。あわせて別記7・8 の容器の行が雛形の 1 行目から始まるか。"
            + "★以前は見出しが空欄で行ごとに日付を描き、別記7・8 は見出しのすぐ下の 1 行目を一度も使っていなかった（2026-10-20・本番の通しチェックと記入漏れの総点検）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-measure-headers.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-measure-headers.mjs"], sentinel: "MEASURE_HEADERS_OK" },
        ],
    },
    {
        file: "check-bekki1-pressure-marks.mjs", stage: "静的",
        why: "別記1 の「消火器の耐圧性能」の行で種別（A〜F）を付けられ、PDF にも描くか（種別が無いのは簡易消火用具の 2 行だけ）。"
            + "★画面もルートも耐圧性能の行から省いていた（2026-10-20・記入漏れの総点検）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki1-pressure-marks.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki1-pressure-marks.mjs"], sentinel: "BEKKI1_PRESSURE_MARKS_OK" },
        ],
    },
    {
        file: "check-rec102-followups.mjs", stage: "静的",
        why: "録音 102 の残り: 画面を移るときの「読み込み中」・下にも「次へ」と PDF・点検者一覧表と違う点検票の知らせと出力前の確認・"
            + "総括表の画面の点検実施責任者・一覧に無い用途・31 階以上・敬称なし・日付の形でない以前の日付。"
            + "★どれも PDF の検査・画像の照合では出ない（点検者は古い値のまま正しく印字される）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-rec102-followups.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-rec102-followups.mjs"], sentinel: "REC102_FOLLOWUPS_OK" },
        ],
    },
    {
        file: "check-next-step-clarity.mjs", stage: "静的",
        why: "次に進む方法の分かりにくい所（2026-10-21）: ホームのはじめのボタンと「続きから」・物件の保存のあと物件へ・"
            + "点検開始を上に・止まった所へ行く一覧・点検者一覧表の二重作成・保存ボタンの名前・点検票の一覧の見出しと名前・"
            + "開いただけの点検票を完了に数えない・いつ確定するか・確定の知らせ・納品のあとマッチングサイトへ。★どれも PDF の検査・画像の照合では出ない",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-next-step-clarity.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-next-step-clarity.mjs"], sentinel: "NEXT_STEP_CLARITY_OK" },
        ],
    },
    {
        file: "check-iphone-input.mjs", stage: "静的",
        why: "iPhone での入力のしやすさ（2026-10-20 の iPhone 点検）: 入力欄 16px（押すたびの拡大を止める）・数字/電話のキーボード・"
            + "その5 の仕様の写し・第1 の種別のまとめ付け・画面下の帯・判定のボタン・自動保存（別のアプリに切り替えた瞬間も）・"
            + "写真の見出し・タップの大きさ・英数字の欄。★どれも PDF にも画像の照合にも出ず、1 か所戻すと黙って元に戻る",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-iphone-input.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-iphone-input.mjs"], sentinel: "IPHONE_INPUT_OK" },
        ],
    },
    {
        file: "check-output-gate-note.mjs", stage: "静的",
        why: "出力の画面で、確定できない理由（承認前・解約日を迎えた）を PDF のボタンの前に出してボタンを押せなくし、結合する PDF の一覧を綴じる順に並べるか。"
            + "★以前は押せるように見えて理由は押したあとにしか出ず、一覧は入力の順だった（2026-10-20・本番の通しチェック）。PDF とは無関係だが scripts/check-* はここに載せる決まり",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-output-gate-note.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-output-gate-note.mjs"], sentinel: "OUTPUT_GATE_NOTE_OK" },
        ],
    },
    {
        file: "check-soukatsu-delete.mjs", stage: "静的",
        why: "総括表（点検）の削除ボタンが、確定・納品していない点検にだけ出て、確認の窓で何が消えるかを言い、消えた件数を確かめるか。"
            + "★以前は点検を消す手段が無く、物件を消しても総括表・点検者一覧・別記が残った（2026-10-20）。"
            + "確定・納品の記録は外部キーで止まるので、押せば落ちるボタンを作らない。PDF とは無関係だが scripts/check-* はここに載せる決まり",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-soukatsu-delete.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-soukatsu-delete.mjs"], sentinel: "SOUKATSU_DELETE_OK" },
        ],
    },
    {
        file: "check-choice-rows.mjs", stage: "静的",
        why: "点検票の選択肢の欄（専用・兼用／一斉・区分…／設備方式）が画面で選べ、選択肢が紙の○の語（drawChoiceCircle）と様式・表・行・語まで"
            + "一致するか。★以前はただの文字の欄で、合わない文字だと○が付かないまま PDF が出た（2026-10-20・本番の通しチェック）。"
            + "画面と紙の定義が別の場所にあるので、片方だけ直すと「選んだのに○が付かない」になる",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-choice-rows.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-choice-rows.mjs"], sentinel: "CHOICE_ROWS_OK" },
        ],
    },
    {
        file: "check-finalize-link.mjs", stage: "静的",
        why: "出力の画面で確定できるか（総括表の画面と同じ確定のボタン・空の必須なら押せない）。確定できて未確定のときだけ出し、"
            + "確定できないとき（解約・契約なし）・状態が分からないときは出さない。★以前は「確定してから」と言うだけで、確定の場所への道が無かった"
            + "（2026-10-19・本番の通しチェック D。#finalize へのリンクは中身が後から出て届かなかった）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-finalize-link.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-finalize-link.mjs"], sentinel: "FINALIZE_LINK_OK" },
        ],
    },
    {
        file: "check-logout-scope.mjs", stage: "静的",
        why: "ログアウトが「この端末だけ」か。★既定の global だと、同じ口座のマッチング側まで切れる（#4）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-logout-scope.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-logout-scope.mjs"], sentinel: "LOGOUT_SCOPE_OK" },
        ],
    },
    {
        file: "check-password-mark.mjs", stage: "静的",
        why: "点検アプリでパスワードでログイン・再設定したときに「パスワードを決めた印」を付けているか。"
            + "★消えても画面には何も起きず、マッチング側に案内が出続けるだけの種類（#1・20261027）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-password-mark.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-password-mark.mjs"], sentinel: "PASSWORD_MARK_OK" },
        ],
    },
    {
        file: "check-bekki-inspector-prefill.mjs", stage: "静的",
        why: "別記様式の頭の点検者欄（氏名・所属会社・住所・TEL）が、点検者一覧の点検者1から初期値で入る配線か（ページ→フォーム→下書きの復元）。"
            + "★空欄は正常な見た目なので画面でも PDF でも出ない種類（氏名だけ渡していた #17）。"
            + "★点検期間も総括表から引き継ぐか（点検年月日〜点検年月日で始まり総括表と食い違っていた・2026-10-07）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki-inspector-prefill.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki-inspector-prefill.mjs"], sentinel: "BEKKI_INSPECTOR_PREFILL_OK" },
        ],
    },
    {
        file: "check-small-font-wrap.mjs", stage: "生成PDF",
        why: "狭い欄の社名・製造者名が 5pt 未満まで縮まず、2 行に折り返して描けるか（短い値は 1 行のまま）。"
            + "★小さい文字は正常な見た目なので、目の照合では流れる種類（3.86〜4.67pt だった #22）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-small-font-wrap.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-small-font-wrap.mjs"], sentinel: "SMALL_FONT_WRAP_OK" },
        ],
    },
    {
        file: "check-kinsoku.mjs", stage: "生成PDF",
        why: "折り返しの続きの行頭に「）」「ー」「、」「・」、行末に「（」が残っていないか（禁則）。"
            + "★字は全部出ていて欠けもしないので、はみ出し・切り詰めの検査では捉えられない種類（#18）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-kinsoku.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-kinsoku.mjs"], sentinel: "KINSOKU_OK" },
        ],
    },
    {
        file: "check-bekki1-summary-labels.mjs", stage: "静的",
        why: "別記1 の集計の欄名（画面）が、様式の刷り込みと同じか。"
            + "★PDF には正しく載るので PDF の検査では捉えられない種類（画面だけ「撤去数」・様式は「廃棄数」だった #18）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki1-summary-labels.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki1-summary-labels.mjs"], sentinel: "BEKKI1_SUMMARY_LABELS_OK" },
        ],
    },
    {
        file: "check-equipment-settings-page.mjs", stage: "静的",
        why: "設備出力設定が、読み込み前に「0 / 23」と出さず、0 種類で保存させないか。"
            + "★0 種類で保存すると物件登録に設備が出なくなる。端末の localStorage 次第で画面の検査では再現しにくい種類（#8）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-equipment-settings-page.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-equipment-settings-page.mjs"], sentinel: "EQUIPMENT_SETTINGS_PAGE_OK" },
        ],
    },
    {
        file: "check-soukatsu-details.mjs", stage: "挙動",
        why: "総括表の不良内容・措置内容・立会者が、入力の整理・編集の突き合わせ（設備名を消さない・判定は指摘なし⇄要改善だけ変える）・PDF の行と欄まで届くか。"
            + "★空欄は正常なピクセルなので画像では出ない種類（画面に入力欄が無く常に空欄だった #28）。"
            + "★判定は 2026-11-09 から編集でも変えられる（点検票に「否」があるのに総括表を直せなかった・定期テスト 21）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-soukatsu-details.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-soukatsu-details.mjs"], sentinel: "SOUKATSU_DETAILS_OK" },
        ],
    },
    {
        file: "check-inspection-type-circle.py", stage: "静的",
        why: "点検種別に「機器・総合」の選択肢がある様式（テンプレートから導く）で、ルートが点検種別の○を描いているか。"
            + "★○が無いだけでピクセルは正常なので画像では出ない種類（8 様式が「印刷済みのため描画しない」で○が無かった #19）",
        runs: [
            { label: "自己診断", cmd: [PY, "scripts/check-inspection-type-circle.py", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: [PY, "scripts/check-inspection-type-circle.py"], sentinel: "INSPECTION_TYPE_CIRCLE_OK" },
        ],
    },
    {
        file: "check-device-table.mjs", stage: "生成PDF", needsPdfs: true,
        why: "様式11の1・11の2 の測定機器が、紙の表の正しい行・列に載るか（セルは雛形の罫線から測る）。"
            + "★描かれるピクセルは正常なので画像では出ない種類（加煙試験器で測っても加熱試験器の行に載っていた #23）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-device-table.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-device-table.mjs"], sentinel: "DEVICE_TABLE_OK" },
        ],
    },
    {
        file: "check-device-rows.mjs", stage: "生成PDF", needsPdfs: true,
        why: "ほかの 21 様式の測定機器 6 台（紙の 3 行 × 左右）が、PDF の罫線で区切られた 1〜3 行目に左右そろって載り、"
            + "長い値でも 422 にならず 5pt 以上で行の中に収まり、2・3 行目のあふれも 422 に載るか（行は PDF の罫線から測る）。"
            + "★以前は 1 行目の左右の 2 台しか書けず、空のままの 2・3 行目は画像でも他の検査でも出ない（2026-10-20 の記入漏れの総点検）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-device-rows.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-device-rows.mjs"], sentinel: "DEVICE_ROWS_OK" },
        ],
    },
    {
        file: "check-device-maker-wrap.mjs", stage: "生成PDF", needsPdfs: true,
        why: "測定機器の製造者名・機器名（と別記11/22 の点検設備の製造者名）が、ありそうな長さ（15〜16 字）で PDF を止めず全文載り、"
            + "測定機器は 5pt 以上か。短い値は 1 行のまま。★15 字で 7 様式が 422、8 様式が 3.5〜4pt だった（2026-10-07）。"
            + "#22 の検査（社名など 4 様式）は測定機器の欄を見ていなかった",
        // ★本番の実行は様式の組を DEVICE_MAKER_WRAP_PARTS に分けて並べる（2026-10-23）。CI で 1 本 203 秒かかり、
        //   台に分けた CI の待ちを決めていた。★組は 1〜N をここで作る（書き並べると組の抜け＝測らない様式が出うる）
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-device-maker-wrap.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            ...Array.from({ length: DEVICE_MAKER_WRAP_PARTS }, (_, i) => ({
                label: `組 ${i + 1}/${DEVICE_MAKER_WRAP_PARTS}`,
                cmd: ["node", "scripts/check-device-maker-wrap.mjs", "--part", `${i + 1}/${DEVICE_MAKER_WRAP_PARTS}`],
                sentinel: "DEVICE_MAKER_WRAP_OK",
            })),
        ],
    },
    {
        file: "check-heading-row-inputs.mjs", stage: "静的",
        why: "別記の入力画面が「見出し行」（紙では全幅の見出し・route は描かない）に入力欄を出さず、「すべて良にする」も入れないか。"
            + "★入れた値が黙って消えるだけで画面も PDF も正常に見える種類（2026-10-07）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-heading-row-inputs.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-heading-row-inputs.mjs"], sentinel: "HEADING_ROW_INPUTS_OK" },
        ],
    },
    {
        file: "check-soukatsu-not-printed.mjs", stage: "静的",
        why: "総括表の入力画面の「総合判定・備考は印字されません」が実際と食い違っていないか（入力画面 2 つが知らせを出し、"
            + "帳票の route・一括出力が総合判定・総括表の備考を読まない）。★入力欄があるのに紙に出ないことが画面に無かった（2026-10-07）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-soukatsu-not-printed.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-soukatsu-not-printed.mjs"], sentinel: "SOUKATSU_NOT_PRINTED_OK" },
        ],
    },
    {
        file: "check-inspection-type-consistency.mjs", stage: "静的",
        why: "総括表と点検種別の○が違う別記を、出力画面と納品の確認で知らせるか（○がある 16 様式は雛形から導く一覧と照らす）。"
            + "★別記を開いたあとで総括表の種別を変える・複製すると食い違い、本番でも 21 報告書・27 行あった（2026-10-08・総点検 A2）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-inspection-type-consistency.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-inspection-type-consistency.mjs"], sentinel: "INSPECTION_TYPE_CONSISTENCY_OK" },
        ],
    },
    {
        file: "check-match-property-delete.mjs", stage: "静的",
        why: "成約から作った物件（取り消されていないもの）を業者が画面から消せないか。消すと納品できなくなり、作り直しても戻らない"
            + "（2026-10-08・総点検の見直しで見つけた）。削除の入口が増えたら落とす",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-match-property-delete.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-match-property-delete.mjs"], sentinel: "MATCH_PROPERTY_DELETE_OK" },
        ],
    },
    {
        file: "check-unsaved-link-guard.mjs", stage: "静的",
        why: "保存していない入力があるとき、画面の中のリンク（Next の <Link>）で離れる前に確かめるか。"
            + "★beforeunload だけだったので「← 物件一覧に戻る」等で総括表・物件・点検者の入力が黙って消えていた（2026-10-09・総点検 B13）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-unsaved-link-guard.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-unsaved-link-guard.mjs"], sentinel: "UNSAVED_LINK_GUARD_OK" },
        ],
    },
    {
        file: "check-withdrawn-match-notice.mjs", stage: "静的",
        why: "成約が取り消された物件（withdrawn_at）を、物件・総括表・別記入力・出力の画面と物件一覧で知らせ、納品ボタンを出さないか。"
            + "★点検アプリはこの列をどこでも読まず、点検を全部入力したあと納品で初めて INT3b で止まっていた。本番に取り消しは 0 件なので部品を描いて確かめる（2026-10-09・総点検 B3）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-withdrawn-match-notice.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-withdrawn-match-notice.mjs"], sentinel: "WITHDRAWN_MATCH_NOTICE_OK" },
        ],
    },
    {
        file: "check-finalization-error-notice.mjs", stage: "静的",
        why: "確定の状態を読めなかったとき、確定のボタンを黙って消さずに理由を出すか。確定の記録が読めないときに「確定 0 件」にしないか"
            + "（0 件にすると確定済みなのに PDF が止まり、確定ボタンがもう一度出る）。★loadFinalizationState を偽の DB で動かす（2026-10-09・総点検 B5）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-finalization-error-notice.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-finalization-error-notice.mjs"], sentinel: "FINALIZATION_ERROR_NOTICE_OK" },
        ],
    },
    {
        file: "check-finalize-after-cancellation.mjs", stage: "静的",
        why: "解約日を迎えた業者・契約の無い口座（K1）に、確定のボタンの代わりに理由を出すか。PDF・納品の案内が「確定してから」（できないこと）を求めないか。"
            + "確定のあとに建物名などを変えたら確定し直しを案内し、点検票の PDF も確定してからか（K2）。"
            + "★止めるのはマッチング側の DB（20261105090000・業務提携規約 第26条）。★loadFinalizationState を偽の DB で動かす（2026-10-17）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-finalize-after-cancellation.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-finalize-after-cancellation.mjs"], sentinel: "FINALIZE_AFTER_CANCELLATION_OK" },
        ],
    },
    {
        file: "check-itiran-soukatsu-guard.mjs", stage: "静的",
        why: "URL の点検者一覧が URL の総括表のものかを、一覧の階層の外枠（layout）で確かめるか。"
            + "★別記・出力は一覧を ID だけで読んでいて、別の報告書の一覧を URL に組むと保存で soukatsu_id が書き換わった（2026-10-09・総点検 C5）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-itiran-soukatsu-guard.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-itiran-soukatsu-guard.mjs"], sentinel: "ITIRAN_SOUKATSU_GUARD_OK" },
        ],
    },
    {
        file: "check-blank-judgment-sections.mjs", stage: "静的",
        why: "判定が 1 つも入っていない表（その1 だけ入れて続きが空など）を、出力画面と納品の確認で知らせるか。"
            + "総合点検の行・様式まるごと未入力は知らせない（空欄が正しいことがある）。"
            + "★空欄は PDF では正常な見た目なので、どの PDF 検査でも出ない種類（2026-10-06 の納品で 306 行・2026-10-07）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-blank-judgment-sections.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-blank-judgment-sections.mjs"], sentinel: "BLANK_JUDGMENT_SECTIONS_OK" },
        ],
    },
    {
        file: "check-report-readiness.mjs", stage: "静的",
        why: "確定前・出力前の不備チェック。必須（届出者の氏名・住所／名称／所在地／用途／延べ面積／地上階数／点検年月日／設備）が空なら確定のボタンを押せないか、"
            + "注意（「否」「要改善」の不良内容・点検者1の氏名と資格・未入力の様式）は止めずに出すか。総括表の確認画面がプレビューを確定より先に出すか。"
            + "★DB は止めない方針なので、画面の確定ボタンが唯一の止め口（2026-10-19・打合せ #101）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-report-readiness.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-report-readiness.mjs"], sentinel: "REPORT_READINESS_OK" },
        ],
    },
    {
        file: "check-bekki-bulk-good.mjs", stage: "静的",
        why: "様式まるごとの「この様式の空欄をすべて良にする」が、判定が空の行にだけ・見出し行と畳んだ行を除いて入れ、"
            + "機器点検だけのときは総合点検の行に入れないか（総合点検の行は雛形の見出しから導いて照らす）・23 様式の頭にあるか。"
            + "★していない点検に○が付いても正常な見た目なので、どの PDF 検査でも出ない種類（2026-10-19・#101）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki-bulk-good.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki-bulk-good.mjs"], sentinel: "BEKKI_BULK_GOOD_OK" },
        ],
    },
    {
        file: "check-bekki-default-good.mjs", stage: "静的",
        why: "判定の初期値「良」（まだ保存していない様式を開いたら 1 回だけ「すべて良」と同じ処理）が 23 様式すべてで、"
            + "新しい様式だけに入り・印（judgments_defaulted）を保存し・「確かめました」で印を下ろし・出力前の確認が「初期値のまま」と知らせるか。"
            + "★保存済みの様式に入れ直すと、していない点検に○が付く。見ていない行が良のまま出るおそれは確認で知らせる（2026-10-20・録音 102）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-bekki-default-good.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-bekki-default-good.mjs"], sentinel: "BEKKI_DEFAULT_GOOD_OK" },
        ],
    },
    {
        file: "check-defect-phrases.mjs", stage: "生成PDF", needsPdfs: true,
        why: "不良内容・措置内容の候補（src/lib/defect-phrases.ts）が 10 字以内で、別記 23 様式（PC・スマホ）と総括表の入力欄の全部に添えてあり、"
            + "一番長い候補を全行に入れても PDF が 200 で返り・縮まず・1 行で載るか。"
            + "★欄は幅 65pt・6pt 前後しかなく、長い候補は選んだだけで 422（PDF が出ない）か縮小になる（2026-10-19・#101）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-defect-phrases.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-defect-phrases.mjs"], sentinel: "DEFECT_PHRASES_OK" },
        ],
    },
    {
        file: "check-row-label-placement.mjs", stage: "生成PDF", needsPdfs: true,
        why: "入力画面の行（行ラベル表）が、紙の同じ名前の行に印字されるか（別記 23 様式の全行・位置は実際に描かれた所で見る）。"
            + "★行数が偶然そろうと route は黙って描くので、ピクセルでも行ラベル表の検査でも出ない種類"
            + "（別記13 で画面の見出しセルを 1 行と数え、8 行が 1 行下に印字されていた・2026-10-07）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-row-label-placement.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-row-label-placement.mjs"], sentinel: "ROW_LABEL_PLACEMENT_OK" },
        ],
    },
    {
        file: "check-merged-report-size.mjs", stage: "生成PDF", needsPdfs: true,
        why: "結合PDFが納品の上限（Storage 50MB）に収まり、同じフォントの重複をまとめても描画が変わらないか。"
            + "★画面では何も起きず納品のときだけ落ちる種類（26 様式で 88MB・本番で 17 種の物件が納品できなかった #27）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-merged-report-size.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-merged-report-size.mjs"], sentinel: "MERGED_REPORT_SIZE_OK" },
        ],
    },
    {
        file: "check-row-labels.mjs",
        // ★排他。自己診断がソース（ルート/生成物）を一時的に書き換えるので、
        //   他の検査と同時に走らせると壊れた途中状態を読ませてしまう（並列化で実際に踏んだ）。
        exclusive: true, stage: "静的",
        why: "⑧のエラー・警告に出す行ラベルが入力画面と一致しているか。"
            + "フォームの行を1つ増やすと以降が全部1つずれ、業者が**間違った行**を開く（何も出ないより悪い）",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-row-labels.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-row-labels.mjs"], sentinel: "ROW_LABELS_OK" },
        ],
    },
    {
        file: "check-warning-consumers.mjs", stage: "静的",
        why: "サーバが返した警告・エラーを UI が取りこぼしていないか。"
            + "★同じ事故が3回起きている（マージ側の422／個別フォーム14件／納品ボタン）。"
            + "型定義から読むので、BuildResult にフィールドを足せば自動で対象になる",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-warning-consumers.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-warning-consumers.mjs"], sentinel: "WARNING_CONSUMERS_OK" },
        ],
    },
    {
        file: "check-protected-routes.mjs", stage: "静的",
        why: "画面がログインの確認の対象か公開のどちらかに入っているか（2026-10-22）。"
            + "★/inspectors が抜けていて、未ログインでも点検者の登録画面が開いていた。"
            + "★PDF とは無関係だが、scripts/check-* はここに載せる決まり",
        runs: [
            { label: "自己診断", cmd: ["node", "scripts/check-protected-routes.mjs", "--self-test"], sentinel: "SELF_TEST_OK" },
            { cmd: ["node", "scripts/check-protected-routes.mjs"], sentinel: "PROTECTED_ROUTES_OK" },
        ],
    },
    {
        file: "check-nameplate-eval.mjs", stage: "静的",
        why: "銘板の読み取り（src/lib/nameplate-reading.ts）と評価の集計（scripts/nameplate-eval/）の自己診断（2026-10-23）。"
            + "★正誤の決め方・集計が狂うと、危ないモデルを「合格」と読む。★返す形が Claude の制限を外れると本番で毎回 400。"
            + "★2026-10-30: Gemini・GPT の呼び方（偽の返事）・形の確かめ・段階方式の集計も見る。"
            + "★PDF とは無関係だが、scripts/check-* はここに載せる決まり",
        runs: [
            { cmd: ["node", "--experimental-strip-types", "scripts/check-nameplate-eval.mjs"], sentinel: "NAMEPLATE_EVAL_OK" },
        ],
    },
    {
        file: "check-work-minute.mjs", stage: "静的",
        why: "作業中の 1 分ごとの印が、入力・保存・確定・PDF を止めないか（2026-09-27）。"
            + "★送信を待たない・失敗を黙って捨てる・部品が落ちても画面へ伝えない・送るのは物件と総括表だけ。"
            + "★PDF とは無関係だが、scripts/check-* はここに載せる決まり",
        runs: [
            { cmd: ["node", "--experimental-strip-types", "scripts/check-work-minute.mjs"], sentinel: "WORK_MINUTE_OK" },
        ],
    },
    {
        file: "check-pdf-failure-ux.mjs", stage: "挙動",
        why: "422/5xx/壊れた本文/通信断を区別してUIに出すか。納品はfitで止まるか",
        runs: [{ cmd: ["node", "scripts/check-pdf-failure-ux.mjs"], sentinel: "PDF_FAILURE_UX_CHECK_OK" }],
    },
]

/** 検査ではないが、この入口から必ず通す工程 */
const EXTRA_STAGES = [
    {
        name: "字形化け回帰", stage: "インク層",
        why: "型番の字形化けと幅乖離。check-ink-coverage.py が読むPDFもここで作る",
        runs: [
            // ★prep。これは検査ではなく前提（tmp/digit-regression.pdf を作る）。
            //   並列化したら「判定」と check-ink-coverage が先に走って
            //   「先に … を実行すること」で落ちた。ローカルでは前回の tmp/ が
            //   残っていて通っていたので、クリーン環境で初めて出た。
            { label: "生成", cmd: ["node", "scripts/digit-mangling-regression.mjs"], sentinel: null, prep: true },
            { label: "判定", cmd: [PY, "scripts/digit-mangling-regression.py"], sentinel: "DIGIT_MANGLING_REGRESSION_PASSED" },
        ],
    },
    {
        name: "ベースライン照合", stage: "退行", needsPdfs: true,
        why: "長文25様式・現実値25様式のPNG差分（★この端末限定）",
        optional: ".tmp/baseline",
        runs: [{ cmd: [PY, "scripts/baseline.py", "check", "all"], sentinel: "BASELINE_MATCH" }],
    },
]

// ══════════════════════════════════════════════════════════════════
const line = (c = "─") => c.repeat(72)
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`

const run = (cmd) => {
    const t0 = Date.now()
    const r = spawnSync(cmd[0], cmd.slice(1), {
        cwd: ROOT, encoding: "utf8", shell: false,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    })
    // ★stderr を捨てない。生成が失敗したのに気づかず古い成果物を測る事故を踏んでいる
    return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, ms: Date.now() - t0 }
}

/**
 * 非同期版。★並列実行のためだけに足したもので、**実行するコマンドは同一**。
 * 速くする改修は「測るものを減らして速くなる」に転びやすいので、
 * 引数も判定（終了コード＋センチネル）も一切変えていない。
 */
const runAsync = (cmd) => new Promise((resolve) => {
    const t0 = Date.now()
    const p = spawn(cmd[0], cmd.slice(1), {
        cwd: ROOT, shell: false,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    })
    let out = ""
    p.stdout.on("data", (d) => { out += d.toString("utf8") })
    p.stderr.on("data", (d) => { out += d.toString("utf8") })
    p.on("close", (code) => resolve({ code, out, ms: Date.now() - t0 }))
    p.on("error", (e) => resolve({ code: 1, out: String(e), ms: Date.now() - t0 }))
})

/**
 * 同時実行数。CPU数-1（最低2）。★増やしすぎると各検査が遅くなり合計が伸びる。
 * ★CHECK_PDF_CONCURRENCY で上書きできる（2026-10-23）。CI はこの入口のほかに何も動いていないので、
 *   CPU 数そのままにする（.github/workflows/pdf-checks.yml）。手元は既定のまま（1 つ空けて端末を重くしない）。
 */
const CONCURRENCY = (() => {
    const v = Number(process.env.CHECK_PDF_CONCURRENCY)
    return Number.isInteger(v) && v >= 1 ? v : Math.max(2, (os.cpus()?.length ?? 4) - 1)
})()

/**
 * 実行直前にコマンドを確定する。
 *
 * ★cmd に pdfsOf(set) を直接書くと、CHECKS の定義時＝**モジュール読み込み時**に
 *   PDF一覧が固まる。--regen で作るより前なので、tmp/ が空のクリーンな環境では
 *   引数ゼロで起動し「使い方:」を出して exit 2 になる。
 *   ローカルでは前回の tmp/ が残っているため通ってしまい、CI で初めて出た
 *   （実測 2026-07-30: 44件中9件）。＝ まさに「その端末では通るが他では通らない」。
 */
const cmdOf = (r) => (typeof r.cmd === "function" ? r.cmd() : r.cmd)

/** thunk を上限つきで並行実行する（結果の順序は入力順を保つ） */
const parallelMap = async (items, fn, limit) => {
    const out = new Array(items.length)
    let next = 0
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        for (;;) {
            const i = next++
            if (i >= items.length) return
            out[i] = await fn(items[i], i)
        }
    })
    await Promise.all(workers)
    return out
}

/**
 * 生成物の由来を表す指紋。★mtime ではなく内容ハッシュで見る。
 *   mtime だと、フォーマッタや git checkout がファイルに触っただけで
 *   中身が同じでも「古い」と判定され、毎回52秒の再生成を強いられる。
 *   ＝ 守られなくなる検査になる。実際この方式で最初に誤検知した。
 */
const MANIFEST = path.join(ROOT, "tmp", ".pdf-check-sources.json")

const sourceHashes = () => {
    const out = {}
    for (const [dir, match] of SOURCE_GLOBS) {
        const abs = path.join(ROOT, dir)
        if (!fs.existsSync(abs)) continue
        const walk = (d) => {
            for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
                const p = path.join(d, e.name)
                if (e.isDirectory()) { walk(p); continue }
                if (!match(p)) continue
                out[path.relative(ROOT, p).replace(/\\/g, "/")] =
                    createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 16)
            }
        }
        walk(abs)
    }
    return out
}

const diffHashes = (was, now) => {
    const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].sort()
    return keys.filter((k) => was[k] !== now[k])
}

// ── STAGE 0: 孤立検査の検出 ──────────────────────────────────────
const SELF = path.basename(new URL(import.meta.url).pathname)
const onDisk = fs.readdirSync(path.join(ROOT, "scripts"))
    .filter((f) => /^check-.*\.(py|mjs)$/.test(f) && f !== SELF).sort()
const registered = new Set(CHECKS.map((c) => c.file))
const orphans = onDisk.filter((f) => !registered.has(f))
const missing = [...registered].filter((f) => !onDisk.includes(f))

console.log(line("═"))
console.log("STAGE 0  孤立検査の検出")
console.log(`  scripts/ の検査 ${onDisk.length} 本 / 登録簿 ${registered.size} 本`)
if (orphans.length || missing.length) {
    for (const f of orphans) console.log(`  ★孤立: ${f} … CHECKS に登録されておらず、この入口から走らない`)
    for (const f of missing) console.log(`  ★欠落: ${f} … CHECKS にあるが scripts/ に無い`)
    console.log("\n  検査を足したら CHECKS にも登録すること。登録しないと誰も走らせない。")
    process.exit(1)
}
console.log("  孤立0 / 欠落0")

const ALL = [...CHECKS, ...EXTRA_STAGES]

// ── 台に分ける（--shard k/n）──────────────────────────────────────
/**
 * ★CI で検査を n 台に分けて同時に流す（2026-10-23）。1 台（4 コア）では仕事の総量（約 1,150 秒）で
 *   時間が決まり、同時実行数を増やしても縮まらない（並列の相はすでに CPU を使い切っている）。
 * ★分ける単位は項目（CHECKS の 1 つ）。同じ項目の自己診断と本番は同じ台で流す。
 * ★前提（prep）の実行は、受け持たない台でも流す。他の項目がその生成物を読む
 *   （字形化け回帰 → check-ink-coverage.py）。
 * ★網羅の担保: 各台は「どの項目を受け持ち、どう終わったか」を --report に書き、
 *   まとめの段（--verify-shards）が「全部の項目がちょうど 1 台で流れた・台が欠けていない」を確かめる。
 *   ＝ 振り分けや台の数を誤っても「どこでも流れなかった検査」が緑に紛れない。
 * ★振り分けの重みは、実行単位ごとの CI の実測（秒）。外れても遅くなるだけで、流れない検査は出ない。
 *   ・CI のログの「OK  [段] ラベル (秒)」をそのまま写す（2026-10-23・master 077afb7・4 並列。5 秒以上のものだけ）。
 *     手元の実測（2026-10-23）で振り分けたら CI では重さの比が違い、3 台目が他より最大 1 分 20 秒長かった（3 回中 2 回）
 *   ・載っていない実行単位は 1 秒とみなす。排他の項目は 1 本ずつ流れるので 4 倍に数える
 *   ・製造者名の検査（check-device-maker-wrap.mjs）は、組に分けた #107 の CI（306c1ba）の実測。
 *     ★組に分けると、組ごとの起動と同時に流れる分だけ合計が増える（1 本 203 秒 → 4 組の合計 297 秒）。
 *       1 本の時間を組の数で割った見込み（各 51 秒）では、その台だけ 30 秒ほど長くなった
 *   ★台が大きくずれてきたら、CI のログから写し直す
 */
const COST_SECONDS = {
    "check-warning-field-labels.mjs (組 1/4)": 112, "check-device-rows.mjs (自己診断)": 104, "check-houkoku-layout.mjs (自己診断)": 103,
    "check-device-rows.mjs": 89, "check-warning-field-labels.mjs (組 2/4)": 88, "check-row-label-placement.mjs (自己診断)": 85,
    "check-row-label-placement.mjs": 81, "check-warning-field-labels.mjs (組 4/4)": 77,
    "check-warning-field-labels.mjs (組 3/4)": 74, "check-warning-field-labels.mjs (自己診断)": 64,
    "check-soukatu-marks.mjs (自己診断)": 63, "check-choice-mismatch-warning.mjs": 59, "check-defect-phrases.mjs": 55,
    "check-shrink-warning.mjs": 53, "check-device-maker-wrap.mjs (組 1/4)": 72, "check-device-maker-wrap.mjs (組 2/4)": 81,
    "check-device-maker-wrap.mjs (組 3/4)": 75, "check-device-maker-wrap.mjs (組 4/4)": 68,
    "check-device-maker-wrap.mjs (自己診断)": 52, "check-merged-report-size.mjs (自己診断)": 43,
    "check-condense-min-size.mjs (自己診断)": 36, "check-device-table.mjs (自己診断)": 36, "check-small-font-wrap.mjs (自己診断)": 33,
    "check-device-table.mjs": 33, "check-small-font-wrap.mjs": 29, "check-soukatu-row-warnings.mjs (自己診断)": 28,
    "check-bekki2-hose-row.mjs (自己診断)": 19, "check-autotest-rows.mjs (自己診断)": 15, "check-autotest-rows.mjs": 6, "check-fit-error.mjs": 17, "check-defect-phrases.mjs (自己診断)": 17,
    "check-soukatu-marks.mjs": 16, "check-houkoku-layout.mjs": 15, "check-row-cells.py (自己診断)": 15,
    "check-below-min.py (自己診断)": 14, "check-merged-report-size.mjs": 14, "check-printed-overlap.py (stress)": 11,
    "check-printed-overlap.py (realistic)": 11, "check-bekki2-hose-row.mjs": 11, "check-condense-min-size.mjs": 10,
    "check-soukatsu-details.mjs (自己診断)": 10, "check-numeric-rows-declaration.py (自己診断)": 9,
    "check-soukatu-row-warnings.mjs": 8, "check-kinsoku.mjs": 8, "check-choice-clearance.py (自己診断)": 7,
    "check-overflow.py (stress)": 7, "check-below-min.py": 6, "check-start-on-rule.py (stress)": 6,
    "check-start-on-rule.py (realistic)": 6, "check-overflow.py (realistic)": 6, "check-soukatsu-details.mjs": 6,
    "check-row-cells.py": 5, "check-truncation.py (stress)": 5,
}
/** 実行単位のラベル（ログ・--report・COST_SECONDS で同じものを使う） */
const labelOf = (c, r) => (r.label ? `${c.file ?? c.name} (${r.label})` : c.file ?? c.name)
const costOf = (label) => COST_SECONDS[label] ?? 1
const nameOf = (c) => c.file ?? c.name
const loadOf = (c) => c.runs.filter((r) => !r.prep).reduce((s, r) => s + costOf(labelOf(c, r)), 0) * (c.exclusive ? 4 : 1)

/** 項目 → 受け持つ台（1〜n）。重い順に、いちばん空いている台へ（同じなら番号の小さい台）。何度呼んでも同じ結果 */
function planShards(entries, n) {
    const load = new Array(n).fill(0)
    const owner = new Map()
    const order = [...entries].sort((a, b) => loadOf(b) - loadOf(a) || nameOf(a).localeCompare(nameOf(b)))
    for (const c of order) {
        const k = load.indexOf(Math.min(...load))
        load[k] += loadOf(c)
        owner.set(nameOf(c), k + 1)
    }
    return { owner, load }
}

const argAfter = (flag) => {
    const i = process.argv.indexOf(flag)
    return i >= 0 ? process.argv[i + 1] ?? "" : null
}
const SHARD = (() => {
    const v = argAfter("--shard")
    if (v === null) return null
    const m = /^(\d+)\/(\d+)$/.exec(v)
    if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) {
        console.log(`★--shard は 2/3 のように「何台目/何台に分けるか」で書く: ${v}`)
        process.exit(2)
    }
    return { k: Number(m[1]), n: Number(m[2]) }
})()
const REPORT = argAfter("--report")
const VERIFY_DIR = argAfter("--verify-shards")
const PLAN = SHARD ? planShards(ALL, SHARD.n) : null
const mine = (c) => !PLAN || PLAN.owner.get(nameOf(c)) === SHARD.k

if (VERIFY_DIR !== null) verifyShards(VERIFY_DIR)

/**
 * 全部の台の記録（--report）を突き合わせる。★これが通らない限り、台に分けた CI は緑にならない。
 *   ・台の番号が 1〜n でそろっている（欠けた台・重なった台が無い）
 *   ・全部の項目が、ちょうど 1 台で受け持たれている（どこでも流れなかった項目が無い）
 *   ・受け持った項目は、実行単位をすべて流して全部通っている
 *   ・飛ばしてよいのは、ベースライン照合（--skip-baseline）と、端末に無い任意の項目だけ
 */
function verifyShards(dir) {
    const problems = []
    const files = fs.existsSync(dir)
        ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".json")).map((f) => path.join(dir, f))
        : []
    const reports = files.map((f) => JSON.parse(fs.readFileSync(f, "utf8")))
    console.log(line("═"))
    console.log(`台の記録の突き合わせ: ${reports.length} 台分（${dir}）`)
    if (reports.length === 0) problems.push("台の記録が 1 つも無い")
    const ns = [...new Set(reports.map((r) => r.n))]
    if (ns.length > 1) problems.push(`台の数がそろっていない: ${ns.join("・")}`)
    const n = ns[0] ?? 0
    const ks = reports.map((r) => r.k).sort((a, b) => a - b)
    const want = Array.from({ length: n }, (_, i) => i + 1)
    if (JSON.stringify(ks) !== JSON.stringify(want)) problems.push(`台の番号が 1〜${n} でそろっていない: ${ks.join(",")}`)
    const defs = new Map(ALL.map((c) => [nameOf(c), c]))
    if (defs.size !== ALL.length) problems.push("項目の名前が重なっている（台の突き合わせができない）")
    const seen = new Map()
    for (const r of reports) {
        for (const e of r.entries) {
            if (seen.has(e.name)) problems.push(`${e.name} を 2 台が受け持った（台 ${seen.get(e.name)} と ${r.k}）`)
            seen.set(e.name, r.k)
            const def = defs.get(e.name)
            if (!def) { problems.push(`知らない項目: ${e.name}`); continue }
            if (e.state === "SKIP") {
                const okSkip = (e.reason === "skip-baseline" && e.name === "ベースライン照合") || (e.reason === "optional-missing" && def.optional)
                if (!okSkip) problems.push(`${e.name} が飛ばされた（理由: ${e.reason}）`)
            } else {
                if (e.units.length !== def.runs.length) problems.push(`${e.name}: 実行単位が ${def.runs.length} 本のはずが ${e.units.length} 本`)
                for (const u of e.units) if (!u.ok) problems.push(`${u.label} が通っていない`)
            }
        }
    }
    for (const name of defs.keys()) if (!seen.has(name)) problems.push(`★どの台でも流れていない: ${name}`)
    if (problems.length) {
        for (const p of problems) console.log(`  ★${p}`)
        console.log("\nCHECK_PDF_SHARDS_FAILED")
        process.exit(1)
    }
    console.log(`  ${n} 台で ${seen.size} 項目すべてを、ちょうど 1 回ずつ流した`)
    console.log("\nCHECK_PDF_SHARDS_OK")
    process.exit(0)
}

if (SHARD) {
    const own = ALL.filter(mine)
    console.log(`台 ${SHARD.k}/${SHARD.n}: 受け持つ項目 ${own.length} / 全 ${ALL.length}（4 並列での見込み ${PLAN.load.map((l) => `${Math.round(l / 4)}秒`).join("・")}）`)
}

if (LIST_ONLY) {
    console.log(line())
    for (const c of ALL) {
        if (!mine(c)) continue
        console.log(`  [${c.stage}] ${c.file ?? c.name} — ${c.why}`)
        for (const r of c.runs) console.log(`      ${r.label ? r.label + ": " : ""}${cmdOf(r).join(" ")}`)
    }
    process.exit(0)
}

// ── STAGE 1: 生成と鮮度 ─────────────────────────────────────────
console.log(line("═"))
console.log("STAGE 1  生成物の鮮度")
const t0All = Date.now()
if (REGEN) {
    // ★並行に作り、結果は並べた順に出す。1 本でも失敗したら止める（古い生成物を測らない）
    const report = (g, r) => {
        console.log(`  ${r.code === 0 ? "OK  " : "★NG "} ${g} (${secs(r.ms)})`)
        if (r.code !== 0) { console.log(r.out.split("\n").slice(-15).join("\n")); process.exit(1) }
    }
    const first = await parallelMap(GENERATORS, (g) => runAsync(["node", g]), CONCURRENCY)
    GENERATORS.forEach((g, i) => report(g, first[i]))
    for (const g of GENERATORS_AFTER) report(g, run(["node", g]))
    // ★どのソースから作った生成物かを残す。次回以降はこれと突き合わせて鮮度を見る
    fs.writeFileSync(MANIFEST, JSON.stringify({ hashes: sourceHashes() }, null, 2), "utf8")
    console.log(`  由来を記録: ${path.relative(ROOT, MANIFEST)}`)
} else {
    const pdfs = [...pdfsOf("stress"), ...pdfsOf("realistic")]
    if (pdfs.length === 0) {
        console.log("  ★生成PDFが1つも無い。--regen を付けて実行すること")
        process.exit(1)
    }
    if (!fs.existsSync(MANIFEST)) {
        console.log("  ★生成物の由来が記録されていない（tmp/.pdf-check-sources.json が無い）")
        console.log("    どのソースから作られたPDFか分からないまま測ることになる。--regen を付けて実行すること")
        process.exit(1)
    }
    const was = JSON.parse(fs.readFileSync(MANIFEST, "utf8")).hashes
    const changed = diffHashes(was, sourceHashes())
    if (changed.length > 0) {
        console.log(`  ★生成後にソースが ${changed.length} 件変わっている:`)
        for (const f of changed.slice(0, 10)) console.log(`      ${f}`)
        if (changed.length > 10) console.log(`      … 他 ${changed.length - 10} 件`)
        console.log("    古いPDFを測ると『古いものを測って緑』になる。--regen を付けて実行すること")
        process.exit(1)
    }
    console.log(`  OK   長文 ${pdfsOf("stress").length} 件 / 現実値 ${pdfsOf("realistic").length} 件、生成時のソースと一致`)
}

// ── STAGE 2: 検査 ───────────────────────────────────────────────
console.log(line("═"))
console.log("STAGE 2  検査")
const results = []
let failed = 0

/**
 * ★実行単位を平らに並べて並行実行する。
 *
 *   同じスクリプトの「自己診断」と本番、長文セットと現実値セットは互いに独立で、
 *   順番に走らせる理由が無かった（実測 245秒のうち最長の1件は31秒）。
 *   ＝ 逐次であること自体が所要時間の主因。
 *
 * ★変えていないもの: 実行するコマンド・引数・判定（終了コード＋センチネル）・
 *   出力の順序（結果は入力順に並べ直してから出す）。
 *   速くする改修は「測るものを減らして速くなる」に転びやすい。圧縮の前後で
 *   全件の結果が一致することを必ず確かめること。
 *
 * ★書き込みの競合が無いこと: 各検査は生成済みPDFを**読む**だけ。
 *   一時PDFを書くもの（check-fit-error / check-shrink-warning /
 *   check-choice-mismatch-warning / digit-mangling-regression）は
 *   出力先が互いに違う。
 */
const units = []
const exclusiveUnits = []
const prepUnits = []
/** この台が受け持った項目（--report に書く） */
const handled = []
for (const c of ALL) {
    const name = c.file ?? c.name
    if (!mine(c)) {
        // ★受け持たない項目でも、前提（prep）だけは流す（他の項目がその生成物を読む）
        for (const r of c.runs.filter((r) => r.prep)) {
            prepUnits.push({ stage: c.stage, label: `${name} (${r.label}・前提のみ)`, r, entry: null })
        }
        continue
    }
    if (c.optional && !fs.existsSync(path.join(ROOT, c.optional))) {
        console.log(`  SKIP [${c.stage}] ${name} … ${c.optional} が無い（この端末では未登録）`)
        results.push({ name, ms: 0, state: "SKIP" })
        handled.push({ name, state: "SKIP", reason: "optional-missing", units: [] })
        continue
    }
    if (SKIP_BASELINE && name === "ベースライン照合") {
        console.log(`  ★除外 [${c.stage}] ${name} … --skip-baseline が指定されています`)
        console.log("       画素比較は人が差分を見て承認する検査なので CI では走らせません。")
        console.log("       ★ローカルで npm run check:pdf を通すこと。pre-push フックが鮮度を見張っています。")
        results.push({ name, ms: 0, state: "SKIP" })
        handled.push({ name, state: "SKIP", reason: "skip-baseline", units: [] })
        continue
    }
    const entry = { name, state: "RAN", units: [] }
    handled.push(entry)
    for (const r of c.runs) {
        const u = { stage: c.stage, label: labelOf(c, r), r, entry }
        ;(r.prep ? prepUnits : c.exclusive ? exclusiveUnits : units).push(u)
    }
}
console.log(`  同時実行 ${CONCURRENCY} 並列 / 前提 ${prepUnits.length} 件 → 排他 ${exclusiveUnits.length} 件 → 並行 ${units.length} 件`)
// ★排他の相を先に直列で回す。ソースを書き換える自己診断が他の検査と重なると、
//   書き換わった途中状態を読ませてしまう（並列化した直後に check-row-labels が
//   「生成物が一致しない」で落ちて発覚した）。
const doneEx = []
// ★prep（他の検査の前提を作るもの）を最初に。並列化すると消費側が先に走る
for (const u of prepUnits) doneEx.push({ u, res: await runAsync(cmdOf(u.r)) })
for (const u of exclusiveUnits) doneEx.push({ u, res: await runAsync(cmdOf(u.r)) })
// ★並行の相は重い実行単位から始める（2026-10-23）。並べた順のままだと、最後の方にある重い 1 本
//   （CI で 203 秒）が遅れて始まり、それだけが残って台の時間を延ばしていた。
//   ★流す順を変えるだけで、流すもの・判定・結果を出す順（並べた順）は変えない。並行の相の実行単位は互いに独立
const heavyFirst = units.map((u, i) => ({ u, i })).sort((a, b) => costOf(b.u.label) - costOf(a.u.label) || a.i - b.i)
const ran = await parallelMap(heavyFirst, async ({ u, i }) => ({ u, i, res: await runAsync(cmdOf(u.r)) }), CONCURRENCY)
const done = [...doneEx, ...ran.sort((a, b) => a.i - b.i)]
for (const { u, res } of done) {
    const codeOk = res.code === 0
    const sentOk = u.r.sentinel === null || res.out.includes(u.r.sentinel)
    const ok = codeOk && sentOk
    if (!ok) failed += 1
    const why = !codeOk ? `exit=${res.code}` : !sentOk ? `センチネル ${u.r.sentinel} が出力に無い` : ""
    console.log(`  ${ok ? "OK  " : "★NG "} [${u.stage}] ${u.label} (${secs(res.ms)}) ${why}`)
    u.entry?.units.push({ label: u.label, ok })
    if (!ok) {
        for (const l of res.out.split(/\r?\n/).filter(Boolean).slice(-20)) console.log(`        ${l}`)
    }
    results.push({ name: u.label, ms: res.ms, state: ok ? "OK" : "NG" })
}

// ── まとめ ──────────────────────────────────────────────────────
console.log(line("═"))
const total = Date.now() - t0All
const slow = [...results].sort((a, b) => b.ms - a.ms).slice(0, 5)
console.log(`所要 ${secs(total)} / 実行 ${results.length} 件 / 失敗 ${failed} 件`)
console.log("  遅い順: " + slow.map((r) => `${r.name} ${secs(r.ms)}`).join(" / "))
if (REPORT) {
    fs.mkdirSync(path.dirname(path.resolve(ROOT, REPORT)), { recursive: true })
    fs.writeFileSync(path.resolve(ROOT, REPORT), JSON.stringify({ k: SHARD?.k ?? 1, n: SHARD?.n ?? 1, skipBaseline: SKIP_BASELINE, entries: handled }, null, 2), "utf8")
    console.log(`  記録: ${REPORT}（受け持った項目 ${handled.length}）`)
}
if (failed > 0) {
    console.log("\nCHECK_PDF_FAILED")
    process.exit(1)
}
console.log("\nCHECK_PDF_ALL_OK")
