# NUMERIC_ROWS の宣言が実装・テンプレートと合っているかを検査する。
#
# ■ なぜこの検査が要るか
#   宣言は「テストデータのどのセルに数値を入れるか」を決める。ここが嘘だと、
#   現実値セット（＝合否の基準）が偽の値で埋まり、その範囲について
#   切り詰め検査もはみ出し検査も**空振りしたまま緑**になる。実際そうなっていた:
#   推論に頼っていたときは 100セル/14様式が "0.45" で、bekki2 の page3 は
#   drawResultRows の startIndex=22 を無視していたため 22行ずれた場所に入っていた。
#
# ■ 検査すること
#   1. drawResultRows を使う様式は必ず NUMERIC_ROWS を宣言している
#      （数値欄が無いなら空の宣言。「宣言が無い＝未分類」を空と混同しない）
#   2. 宣言した行の内容セルに、テンプレートが実際に何かを刷り込んでいる
#      ★数値欄と判断した根拠は「単位が刷り込まれている」こと。刷り込みが何も無い
#        セルを数値欄と宣言しているなら、その根拠が無い＝分類の誤り
#   3. 宣言したキーがそのルートの payload に存在する
#   4. ★共通ベースの 22 様式: 内容のセルに何か刷ってある行は、スマホの画面で欄をはじめから開いておく
#      （src/lib/bekki-content-rows.ts・2026-12-26）。畳んだままだと「種接地」だけが紙に残っても気づけない。
#      見出し行と、選ぶ欄（src/lib/bekki-choice-rows.ts・いつも開いている）は除く
#   5. ★画面の欄の名前に出す単位（BEKKI_UNIT_NAMES・「数字（MPa）」）が、紙の刷り込みと同じ（2026-12-26）。
#      単位を間違えると、kg の欄に L の数字を書かせてしまう。2〜3 個に分かれる行（電圧と電流・ホースなど）は欄ごとに名前が付くので、ここには無い
#
# 使い方: python scripts/check-numeric-rows-declaration.py [--self-test]
import glob
import io
import os
import re
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from classify_numeric_rows_lib import printed_by_row  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")


def declared(src):
    m = re.search(r"export const NUMERIC_ROWS[^=]*=\s*\{([\s\S]*?)\n\}", src) \
        or re.search(r"export const NUMERIC_ROWS[^=]*=\s*(\{\})", src)
    if not m:
        return None
    out = {}
    for mm in re.finditer(r"(page\d+_rows)\s*:\s*\[([^\]]*)\]", m.group(1)):
        out[mm.group(1)] = [int(x) for x in re.findall(r"\d+", mm.group(2))]
    return out


def run():
    problems = []
    total = 0
    for route in sorted(glob.glob("src/app/api/*-pdf/route.ts")):
        src = io.open(route, encoding="utf-8").read()
        name = os.path.basename(os.path.dirname(route))
        uses = "drawResultRows(" in src
        dec = declared(src)
        if uses and dec is None:
            problems.append(f"{name}: drawResultRows を使うのに NUMERIC_ROWS の宣言が無い")
            continue
        if not dec:
            continue
        printed = printed_by_row(route)          # (key, payload添字) -> 刷り込み文字列
        for key, idxs in dec.items():
            for i in idxs:
                total += 1
                if (key, i) not in printed:
                    problems.append(f"{name}: {key}[{i}] を数値欄と宣言しているが、その行が実装に無い")
                    continue
                if not printed[(key, i)]:
                    problems.append(
                        f"{name}: {key}[{i}] を数値欄と宣言しているが、"
                        f"テンプレートはそのセルに何も刷り込んでいない（単位が無い＝根拠が無い）",
                    )
    return problems, total


CONTENT_ROWS = "src/lib/bekki-content-rows.ts"


def rows_table(src, name):
    """TypeScript の表（API のパス → page{n}_rows → 添字）を読む"""
    m = re.search(r"export const " + name + r"\b[^=]*=\s*\{([\s\S]*?)\n\}", src)
    if not m:
        raise SystemExit(f"★{name} が見つからない（書き方が変わった）")
    out = {}
    for route, body in re.findall(r'"/api/([\w.-]+)":\s*\{(.*)\},?$', m.group(1), re.M):
        out[route] = {k: [int(x) for x in re.findall(r"\d+", v)] for k, v in re.findall(r"(page\d_rows):\s*\[([^\]]*)\]", body)}
    return out


