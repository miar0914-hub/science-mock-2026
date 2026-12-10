#!/usr/bin/env python3
"""
PDF 모의고사 문제·해설 자동 변환기 (build_exam.py)

사용 예시:
  uv run --with pymupdf --with pillow python scripts/build_exam.py --prefix 01
  uv run --with pymupdf --with pillow python scripts/build_exam.py \
    --problem "../기출 자료/01. 2026. 10. 고2 모의고사 문제.pdf" \
    --solution "../기출 자료/01. 2026. 10. 고2 모의고사 해설.pdf" \
    --id 01-2026-10 --order 1 --title "01. 2026년 10월 고2 통합과학" --year 2026 --month 10
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

import pymupdf
from PIL import Image, ImageChops, ImageOps

SYMBOL_TO_NUM = {"①": 1, "②": 2, "③": 3, "④": 4, "⑤": 5}
NUM_TO_SYMBOL = {v: k for k, v in SYMBOL_TO_NUM.items()}


def trim_image_with_meta(
    img: Image.Image,
    pad: int = 16,
    bg_threshold: int = 248,
    strip_border_px: int = 0,
) -> tuple[Image.Image, dict[str, int]] | tuple[None, None]:
    """Trim pure-white outer whitespace, add uniform white padding, and return coordinate mapping meta."""
    rgb = img.convert("RGB")
    if strip_border_px > 0 and rgb.width > strip_border_px * 2 and rgb.height > strip_border_px * 2:
        rgb = rgb.crop((strip_border_px, strip_border_px, rgb.width - strip_border_px, rgb.height - strip_border_px))
    else:
        strip_border_px = 0

    gray = rgb.convert("L")
    mask = gray.point(lambda p: 255 if p < bg_threshold else 0)
    bbox = mask.getbbox()
    if not bbox:
        return None, None

    cropped = rgb.crop(bbox)
    expanded = ImageOps.expand(cropped, border=pad, fill=(255, 255, 255))
    meta = {
        "strip": strip_border_px,
        "bx0": bbox[0],
        "by0": bbox[1],
        "pad": pad,
        "w": expanded.width,
        "h": expanded.height,
    }
    return expanded, meta


def trim_image(
    img: Image.Image,
    pad: int = 16,
    bg_threshold: int = 248,
    strip_border_px: int = 0,
) -> Image.Image | None:
    trimmed, _ = trim_image_with_meta(img, pad=pad, bg_threshold=bg_threshold, strip_border_px=strip_border_px)
    return trimmed


def extract_choice_hotspots(
    page: pymupdf.Page,
    clip: pymupdf.Rect,
    scale: float,
    trim_meta: dict[str, int],
) -> list[dict[str, Any]]:
    """Locate ①~⑤ choice symbols inside a question clip and return normalized (0~1) clickable boxes."""
    syms = [("①", 1), ("②", 2), ("③", 3), ("④", 4), ("⑤", 5)]
    found: list[dict[str, Any]] = []

    for sym, num in syms:
        rects = page.search_for(sym, clip=clip)
        if not rects:
            return []
        # Take the bottom-most occurrence (actual choice list sits near bottom of question)
        r = max(rects, key=lambda item: (round(item.y0, 1), item.x0))
        found.append({"choice": num, "rect": r})

    # Group into visual rows by vertical proximity (tolerance 14pt)
    rows: list[list[dict[str, Any]]] = []
    for item in sorted(found, key=lambda it: (it["rect"].y0, it["rect"].x0)):
        placed = False
        for row in rows:
            if abs(item["rect"].y0 - row[0]["rect"].y0) <= 14.0:
                row.append(item)
                placed = True
                break
        if not placed:
            rows.append([item])

    for row in rows:
        row.sort(key=lambda it: it["rect"].x0)

    def to_norm_x(pdf_x: float) -> float:
        px = (pdf_x - clip.x0) * scale - trim_meta["strip"] - trim_meta["bx0"] + trim_meta["pad"]
        return max(0.0, min(1.0, px / trim_meta["w"]))

    def to_norm_y(pdf_y: float) -> float:
        py = (pdf_y - clip.y0) * scale - trim_meta["strip"] - trim_meta["by0"] + trim_meta["pad"]
        return max(0.0, min(1.0, py / trim_meta["h"]))

    hotspots: list[dict[str, Any]] = []
    content_right_pdf = clip.x0 + (trim_meta["strip"] + trim_meta["bx0"] + (trim_meta["w"] - 2 * trim_meta["pad"])) / scale
    content_bottom_pdf = clip.y0 + (trim_meta["strip"] + trim_meta["by0"] + (trim_meta["h"] - 2 * trim_meta["pad"])) / scale

    for r_idx, row in enumerate(rows):
        row_top = min(it["rect"].y0 for it in row) - 5.0
        if r_idx + 1 < len(rows):
            next_row_top = min(it["rect"].y0 for it in rows[r_idx + 1]) - 3.0
            row_bot = min(next_row_top, max(it["rect"].y1 for it in row) + 18.0)
            # For graphic choices (e.g., tall diagrams below ①..③), expand down toward next row
            if next_row_top - row_top > 32.0:
                row_bot = next_row_top
        else:
            max_y1 = max(it["rect"].y1 for it in row)
            # If choices are diagrams extending below the symbol line, include them up to reasonable cap
            if 10.0 < (content_bottom_pdf - max_y1) < 115.0:
                row_bot = content_bottom_pdf + 2.0
            else:
                row_bot = max_y1 + 6.0

        for i, item in enumerate(row):
            rect = item["rect"]
            x0 = rect.x0 - 4.0
            if i + 1 < len(row):
                x1 = row[i + 1]["rect"].x0 - 3.0
            else:
                x1 = max(rect.x1 + 28.0, min(clip.x1, content_right_pdf + 4.0))

            nx0 = round(to_norm_x(x0), 4)
            ny0 = round(to_norm_y(row_top), 4)
            nx1 = round(to_norm_x(x1), 4)
            ny1 = round(to_norm_y(row_bot), 4)
            # Exact center of the circled symbol ①~⑤ for placing check ring cleanly
            cx = round(to_norm_x((rect.x0 + rect.x1) * 0.5), 4)
            cy = round(to_norm_y((rect.y0 + rect.y1) * 0.5), 4)

            hotspots.append({
                "choice": item["choice"],
                "x": nx0,
                "y": ny0,
                "w": round(max(0.04, nx1 - nx0), 4),
                "h": round(max(0.025, ny1 - ny0), 4),
                "cx": cx,
                "cy": cy,
            })

    hotspots.sort(key=lambda h: h["choice"])
    return hotspots


def render_clip(page: pymupdf.Page, rect: pymupdf.Rect, scale: float = 2.5) -> Image.Image:
    mat = pymupdf.Matrix(scale, scale)
    pix = page.get_pixmap(matrix=mat, clip=rect, alpha=False)
    return Image.frombytes("RGB", [pix.width, pix.height], pix.samples)


def find_footer_y(page: pymupdf.Page) -> float:
    """Find top y of the bottom page-number footer so we crop safely above it."""
    w, h = page.rect.width, page.rect.height
    candidates = []
    for b in page.get_text("blocks"):
        x0, y0, x1, y1, text = b[0], b[1], b[2], b[3], b[4].strip()
        if y0 > h * 0.89 and x0 > w * 0.35 and x1 < w * 0.65 and re.fullmatch(r"[\d\s/]+", text):
            candidates.append(y0)
    if candidates:
        return min(candidates) - 5.0
    return h * 0.908


def crop_problem_pdf(
    pdf_path: Path,
    images_dir: Path,
    rel_img_prefix: str,
    scale: float = 2.5,
    webp_quality: int = 88,
) -> dict[int, dict[str, Any]]:
    """Crop every question from a 2-column Korean CSAT-style exam PDF into WebP images."""
    doc = pymupdf.open(pdf_path)
    results: dict[int, dict[str, Any]] = {}

    for page_idx, page in enumerate(doc):
        w, h = page.rect.width, page.rect.height
        mid_x = w / 2.0
        bot_y = find_footer_y(page)

        col_bounds = [
            (w * 0.085, mid_x - 4.5),  # Left column (avoid center divider)
            (mid_x + 4.5, w * 0.915),  # Right column
        ]

        blocks = page.get_text("blocks")
        for col_idx, (cx0, cx1) in enumerate(col_bounds):
            col_blocks = [
                b for b in blocks
                if b[0] >= cx0 - 10 and b[0] < cx1 and b[1] < bot_y
            ]
            # Question headers sit close to the column's left edge
            q_starts: list[tuple[int, float]] = []
            for b in col_blocks:
                txt = b[4].strip()
                m = re.match(r"^(\d{1,2})\.\s", txt)
                if m and (b[0] - cx0) < 35:
                    q_num = int(m.group(1))
                    if 1 <= q_num <= 50:
                        q_starts.append((q_num, b[1]))

            q_starts.sort(key=lambda item: item[1])
            # Deduplicate if any overlapping text layer repeats the same number
            deduped: list[tuple[int, float]] = []
            for q_num, y in q_starts:
                if not deduped or deduped[-1][0] != q_num:
                    deduped.append((q_num, y))

            for idx, (q_num, y_start) in enumerate(deduped):
                y_end = deduped[idx + 1][1] - 5.0 if idx + 1 < len(deduped) else bot_y
                clip = pymupdf.Rect(cx0, max(0.0, y_start - 5.0), cx1, min(bot_y, y_end))

                # Extract points like [1.5점], [2점], [2.5점]
                q_text = page.get_text("text", clip=clip)
                pts_match = re.search(r"\[\s*(\d+(?:\.\d+)?)\s*점\s*\]", q_text)
                points = float(pts_match.group(1)) if pts_match else None
                if points is not None and points.is_integer():
                    points = int(points)

                raw_img = render_clip(page, clip, scale=scale)
                trimmed, trim_meta = trim_image_with_meta(raw_img, pad=18, bg_threshold=246, strip_border_px=2)
                if trimmed is None or trim_meta is None:
                    raise RuntimeError(f"Empty crop for question {q_num} on page {page_idx + 1}")

                hotspots = extract_choice_hotspots(page, clip, scale, trim_meta)

                fname = f"q{q_num:02d}.webp"
                out_path = images_dir / fname
                trimmed.save(out_path, format="WEBP", quality=webp_quality, method=6)

                results[q_num] = {
                    "number": q_num,
                    "points": points,
                    "image": f"{rel_img_prefix}/{fname}",
                    "width": trimmed.width,
                    "height": trimmed.height,
                    "choiceHotspots": hotspots,
                }

    doc.close()
    return results


def parse_answers(doc: pymupdf.Document) -> dict[int, str]:
    """Extract the answer key {1: '⑤', ...} from the solution PDF."""
    full_text = "\n".join(page.get_text("text") for page in doc)
    # Limit search to text before the first '[출제의도]' header so we only read the answer key
    head = full_text.split("[출제의도]")[0]
    answers: dict[int, str] = {}
    for m in re.finditer(r"(?<!\d)(\d{1,2})\s+([①②③④⑤])", head):
        q_num = int(m.group(1))
        sym = m.group(2)
        if 1 <= q_num <= 50 and q_num not in answers:
            answers[q_num] = sym
    return answers


def crop_and_parse_solution_pdf(
    pdf_path: Path,
    images_dir: Path,
    rel_img_prefix: str,
    scale: float = 2.6,
    webp_quality: int = 88,
) -> dict[int, dict[str, Any]]:
    """Extract answers, intents, fallback text, and high-res stitched explanation WebPs."""
    doc = pymupdf.open(pdf_path)
    answers = parse_answers(doc)

    # Discover all "[출제의도]" headers across all pages
    headers: list[dict[str, Any]] = []
    for p_idx, page in enumerate(doc):
        w, h = page.rect.width, page.rect.height
        blocks = sorted(page.get_text("blocks"), key=lambda b: (round(b[0] / 100), b[1]))
        for b_i, b in enumerate(blocks):
            txt = b[4].strip()
            m = re.match(r"^(\d{1,2})\.\s*\[출제의도\]\s*(.*)", txt, re.DOTALL)
            if m:
                q_num = int(m.group(1))
                intent_raw = re.sub(r"\s+", " ", m.group(2)).strip()
                headers.append({
                    "q": q_num,
                    "page": p_idx,
                    "x0": b[0],
                    "y0": b[1],
                    "y1": b[3],
                    "intent": intent_raw,
                })

    if not headers:
        doc.close()
        raise RuntimeError("해설 PDF에서 '[출제의도]' 헤더를 찾지 못했습니다.")

    # Infer 3-column X boundaries from header x0 clusters
    w0 = doc[0].rect.width
    unique_xs = sorted({round(h["x0"]) for h in headers})
    col_starts: list[float] = []
    for x in unique_xs:
        if not col_starts or x - col_starts[-1] > 60:
            col_starts.append(float(x))

    if len(col_starts) < 3:
        # Fallback standard 3-column layout for 841pt CSAT sheet
        col_starts = [w0 * 0.104, w0 * 0.373, w0 * 0.643]
    else:
        col_starts = col_starts[:3]

    col_step = col_starts[1] - col_starts[0]
    col_ranges = [
        (col_starts[0] - 4.0, col_starts[1] - 11.0),
        (col_starts[1] - 4.0, col_starts[2] - 11.0),
        (col_starts[2] - 4.0, min(w0 - 20.0, col_starts[2] + col_step - 11.0)),
    ]

    def get_col(x: float) -> int:
        best_i = 0
        best_d = 1e9
        for i, cs in enumerate(col_starts):
            if abs(x - cs) < best_d:
                best_d = abs(x - cs)
                best_i = i
        return best_i

    for h in headers:
        h["col"] = get_col(h["x0"])

    # Fix wrapped 2-line intents (e.g., "...분석하\n기")
    for h in headers:
        page = doc[h["page"]]
        cx0, cx1 = col_ranges[h["col"]]
        next_line_rect = pymupdf.Rect(cx0, h["y1"] + 0.5, cx1, h["y1"] + 16.0)
        lines = [ln.strip() for ln in page.get_text("text", clip=next_line_rect).splitlines() if ln.strip()]
        extra = lines[0] if lines else ""
        if extra and len(extra) <= 14 and not re.match(r"^[ㄱㄴㄷ①②③④⑤\(\[]", extra) and not extra.endswith("."):
            if not h["intent"].endswith("기"):
                h["intent"] = (h["intent"] + extra).strip()

    headers.sort(key=lambda item: item["q"])

    # Build linear slot list across all pages: (page_idx, col_idx)
    slots = [(p_i, c_i) for p_i in range(len(doc)) for c_i in range(3)]
    slot_index = {s: idx for idx, s in enumerate(slots)}

    top_margin_y = 162.0  # safely below running page title
    results: dict[int, dict[str, Any]] = {}

    for idx, h in enumerate(headers):
        q_num = h["q"]
        start_slot = slot_index[(h["page"], h["col"])]

        if idx + 1 < len(headers):
            nh = headers[idx + 1]
            end_slot = slot_index[(nh["page"], nh["col"])]
            end_y = nh["y0"] - 5.0
        else:
            # Last question: stay in current slot (or check next slot if anything spills over)
            end_slot = start_slot
            end_y = find_footer_y(doc[h["page"]])

        strips: list[Image.Image] = []
        plain_parts: list[str] = []

        for s_i in range(start_slot, end_slot + 1):
            p_i, c_i = slots[s_i]
            page = doc[p_i]
            bot_y = find_footer_y(page)
            cx0, cx1 = col_ranges[c_i]

            y0 = (h["y0"] - 4.0) if s_i == start_slot else top_margin_y
            y1 = end_y if s_i == end_slot else bot_y

            if y1 - y0 < 10.0:
                continue

            clip = pymupdf.Rect(cx0, max(0.0, y0), cx1, min(bot_y, y1))
            txt = page.get_text("text", clip=clip).strip()
            if txt:
                plain_parts.append(txt)

            raw = render_clip(page, clip, scale=scale)
            # Trim top/bottom whitespace of this column strip, keep consistent column width
            gray = raw.convert("L")
            mask = gray.point(lambda p: 255 if p < 246 else 0)
            bbox = mask.getbbox()
            if bbox:
                # Crop vertically to ink bounds, keep full column horizontal alignment
                strip_crop = raw.crop((0, bbox[1], raw.width, bbox[3]))
                strips.append(strip_crop)

        if not strips:
            raise RuntimeError(f"Empty explanation crop for question {q_num}")

        max_w = max(s.width for s in strips)
        gap = 10
        total_h = sum(s.height for s in strips) + gap * (len(strips) - 1)
        stitched = Image.new("RGB", (max_w, total_h), (255, 255, 255))
        cur_y = 0
        for s in strips:
            stitched.paste(s, (0, cur_y))
            cur_y += s.height + gap

        final_img = trim_image(stitched, pad=16, bg_threshold=246)
        if final_img is None:
            raise RuntimeError(f"Failed to trim explanation image for question {q_num}")

        fname = f"e{q_num:02d}.webp"
        out_path = images_dir / fname
        final_img.save(out_path, format="WEBP", quality=webp_quality, method=6)

        sym = answers.get(q_num, "")
        ans_num = SYMBOL_TO_NUM.get(sym, 0)

        # Clean plain fallback text (remove header line)
        raw_plain = "\n".join(plain_parts)
        raw_plain = re.sub(r"^\d{1,2}\.\s*\[출제의도\][^\n]*\n?", "", raw_plain).strip()
        raw_plain = re.sub(r"[\ue000-\uf8ff]", " ", raw_plain)
        raw_plain = re.sub(r"\s+", " ", raw_plain).strip()

        results[q_num] = {
            "answer": ans_num,
            "answerSymbol": sym,
            "intent": h["intent"],
            "explanationImage": f"{rel_img_prefix}/{fname}",
            "explanationText": raw_plain,
        }

    doc.close()
    return results


def auto_discover_pair(source_dir: Path, prefix: str) -> tuple[Path, Path, dict[str, Any]]:
    """Find matching 문제.pdf and 해설.pdf in source_dir by prefix like '01' or '02'."""
    norm = prefix.rstrip(".")
    pdfs = sorted(source_dir.glob("*.pdf"))
    prob = None
    sol = None
    for p in pdfs:
        if p.name.startswith(f"{norm}."):
            if "문제" in p.name:
                prob = p
            elif "해설" in p.name:
                sol = p
    if not prob or not sol:
        raise FileNotFoundError(
            f"'{source_dir}'에서 접두어 '{norm}.'에 해당하는 문제/해설 PDF 쌍을 찾지 못했습니다."
        )

    # Parse metadata from filename e.g. "01. 2026. 10. 고2 모의고사 문제.pdf"
    m = re.match(r"^(\d+)\.\s*(\d{4})\.\s*(\d{1,2})\.\s*(.+?)\s*문제\.pdf$", prob.name)
    if m:
        order = int(m.group(1))
        year = int(m.group(2))
        month = int(m.group(3))
        grade_part = m.group(4).replace("모의고사", "").strip()
        exam_id = f"{order:02d}-{year}-{month:02d}"
        title = f"{order:02d}. {year}년 {month}월 {grade_part} 통합과학"
    else:
        order = int(norm) if norm.isdigit() else 1
        year, month = 2026, 10
        exam_id = f"{order:02d}-exam"
        title = prob.stem.replace("문제", "").strip()

    return prob, sol, {"id": exam_id, "order": order, "title": title, "year": year, "month": month}


def update_manifest(web_dir: Path, exam_meta: dict[str, Any]) -> None:
    manifest_json_path = web_dir / "data" / "manifest.json"
    manifest_js_path = web_dir / "data" / "manifest.js"

    if manifest_json_path.exists():
        manifest = json.loads(manifest_json_path.read_text(encoding="utf-8"))
    else:
        manifest = {"assetBaseUrl": "", "exams": []}

    manifest.setdefault("assetBaseUrl", "")
    exams: list[dict[str, Any]] = [e for e in manifest.get("exams", []) if e.get("id") != exam_meta["id"]]
    exams.append(exam_meta)
    exams.sort(key=lambda e: (e.get("order", 999), e.get("id", "")))
    manifest["exams"] = exams

    json_str = json.dumps(manifest, ensure_ascii=False, indent=2)
    manifest_json_path.write_text(json_str + "\n", encoding="utf-8")
    manifest_js_path.write_text(f"window.EXAM_MANIFEST = {json_str};\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="모의고사 문제·해설 PDF를 웹앱 데이터(WebP + JSON/JS)로 변환합니다.")
    parser.add_argument("--prefix", help="기출 자료 폴더의 회차 번호 접두어 (예: 01, 02)")
    parser.add_argument("--source-dir", default=None, help="원본 PDF 폴더 경로 (기본: ../기출 자료)")
    parser.add_argument("--problem", type=Path, help="문제 PDF 경로")
    parser.add_argument("--solution", type=Path, help="해설 PDF 경로")
    parser.add_argument("--id", dest="exam_id", help="회차 ID (예: 01-2026-10)")
    parser.add_argument("--order", type=int, help="정렬 순서 (1이 가장 최신)")
    parser.add_argument("--title", help="화면에 표시할 회차 제목")
    parser.add_argument("--year", type=int, help="시행 연도")
    parser.add_argument("--month", type=int, help="시행 월")
    parser.add_argument("--scale", type=float, default=2.5, help="렌더링 배율 (기본 2.5)")
    parser.add_argument("--quality", type=int, default=88, help="WebP 화질 (기본 88)")
    args = parser.parse_args()

    script_dir = Path(__file__).resolve().parent
    web_dir = script_dir.parent
    source_dir = Path(args.source_dir) if args.source_dir else (web_dir.parent / "기출 자료")

    if args.prefix:
        prob_path, sol_path, auto_meta = auto_discover_pair(source_dir, args.prefix)
        exam_id = args.exam_id or auto_meta["id"]
        order = args.order or auto_meta["order"]
        title = args.title or auto_meta["title"]
        year = args.year or auto_meta["year"]
        month = args.month or auto_meta["month"]
    else:
        if not (args.problem and args.solution and args.exam_id and args.title):
            parser.error("--prefix 를 지정하거나, --problem, --solution, --id, --title 을 모두 지정해야 합니다.")
        prob_path = args.problem
        sol_path = args.solution
        exam_id = args.exam_id
        order = args.order or 1
        title = args.title
        year = args.year or 2026
        month = args.month or 1

    exam_dir = web_dir / "data" / "exams" / exam_id
    images_dir = exam_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)
    rel_img_prefix = f"data/exams/{exam_id}/images"

    print(f"[1/3] 문제 PDF 크롭 중: {prob_path.name}")
    q_data = crop_problem_pdf(prob_path, images_dir, rel_img_prefix, scale=args.scale, webp_quality=args.quality)

    print(f"[2/3] 해설 PDF 파싱·크롭 중: {sol_path.name}")
    s_data = crop_and_parse_solution_pdf(sol_path, images_dir, rel_img_prefix, scale=max(args.scale, 2.6), webp_quality=args.quality)

    all_nums = sorted(set(q_data.keys()) | set(s_data.keys()))
    questions: list[dict[str, Any]] = []
    warnings: list[str] = []

    for num in all_nums:
        qd = q_data.get(num)
        sd = s_data.get(num)
        if not qd:
            warnings.append(f"문항 {num}: 문제 이미지 누락")
            continue
        if not sd:
            warnings.append(f"문항 {num}: 해설 데이터 누락")
            sd = {"answer": 0, "answerSymbol": "", "intent": "", "explanationImage": "", "explanationText": ""}
        if not sd.get("answer"):
            warnings.append(f"문항 {num}: 정답 누락")
        if not sd.get("intent"):
            warnings.append(f"문항 {num}: 출제의도 누락")

        questions.append({
            "number": num,
            "points": qd["points"],
            "image": qd["image"],
            "width": qd["width"],
            "height": qd["height"],
            "choiceHotspots": qd.get("choiceHotspots", []),
            "answer": sd["answer"],
            "answerSymbol": sd["answerSymbol"],
            "intent": sd["intent"],
            "explanationImage": sd["explanationImage"],
            "explanationText": sd["explanationText"],
        })

    exam_payload = {
        "id": exam_id,
        "order": order,
        "title": title,
        "year": year,
        "month": month,
        "questionCount": len(questions),
        "questions": questions,
    }

    print(f"[3/3] JSON/JS 데이터 및 manifest 갱신 중...")
    exam_json_str = json.dumps(exam_payload, ensure_ascii=False, indent=2)
    (exam_dir / "exam.json").write_text(exam_json_str + "\n", encoding="utf-8")
    (exam_dir / "exam.js").write_text(
        f"window.EXAM_DATA = window.EXAM_DATA || {{}};\nwindow.EXAM_DATA[{json.dumps(exam_id)}] = {exam_json_str};\n",
        encoding="utf-8",
    )

    update_manifest(
        web_dir,
        {
            "id": exam_id,
            "order": order,
            "title": title,
            "year": year,
            "month": month,
            "questionCount": len(questions),
            "dataPath": f"data/exams/{exam_id}/exam.json",
            "scriptPath": f"data/exams/{exam_id}/exam.js",
        },
    )

    total_bytes = sum(f.stat().st_size for f in images_dir.glob("*.webp"))
    q_bytes = sum(f.stat().st_size for f in images_dir.glob("q*.webp"))
    e_bytes = sum(f.stat().st_size for f in images_dir.glob("e*.webp"))

    print("\n=== 변환 완료 리포트 ===")
    print(f"회차: {title} ({exam_id})")
    print(f"문항 수: {len(questions)}개 (문제 이미지 {len(q_data)}개, 해설 이미지 {len(s_data)}개)")
    print(f"이미지 총 용량: {total_bytes / 1024 / 1024:.2f} MB (문제 {q_bytes / 1024 / 1024:.2f} MB + 해설 {e_bytes / 1024 / 1024:.2f} MB)")
    if warnings:
        print("경고:")
        for w_msg in warnings:
            print(f"  - {w_msg}")
        return 1
    print("무결성 검증: PASS (누락 0건)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
