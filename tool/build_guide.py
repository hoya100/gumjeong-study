"""개념 정리 페이지 만들기.

data/*.json 문제와 해설을 과목별 읽는 페이지(guide/<과목>.html)로 바꿔요.
퀴즈 화면은 JS로 그려서 검색 엔진이나 AI 검색이 내용을 잘 못 읽어요.
이 페이지들은 처음부터 글이 들어 있는 HTML이라 검색·인용이 잘 돼요.

문제나 해설을 고친 뒤에는 이 스크립트를 다시 돌려 주세요.
    python3 tool/build_guide.py
"""
import html
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE_URL = "https://hoya100.github.io/gumjeong-study/"
OUT = ROOT / "guide"

config = json.loads((ROOT / "data/config.json").read_text(encoding="utf-8"))
SITE = config["siteName"]
VERSION = re.search(r"style\.css\?v=(\d+)", (ROOT / "index.html").read_text(encoding="utf-8")).group(1)

INTRO = {
    "korean": "음운 변동, 높임 표현, 문학 표현 방법, 토론과 협상처럼 국어 시험에 자주 나오는 개념을 문제와 함께 정리했어요.",
    "math": "다항식, 방정식과 부등식, 도형의 방정식, 집합과 명제, 함수, 경우의 수를 풀이 과정과 함께 정리했어요.",
    "english": "자주 나오는 어휘, 문법, 생활 영어 표현을 뜻과 쓰임 위주로 정리했어요.",
    "history": "선사 시대부터 대한민국의 발전까지, 사건이 왜 일어났고 다음 사건으로 어떻게 이어지는지 흐름으로 정리했어요.",
}

e = html.escape


def split_explanation(text):
    """해설 본문과 마지막 '흐름/구별' 한 줄을 나눠요. 화살표 이모지는 빼요."""
    parts = text.split("\n\n")
    tip = None
    m = re.match(r"^\s*👉\s*([^:]+):\s*(.+)$", parts[-1].strip(), re.S)
    if m:
        tip = (m.group(1).strip(), m.group(2).strip())
        parts = parts[:-1]
    elif parts[-1].strip().startswith("👉"):
        tip = ("정리", parts[-1].strip().lstrip("👉").strip())
        parts = parts[:-1]
    body = [p.strip() for p in parts if p.strip()]
    return body, tip


def tip_html(tip):
    if not tip:
        return ""
    label, value = tip
    if label == "흐름" and "→" in value:
        steps = "".join("<li>" + e(s.strip()) + "</li>" for s in value.split("→"))
        return '<div class="g-tip"><p class="g-tip-label">흐름</p><ol class="tip-flow">' + steps + "</ol></div>"
    if label not in ("구별", "정리"):
        value, label = label + ": " + value, "정리"
    return '<div class="g-tip"><p class="g-tip-label">' + e(label) + "</p><p>" + e(value) + "</p></div>"


def item_html(q):
    body, tip = split_explanation(q.get("explanation", ""))
    paras = "".join("<p>" + e(p) + "</p>" for p in body)
    if q.get("type") == "order":
        steps = "".join("<li>" + e(s) + "</li>" for s in q["items"])
        return (
            '<article class="g-item g-order" id="' + e(q["id"]) + '">'
            '<h3>사건 순서</h3><ol class="g-steps">' + steps + "</ol>"
            + paras + tip_html(tip) + "</article>"
        )
    answer = q["choices"][q["answer"]]
    return (
        '<article class="g-item" id="' + e(q["id"]) + '">'
        "<h3>" + e(q["question"]) + "</h3>"
        '<p class="g-answer"><span>답</span>' + e(answer) + "</p>"
        + paras + tip_html(tip) + "</article>"
    )


def page(title, description, path, body):
    url = BASE_URL + path
    return f"""<!DOCTYPE html>
<!-- © 2026 {e(SITE)}. All rights reserved.
     이 페이지는 tool/build_guide.py로 만들어요. 직접 고치지 말고 data/*.json을 고친 뒤 다시 만들어 주세요. -->
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{e(title)}</title>
  <meta name="description" content="{e(description)}">
  <meta name="copyright" content="© 2026 {e(SITE)}. All rights reserved.">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="{e(SITE)}">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(description)}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{BASE_URL}og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet">
  <script>
    try {{ document.documentElement.dataset.theme = localStorage.getItem("theme") === '"light"' ? "light" : "dark"; }}
    catch (e) {{ document.documentElement.dataset.theme = "dark"; }}
  </script>
  <link rel="stylesheet" href="../style.css?v={VERSION}">
</head>
<body>
  <div class="wrap guide">
    <header class="home-top">
      <a class="eyebrow g-home" href="../">{e(SITE)}</a>
      <a class="g-quiz-link" href="../">퀴즈 풀기</a>
    </header>
{body}
    <footer class="about">
      <p class="about-short">{e(config["aboutShort"])}</p>
      <p class="about-meta">이 사이트의 문제, 해설, 디자인, 코드를 허락 없이 복제·재배포하거나 상업적으로 이용하는 것, AI 학습용으로 수집하는 것을 금지해요. 공부하려고 읽고, 링크를 공유하거나 출처를 밝혀 인용하는 건 환영이에요.</p>
      <p class="copyright">© 2026 {e(SITE)}</p>
    </footer>
  </div>
</body>
</html>
"""