def choice_rows():
    src = io.open("src/lib/bekki-choice-rows.ts", encoding="utf-8").read()
    body = re.search(r"export const BEKKI_CHOICE_ROWS\b[^=]*=\s*\{([\s\S]*?)\n\}", src).group(1)
    out = {}
    for part in re.split(r'(?=^    "/api/)', body, flags=re.M):
        m = re.match(r'\s*"/api/([\w.-]+)"', part)
        if not m:
            continue
        for key, inner in re.findall(r"(page\d_rows):\s*\{((?:[^{}]|\{[^{}]*\}|\{(?:[^{}]|\{[^{}]*\})*\})*)\}", part):
            out.setdefault(m.group(1), {}).setdefault(key, set()).update(int(x) for x in re.findall(r"(?:^|[\s,{])(\d+):", inner))
    return out


def row_labels():
    src = io.open("src/lib/bekki-row-labels.ts", encoding="utf-8").read()
    out = {}
    for form, body in re.findall(r'^    "別記様式第([^"]+)": \{([\s\S]*?)^    \},?$', src, re.M):
        out[form] = {k: re.findall(r'"((?:[^"\\]|\\.)*)"', v) for k, v in re.findall(r"(page\d_rows): \[([\s\S]*?)\]", body)}
    return out


def content_rows_problems(src):
    """刷り込みのある行が、画面で開いておく行に入っているか"""
    problems, seen = [], 0
    opened = [rows_table(src, n) for n in ("BEKKI_UNIT_ROWS", "BEKKI_PRINTED_TEXT_ROWS", "BEKKI_LIKELY_ROWS")]
    choices, labels = choice_rows(), row_labels()
    for name in opened[0]:
        form = re.search(r"bekki(\d+(?:-\d)?)-pdf$", name).group(1).replace("-", "の")
        printed = printed_by_row(f"src/app/api/{name}/route.ts")
        if not printed:
            problems.append(f"{name}: 雛形の刷り込みを測れない")
        for (key, i), text in sorted(printed.items()):
            label = labels[form][key][i]
            if not text or "見出し行" in label or i in choices.get(name, {}).get(key, ()):
                continue
            seen += 1
            if not any(i in t.get(name, {}).get(key, []) for t in opened):
                problems.append(f"{name}: {key}[{i}]「{label}」は紙に「{text}」と刷ってあるのに、スマホの画面で欄を畳んでいる")
    return problems, seen


def plain_unit(text):
    """刷り込みから、単位でない字（設定圧力・作動圧力・種類を書く括弧）と書き方の違いを除く"""
    t = unicodedata.normalize("NFKC", text)
    t = re.sub(r"\(泡第[^)]*\)", "", t)
    t = re.sub(r"\s|設定圧力|作動圧力|[()]", "", t)
    # 水量の「m3」は、上付きの 3 が別の行として読めて「mP3」になる（P は雛形の飾りの字）
    return {"mP3": "m3"}.get(t, t)


def unit_names_problems(src):
    """画面の欄の名前に出す単位が、紙の刷り込みと同じか"""
    m = re.search(r"export const BEKKI_UNIT_NAMES\b[^=]*=\s*\{([\s\S]*?)\n\}", src)
    if not m:
        raise SystemExit("★BEKKI_UNIT_NAMES が見つからない（書き方が変わった）")
    problems, seen = [], 0
    for name, body in re.findall(r'"/api/([\w.-]+)":\s*\{(.*)\},?$', m.group(1), re.M):
        printed = printed_by_row(f"src/app/api/{name}/route.ts")
        for key, inner in re.findall(r"(page\d_rows):\s*\{([^}]*)\}", body):
            for i, unit in re.findall(r'(\d+):\s*"([^"]+)"', inner):
                seen += 1
                text = printed.get((key, int(i))) or ""
                kind = next((k for k in ("設定圧力", "作動圧力") if k in unit), None)
                if plain_unit(unit) != plain_unit(text):
                    problems.append(f"{name}: {key}[{i}] の単位を画面で「{unit}」と出すが、紙の刷り込みは「{text}」")
                elif (kind or "") != next((k for k in ("設定圧力", "作動圧力") if set(k) <= set(text)), ""):
                    problems.append(f"{name}: {key}[{i}] は紙の刷り込みが「{text}」なのに、画面の欄の名前が「{unit}」")
    return problems, seen


def self_test():
    """★宣言を壊したら落ちることを確かめる（両方向）。"""
    problems, total = run()
    if problems:
        print("自己診断: 現状が既にNG（陰性対照が成立しない）")
        for p in problems:
            print("   ", p)
        return 1
    # 刷り込みが何も無い行を数値欄として足すと落ちるか
    route = "src/app/api/generate-jidou-kasai-houchi-bekki11-1-pdf/route.ts"
    orig = io.open(route, encoding="utf-8").read()
    try:
        # page1_rows[4] は「刷り込みなし」と分類した行（＝数値欄ではない）
        # ★宣言の中身を直書きしない。宣言は増減するので、リテラルで当てると
        #   「宣言を1件足しただけで自己診断が落ちる」になる（実際に踏んだ）。
        m = re.search(r"\n(\s*)page1_rows:\s*\[([^\]]*)\]", orig)
        if not m:
            print("自己診断: 変異を当てる宣言が見つからない（書式が変わった）")
            return 1
        mutated = orig[:m.start(2)] + "4, " + orig[m.start(2):]
        io.open(route, "w", encoding="utf-8", newline="").write(mutated)
        after, _ = run()
        if not any("page1_rows[4]" in p for p in after):
            print("自己診断: 根拠の無い行を数値欄に足しても検出できない")
            return 1
    finally:
        io.open(route, "w", encoding="utf-8", newline="").write(orig)
    print(f"  陰性対照: 現状の宣言 {total} 行 → 問題なし")
    print("  陽性対照: 刷り込みの無い行を数値欄に足す → 検出")
    content = io.open(CONTENT_ROWS, encoding="utf-8").read()
    if content_rows_problems(content)[0]:
        print("自己診断: 開いておく行が既にNG（陰性対照が成立しない）")
        return 1
    for label, before, after in [
        ("「種接地」の行を画面で畳む", "page1_rows: [0, 16]", "page1_rows: [0]"),
        ("単位の刷ってある行を画面で畳む", "page1_rows: [2, 12, 14], page2_rows: [8, 11]", "page1_rows: [2, 14], page2_rows: [8, 11]"),
    ]:
        if before not in content or not content_rows_problems(content.replace(before, after))[0]:
            print(f"自己診断: {label} → 検出できない")
            return 1
        print(f"  陽性対照: {label} → 検出")
    if unit_names_problems(content)[0]:
        print("自己診断: 単位の名前が既にNG（陰性対照が成立しない）")
        for p in unit_names_problems(content)[0]:
            print("   ", p)
        return 1
    for label, before, after in [
        ("kg の行を L と出す", '12: "kg"', '12: "L"'),
        ("設定圧力の行を作動圧力と出す", '11: "設定圧力（MPa）"', '11: "作動圧力（MPa）"'),
        ("L/min の行を MPa と出す", '27: "L/min"', '27: "MPa"'),
    ]:
        if before not in content or not unit_names_problems(content.replace(before, after, 1))[0]:
            print(f"自己診断: {label} → 検出できない")
            return 1
        print(f"  陽性対照: {label} → 検出")
    print("SELF_TEST_OK")
    return 0


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    problems, total = run()
    more, seen = content_rows_problems(io.open(CONTENT_ROWS, encoding="utf-8").read())
    units, named = unit_names_problems(io.open(CONTENT_ROWS, encoding="utf-8").read())
    problems += more + units
    print(f"NUMERIC_ROWS の宣言 {total} 行・画面で開いておく行（刷り込みのある {seen} 行）・欄の名前に出す単位 {named} 行を検査")
    if problems:
        print("★NG:")
        for p in problems:
            print("   ", p)
        sys.exit(1)
    print("NUMERIC_ROWS_DECLARATION_OK")