def subject_page(subject, questions, others):
    units = subject["units"]
    by_unit = {u["name"]: [] for u in units}
    for q in questions:
        by_unit.setdefault(q["unit"], []).append(q)
    toc = "".join(
        '<li><a href="#u' + str(i + 1) + '"><span>' + e(u["name"]) + "</span><span>"
        + str(len(by_unit.get(u["name"], []))) + "개</span></a></li>"
        for i, u in enumerate(units)
    )
    sections = []
    for i, u in enumerate(units):
        qs = by_unit.get(u["name"], [])
        # 순서 문제는 단원 끝에 모아서, 흐름을 한 번에 훑어보게 해요.
        qs = [q for q in qs if q.get("type") != "order"] + [q for q in qs if q.get("type") == "order"]
        sections.append(
            '<section class="g-unit" id="u' + str(i + 1) + '">'
            '<h2 class="section-title">' + e(u["name"]) + "</h2>"
            '<p class="g-range">' + e(u.get("range", "")) + "</p>"
            + "".join(item_html(q) for q in qs) + "</section>"
        )
    other_links = " · ".join('<a href="' + s["id"] + '.html">' + e(s["name"]) + "</a>" for s in others)
    title = "검정고시 " + subject["name"] + " 개념 정리"
    body = (
        '    <main>\n'
        '      <h1 class="g-title">' + e(title) + "</h1>\n"
        '      <p class="g-lead">' + e(INTRO.get(subject["id"], "")) + " 고졸 검정고시 2015 개정 교육과정 범위예요.</p>\n"
        '      <ol class="g-toc">' + toc + "</ol>\n"
        + "\n".join(sections) +
        '\n      <p class="g-more">다른 과목: ' + other_links + "</p>\n"
        '      <a class="primary wide g-cta" href="../">' + e(subject["name"]) + " 문제 풀어 보기</a>\n"
        "    </main>"
    )
    desc = title + ". " + INTRO.get(subject["id"], "")
    return page(title + " · " + SITE, desc, "guide/" + subject["id"] + ".html", body)


def main():
    OUT.mkdir(exist_ok=True)
    ready = [s for s in config["subjects"] if s.get("file")]
    loaded = []
    for s in ready:
        qs = json.loads((ROOT / s["file"]).read_text(encoding="utf-8"))
        loaded.append((s, qs))
    for s, qs in loaded:
        others = [o for o, _ in loaded if o["id"] != s["id"]]
        (OUT / (s["id"] + ".html")).write_text(subject_page(s, qs, others), encoding="utf-8")

    rows = "".join(
        '<li><a href="' + s["id"] + '.html"><span class="g-list-name">' + e(s["name"]) + "</span>"
        '<span class="g-list-desc">' + e(INTRO.get(s["id"], "")) + "</span></a></li>"
        for s, _ in loaded
    )
    body = (
        "    <main>\n"
        '      <h1 class="g-title">검정고시 개념 정리</h1>\n'
        '      <p class="g-lead">퀴즈에 나오는 문제와 해설을 과목별로 모아 읽을 수 있게 했어요. 고졸 검정고시 2015 개정 교육과정 범위예요.</p>\n'
        '      <ul class="g-list">' + rows + "</ul>\n"
        "    </main>"
    )
    (OUT / "index.html").write_text(
        page("검정고시 개념 정리 · " + SITE, "고졸 검정고시 국어·수학·영어·한국사 개념을 문제와 해설로 정리했어요.", "guide/", body),
        encoding="utf-8",
    )

    today = date.today().isoformat()
    urls = ["", "guide/"] + ["guide/" + s["id"] + ".html" for s, _ in loaded]
    sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    sitemap += "".join("  <url><loc>" + BASE_URL + u + "</loc><lastmod>" + today + "</lastmod></url>\n" for u in urls)
    sitemap += "</urlset>\n"
    (ROOT / "sitemap.xml").write_text(sitemap, encoding="utf-8")
    print("만든 페이지:", ", ".join(urls[1:]), "+ sitemap.xml")


if __name__ == "__main__":
    main()
