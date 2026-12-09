#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sinh báo cáo KHKT Phụ lục IIIa & IIIb dạng .docx chuẩn Word từ nguồn Markdown.

Chỉ dùng Python stdlib (zipfile + OOXML) và Pillow cho ảnh, không cần cài package ngoài.
Định dạng theo Phụ lục III: A4, lề 3-2-2-2 cm, giãn dòng đơn, cách đoạn 3pt,
Times New Roman 13pt.

Hình thức trình bày học theo tệp mẫu KHKT cấp tỉnh chuẩn Sở GDĐT:
  - Trang bìa khung viền kép toàn trang: tên Sở, ô "Mã số (Ban tổ chức ghi)",
    tên cuộc thi, lĩnh vực, tên dự án, nơi-tháng-năm (không tên trường/HS/lớp/logo).
  - Trang MỤC LỤC dạng bảng 2 cột "NỘI DUNG | TRANG", ngắt trang rõ ràng.
  - Footer đánh số trang từ trang nội dung (bìa không đánh số).
  - Đoạn văn thụt đầu dòng 1 cm, căn hai; chú thích bảng/hình in nghiêng căn giữa.

Tự động kiểm tra sau khi sinh:
  1. 0 từ cấm (tên trường/đơn vị/học sinh/lớp/tài khoản GitHub/URL/QR).
  2. Số từ phần Tóm tắt IIIb <= 300.
  3. Ước lượng số trang IIIa nằm trong khoảng an toàn 11-14,5 (giới hạn 15).
  4. XML hợp lệ (parse lại toàn bộ part) + nhúng ảnh hợp lệ.
  5. Đọc ngược toàn bộ văn bản từ .docx và đối chiếu với Markdown nguồn.

Cách chạy:  C:/Python314/python.exe -X utf8 scripts/build-khkt-docx.py
"""

from __future__ import annotations

import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT / "docs" / "khkt"
FIG_DIR = SRC_DIR / "figures"

OUT_IIIA = SRC_DIR / "Bao_cao_KHKT_Phu_luc_IIIa.docx"
OUT_IIIB = SRC_DIR / "Bao_cao_Tom_tat_Phu_luc_IIIb.docx"
MD_IIIA = SRC_DIR / "Bao_cao_KHKT_Phu_luc_IIIa.md"
MD_IIIB = SRC_DIR / "Bao_cao_Tom_tat_Phu_luc_IIIb.md"

# Định dạng Phụ lục III: A4 (210x297mm), lề T3 P2 T2 D2 cm, TNR 13pt, single, after 3pt
PAGE_MARGIN_TW = {
    "left": 1701,   # 3 cm = 1701 twip
    "right": 1134,  # 2 cm
    "top": 1134,    # 2 cm
    "bottom": 1134, # 2 cm
}
CONTENT_W_TW = 11906 - PAGE_MARGIN_TW["left"] - PAGE_MARGIN_TW["right"]  # 9071 twip
SZ_BODY = 26    # half-points: 13pt
SZ_TABLE = 22   # 11pt trong bảng
SZ_H2 = 28      # 14pt (mục lớn)
SZ_H3 = 26      # 13pt đậm (mục con)
INDENT_FIRST = 567  # thụt đầu dòng ~1 cm

FORBIDDEN_PATTERNS = [
    # Cấm 1: tên trường / đơn vị / học sinh / lớp / tài khoản GitHub
    "Trương Minh Bảo", "Võ Thị Thanh Thúy", "Minh Bảo", "Thanh Thúy",
    "10A3", "12B1", "Umnuar", "umnuar",
    "Trường THPT", "THPT", "Trường Phổ thông", "trường học",
    "Trường Trung học",
    # Cấm 4: URL / QR
    "http://", "https://", "github.io", "github.com", "sealang.net",
    "www.", ".com", ".vn", ".org", ".edu", "mã QR", "QR code",
]

VIMESESSE_WORD_RE = re.compile(
    r"[\wàáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđĐ0-9]+",
    re.IGNORECASE,
)

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
PIC_NS = "http://schemas.openxmlformats.org/drawingml/2006/picture"
WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
EMU_PER_CM = 360000


def _esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _run(text: str, *, bold: bool = False, italic: bool = False, size: int = SZ_BODY,
         caps: bool = False, color: str = "000000", u_none: bool = True) -> str:
    rpr_parts = [
        '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>',
        f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>',
    ]
    if bold:
        rpr_parts.append("<w:b/><w:bCs/>")
    if italic:
        rpr_parts.append("<w:i/><w:iCs/>")
    if caps:
        rpr_parts.append("<w:caps/>")
    rpr_parts.append(f'<w:color w:val="{color}"/>')
    if u_none:
        rpr_parts.append('<w:u w:val="none"/>')
    rpr = "<w:rPr>" + "".join(rpr_parts) + "</w:rPr>"
    return f'<w:r>{rpr}<w:t xml:space="preserve">{_esc(text)}</w:t></w:r>'


def _md_inline_runs(text: str, *, size: int = SZ_BODY, bold: bool = False,
                    italic: bool = False) -> str:
    """Chuyển inline markdown (**bold**, *italic*, `code`) thành w:r runs."""
    parts = []
    pos = 0
    pattern = re.compile(r"(\*\*.+?\*\*|\*[^*]+?\*|`[^`]+`)")
    for m in pattern.finditer(text):
        if m.start() > pos:
            parts.append(_run(text[pos:m.start()], size=size, bold=bold, italic=italic))
        token = m.group(0)
        if token.startswith("**"):
            parts.append(_run(token[2:-2], size=size, bold=True, italic=italic))
        elif token.startswith("*"):
            parts.append(_run(token[1:-1], size=size, bold=bold, italic=True))
        else:
            parts.append(_run(token[1:-1], size=size, bold=bold, italic=italic))
        pos = m.end()
    if pos < len(text):
        parts.append(_run(text[pos:], size=size, bold=bold, italic=italic))
    return "".join(parts)


def _para(runs_xml: str, *, spacing_after: int = 60, align: str = "both",
          page_break_before: bool = False, first_indent: bool = False,
          keep_next: bool = False) -> str:
    # after 60 twip = 3pt; line 240 = single
    ppr_parts = []
    if page_break_before:
        ppr_parts.append("<w:pageBreakBefore/>")
    if keep_next:
        ppr_parts.append("<w:keepNext/>")
    ind = f'<w:ind w:firstLine="{INDENT_FIRST}"/>' if first_indent else ""
    ppr_parts.append(
        f'<w:spacing w:before="0" w:after="{spacing_after}" w:line="240" w:lineRule="auto"/>{ind}'
        f'<w:jc w:val="{align}"/>'
    )
    ppr = "<w:pPr>" + "".join(ppr_parts) + "</w:pPr>"
    return f"<w:p>{ppr}{runs_xml}</w:p>"


# ---------------------------------------------------------------------------
# Markdown parser
# ---------------------------------------------------------------------------

def parse_markdown(md: str):
    items = []
    lines = md.splitlines()
    i, n = 0, len(lines)
    while i < n:
        line = lines[i].rstrip()
        if not line.strip():
            i += 1
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", line)
        if m:
            items.append(("h", len(m.group(1)), m.group(2).strip()))
            i += 1
            continue
        m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", line.strip())
        if m:
            items.append(("image", m.group(2).strip()))
            i += 1
            continue
        if line.startswith("|"):
            rows = []
            while i < n and lines[i].lstrip().startswith("|"):
                row = lines[i].strip()
                cells = [c.strip() for c in row.strip("|").split("|")]
                if all(re.fullmatch(r":?-{3,}:?", c) for c in cells if c):
                    i += 1
                    continue
                rows.append(cells)
                i += 1
            items.append(("table", rows))
            continue
        buf = [line.strip()]
        i += 1
        while i < n and lines[i].strip() and not lines[i].lstrip().startswith("|") \
                and not re.match(r"^#{1,4}\s", lines[i]) \
                and not re.match(r"^!\[.*\]\(.*\)$", lines[i].strip()):
            buf.append(lines[i].strip())
            i += 1
        items.append(("p", " ".join(buf)))
    return items


# ---------------------------------------------------------------------------
# Trang bìa (theo mẫu Sở GDĐT)
# ---------------------------------------------------------------------------

COVER_SO = "SỞ GIÁO DỤC VÀ ĐÀO TẠO QUẢNG NGÃI"
COVER_CONTEST = ["CUỘC THI KHOA HỌC KỸ THUẬT CẤP TỈNH DÀNH",
                 "CHO HỌC SINH TRUNG HỌC, NĂM HỌC 2026-2027"]
COVER_FIELD = "Lĩnh vực: Phần mềm Hệ thống"
COVER_PROJECT = ["ỨNG DỤNG SỐ HÓA HỖ TRỢ TỰ HỌC VÀ BẢO TỒN",
                 "NGÔN NGỮ XƠ ĐĂNG TRÊN NỀN TẢNG PWA"]
COVER_PLACE = "Quảng Ngãi, tháng 12 năm 2026"


def cover_cell_content() -> str:
    """Nội dung ô bìa: khung viền kép, các đoạn văn căn giữa dàn trang kiểu mẫu."""
    ps = []
    ps.append('<w:p><w:pPr><w:spacing w:before="500" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    # Tên Sở (đậm 16pt, gạch chân dưới bằng pBdr như mẫu)
    ps.append(
        '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:color="333333" w:sz="8" w:space="2"/></w:pBdr>'
        '<w:spacing w:before="0" w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>'
        + _run(COVER_SO, bold=True, size=32, color="333333")
        + "</w:p>"
    )
    # Khoảng trắng + ô Mã số (bảng lồng viền đơn, 12pt)
    ps.append('<w:p><w:pPr><w:spacing w:after="200" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    ps.append(
        '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/>'
        '<w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>'
        '<w:bottom w:w="60" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>'
        '<w:tblGrid><w:gridCol w:w="3402"/></w:tblGrid>'
        '<w:tr><w:tc><w:tcPr><w:tcW w:w="3402" w:type="dxa"/>'
        '<w:tcBorders><w:top w:val="single" w:color="555555" w:sz="10" w:space="0"/>'
        '<w:left w:val="single" w:color="555555" w:sz="10" w:space="0"/>'
        '<w:bottom w:val="single" w:color="555555" w:sz="10" w:space="0"/>'
        '<w:right w:val="single" w:color="555555" w:sz="10" w:space="0"/></w:tcBorders>'
        '<w:vAlign w:val="center"/></w:tcPr>'
        '<w:p><w:pPr><w:spacing w:before="0" w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>'
        + _run("Mã số (Ban tổ chức ghi)", size=24, color="555555")
        + _run("........................", size=24, color="555555")
        + "</w:p></w:tc></w:tr></w:tbl>"
    )
    # khoảng trắng lớn rồi tên cuộc thi
    for _ in range(4):
        ps.append('<w:p><w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    for ln in COVER_CONTEST:
        ps.append(_para(_run(ln, bold=True, size=30), align="center"))
    ps.append('<w:p><w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    for _ in range(3):
        ps.append('<w:p><w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    ps.append(_para(_run(COVER_FIELD, bold=True, size=28), align="center"))
    for _ in range(3):
        ps.append('<w:p><w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    ps.append(_para(_run("Tên dự án:", bold=True, size=28), align="center"))
    for ln in COVER_PROJECT:
        ps.append(_para(_run(ln, bold=True, size=32), align="center"))
    for _ in range(4):
        ps.append('<w:p><w:pPr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:p>')
    ps.append(_para(_run(COVER_PLACE, bold=True, size=26), align="center"))
    return "".join(ps)


def cover_xml() -> str:
    """Bảng 1 ô toàn trang viền kép; cao gần hết trang A4."""
    cell_w = CONTENT_W_TW + 300  # nhỉnh ra ngoài lề 1 chút như mẫu
    borders = (
        '<w:tcBorders>'
        '<w:top w:val="double" w:color="333333" w:sz="12" w:space="0"/>'
        '<w:left w:val="double" w:color="333333" w:sz="12" w:space="0"/>'
        '<w:bottom w:val="double" w:color="333333" w:sz="12" w:space="0"/>'
        '<w:right w:val="double" w:color="333333" w:sz="12" w:space="0"/>'
        '</w:tcBorders>'
    )
    tr_h = 14500  # twip ~ gần cao trang (nội dung có thể tràn, pageBreak sẽ ngắt)
    return (
        '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/>'
        '<w:tblCellMar><w:top w:w="500" w:type="dxa"/><w:left w:w="500" w:type="dxa"/>'
        '<w:bottom w:w="300" w:type="dxa"/><w:right w:w="350" w:type="dxa"/></w:tblCellMar></w:tblPr>'
        f'<w:tblGrid><w:gridCol w:w="{cell_w}"/></w:tblGrid>'
        f'<w:tr><w:trPr><w:trHeight w:val="{tr_h}" w:hRule="atLeast"/></w:trPr>'
        f'<w:tc><w:tcPr><w:tcW w:w="{cell_w}" w:type="dxa"/>{borders}<w:vAlign w:val="top"/></w:tcPr>'
        + cover_cell_content() +
        '</w:tc></w:tr></w:tbl>'
    )


# ---------------------------------------------------------------------------
# Trang MỤC LỤC (bảng 2 cột từ mục "## MỤC LỤC" của md)
# ---------------------------------------------------------------------------

def toc_xml(md: str) -> str:
    m = re.search(r"^## MỤC LỤC\s*$", md, re.M)
    rows = []
    if m:
        rest = md[m.end():]
        stop = re.search(r"^## ", rest, re.M)
        block = rest[:stop.start()] if stop else rest
        for line in block.splitlines():
            line = line.strip()
            if not line.startswith("|"):
                continue
            cells = [c.strip() for c in line.strip("|").split("|")]
            if all(re.fullmatch(r":?-{3,}:?", c) for c in cells if c):
                continue
            if len(cells) >= 2:
                rows.append([cells[0], cells[1]])
    col1 = int(CONTENT_W_TW * 0.86)
    col2 = CONTENT_W_TW - col1
    border = (
        '<w:tblBorders>'
        + "".join(f'<w:{s} w:val="single" w:color="000000" w:sz="4" w:space="0"/>'
                  for s in ("top", "left", "bottom", "right", "insideH", "insideV"))
        + '</w:tblBorders>'
    )
    trs = []
    for ri, (name, page) in enumerate(rows):
        header = ri == 0
        bold = header or re.match(r"^\d+\.\s|^[A-ZĐĂÂÊÔƠƯĐ ]{4,}", name) is not None
        c1 = (
            '<w:tc><w:tcPr><w:tcW w:w="%d" w:type="dxa"/></w:tcPr>'
            '<w:p><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/><w:jc w:val="%s"/></w:pPr>%s</w:p></w:tc>'
        ) % (col1, "center" if header else "left", _run(name, size=24, bold=bold))
        c2 = (
            '<w:tc><w:tcPr><w:tcW w:w="%d" w:type="dxa"/></w:tcPr>'
            '<w:p><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>%s</w:p></w:tc>'
        ) % (col2, _run(page, size=24, bold=bold))
        trs.append(f"<w:tr>{c1}{c2}</w:tr>")
    return (
        '<w:tbl><w:tblPr><w:tblW w:w="%d" w:type="dxa"/>%s'
        '<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/>'
        '<w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>'
        '<w:tblGrid><w:gridCol w:w="%d"/><w:gridCol w:w="%d"/></w:tblGrid>%s</w:tbl>'
    ) % (CONTENT_W_TW, border, col1, col2, "".join(trs))


# ---------------------------------------------------------------------------
# Ảnh nhúng
# ---------------------------------------------------------------------------

def image_runs(rel_id: str, filename: str, width_cm: float) -> str:
    """Chèn ảnh căn giữa scale theo chiều rộng cm."""
    try:
        from PIL import Image
        with Image.open(FIG_DIR / filename) as im:
            w_px, h_px = im.size
        h_cm = width_cm * h_px / w_px
    except Exception:
        h_cm = width_cm * 0.6
    cx = int(width_cm * EMU_PER_CM)
    cy = int(h_cm * EMU_PER_CM)
    doc_pr_id = hash(filename) % 100000 + 10
    return (
        '<w:r><w:rPr/><w:drawing>'
        f'<wp:inline distT="0" distB="0" distL="0" distR="0">'
        f'<wp:extent cx="{cx}" cy="{cy}"/>'
        f'<wp:docPr id="{doc_pr_id}" name="Hinh {doc_pr_id}"/>'
        f'<a:graphic><a:graphicData uri="{PIC_NS}">'
        '<pic:pic>'
        '<pic:nvPicPr><pic:cNvPr id="0" name=""/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="rId{rel_id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
        '<pic:spPr><a:xfrm><a:off x="0" y="0"/>'
        f'<a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
        '</pic:pic></a:graphicData></a:graphic>'
        '</wp:inline></w:drawing></w:r>'
    )


# ---------------------------------------------------------------------------
# Body items -> XML
# ---------------------------------------------------------------------------

def _table_xml(rows) -> str:
    if not rows:
        return ""
    ncols = max(len(r) for r in rows)
    grid = "".join(f'<w:gridCol w:w="{8200 // ncols}"/>' for _ in range(ncols))
    border = '<w:tblBorders>' + "".join(
        f'<w:{side} w:val="single" w:sz="4" w:space="0" w:color="444444"/>'
        for side in ("top", "left", "bottom", "right", "insideH", "insideV")
    ) + "</w:tblBorders>"
    tbl_pr = (
        '<w:tblPr><w:tblW w:w="0" w:type="auto"/>'
        f'{border}'
        '<w:tblCellMar>'
        '<w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/>'
        '<w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/>'
        '</w:tblCellMar></w:tblPr>'
    )
    trs = []
    for ri, row in enumerate(rows):
        header = ri == 0
        cells_xml = []
        for ci in range(ncols):
            text = row[ci] if ci < len(row) else ""
            runs = _md_inline_runs(text, size=SZ_TABLE, bold=header)
            tc_pr = (
                '<w:tcPr><w:tcW w:w="0" w:type="auto"/>'
                + ('<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' if header else "")
                + "</w:tcPr>"
            )
            cells_xml.append(
                f'<w:tc>{tc_pr}<w:p><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/>'
                f'<w:jc w:val="{ "center" if (header or ncols == 2) and ci > 0 else "both"}"/></w:pPr>{runs}</w:p></w:tc>'
            )
        trs.append(f"<w:tr>{''.join(cells_xml)}</w:tr>")
    return f"<w:tbl>{tbl_pr}<w:tblGrid>{grid}</w:tblGrid>{''.join(trs)}</w:tbl>"


def items_to_body_xml(items, image_rels: dict, cover_mode: bool) -> str:
    """Chuyển list item thành XML body. image_rels: filename -> (rId, width_cm)."""
    out = []
    for item in items:
        kind = item[0]
        if kind == "h":
            _, level, text = item
            if level == 1:
                continue  # phần bìa đã xử lý riêng
            if level == 2:
                pb = text not in ("MỤC LỤC",)  # mục lớn ngắt trang (trừ mục lục)
                out.append(_para(_run(text, size=SZ_H2, bold=True), align="left",
                                 page_break_before=pb, keep_next=True))
            else:
                out.append(_para(_run(text, size=SZ_H3, bold=True), align="left",
                                 keep_next=True))
        elif kind == "image":
            fname = item[1]
            rel = image_rels.get(Path(fname).name)
            if rel is None:
                continue
            rid, width = rel
            runs = image_runs(rid, Path(fname).name, width)
            out.append(_para(runs, align="center", spacing_after=40, keep_next=True))
        elif kind == "p":
            text = item[1]
            # chú thích bảng/hình: dòng \*Bảng N...\* hoặc *Hình N...* -> nghiêng căn giữa
            m = re.match(r"^\*+\s*(Bảng\s*\d|Hình\s*\d|Biểu đồ\s*\d).*$", text.strip())
            if m:
                inner = text.strip().strip("*").strip()
                out.append(_para(_run(inner, italic=True, size=SZ_TABLE),
                                align="center", spacing_after=120))
            elif text.startswith("- "):
                out.append(_para(_md_inline_runs(text[2:]), align="both", first_indent=True))
            else:
                out.append(_para(_md_inline_runs(text), align="both", first_indent=True))
        elif kind == "table":
            rows = item[1]
            out.append(_table_xml(rows))
            out.append(_para("", spacing_after=60))  # đệm sau bảng
    return "".join(out)


# ---------------------------------------------------------------------------
# OOXML package
# ---------------------------------------------------------------------------

CONTENT_TYPES_TEMPLATE = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
%s</Types>"""

RELS_ROOT = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>"""

RELS_DOC_TEMPLATE = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
%s</Relationships>"""

STYLES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="%s">
<w:docDefaults><w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>
<w:sz w:val="%d"/><w:szCs w:val="%d"/>
</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>
<w:spacing w:after="60" w:line="240" w:lineRule="auto"/>
</w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
</w:styles>""" % (W_NS, SZ_BODY, SZ_BODY)

SETTINGS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="%s">
<w:zoom w:percent="100"/>
<w:defaultTabStop w:val="720"/>
<w:evenAndOddHeaders w:val="0"/>
</w:settings>""" % W_NS

FOOTER = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="%s" xmlns:r="%s">
<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>
<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>
<w:fldChar w:fldCharType="begin"/></w:r>
<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>
<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>
<w:fldChar w:fldCharType="separate"/></w:r>
<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>
<w:t>1</w:t></w:r>
<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>
<w:fldChar w:fldCharType="end"/></w:r>
</w:p></w:ftr>""" % (W_NS, R_NS)


def _doc_props(title: str):
    core = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>%s</dc:title>
<dc:creator></dc:creator>
<cp:lastModifiedBy></cp:lastModifiedBy>
</cp:coreProperties>""" % _esc(title)
    app = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
<Application>Microsoft Office Word</Application>
</Properties>"""
    return core, app


def build_document_xml(body_xml: str, first_section: str = "") -> str:
    """2 section: bìa (không footer) + phần còn lại (footer số trang)."""
    m = PAGE_MARGIN_TW
    sect_cover = (
        '<w:sectPr>'
        '<w:pgSz w:w="11906" w:h="16838"/>'
        f'<w:pgMar w:top="{m["top"]}" w:right="{m["right"]}" w:bottom="{m["bottom"]}" '
        f'w:left="{m["left"]}" w:header="708" w:footer="677" w:gutter="0"/>'
        '</w:sectPr>'
    )
    sect_main = (
        '<w:sectPr>'
        f'<w:footerReference r:id="rId3" w:type="default"/>'
        '<w:pgSz w:w="11906" w:h="16838"/>'
        f'<w:pgMar w:top="{m["top"]}" w:right="{m["right"]}" w:bottom="{m["bottom"]}" '
        f'w:left="{m["left"]}" w:header="708" w:footer="677" w:gutter="0"/>'
        '<w:pgNumType w:fmt="decimal" w:start="1"/>'
        '</w:sectPr>'
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<w:document xmlns:w="{W_NS}" xmlns:r="{R_NS}" '
        f'xmlns:wp="{WP_NS}" xmlns:a="{A_NS}" xmlns:pic="{PIC_NS}">'
        f'<w:body>{body_xml}{first_section}{sect_main}</w:body></w:document>'
    )


def find_images(md: str) -> list:
    """Trả về danh sách tên tệp ảnh được tham chiếu trong md (duy nhất theo thứ tự)."""
    seen = []
    for m in re.finditer(r"^!\[[^\]]*\]\(([^)]+)\)\s*$", md, re.M):
        name = Path(m.group(1)).name
        if name not in seen and (FIG_DIR / name).exists():
            seen.append(name)
    return seen


def write_docx(path: Path, md_text: str, title: str, *, cover: bool = False,
               images: list = None, image_width_cm: float = 14.5):
    """Sinh .docx. Nếu cover=True: trang bìa + mục lục + section break."""
    items = parse_markdown(md_text)
    image_rels = {}
    image_parts = {}
    if images:
        for i, fname in enumerate(images):
            rid = str(10 + i)
            image_rels[fname] = (rid, image_width_cm)
            image_parts[f"word/media/{fname}"] = (FIG_DIR / fname).read_bytes()

    if cover:
        # Bìa -> section break (không footer) -> MỤC LỤC -> page break -> body
        items_no_cover_head = []
        toc_table_skipped = False
        for it in items:
            if it[0] == "h" and it[1] == 1:
                continue
            if it[0] == "h" and it[2] == "MỤC LỤC":
                continue
            if not toc_table_skipped and it[0] == "table":
                toc_table_skipped = True  # chỉ bỏ bảng MỤC LỤC đầu tiên
                continue
            items_no_cover_head.append(it)
        body_items = [x for x in items_no_cover_head if not (x[0] == "p" and x[1].startswith("Quảng Ngãi"))]
        # bỏ các dòng bìa đầu (Lĩnh vực/Tên dự án nằm trong khối h1 -> đã bỏ hết)
        body_xml = (
            cover_xml()
            + '<w:p><w:pPr>'
            '<w:spacing w:after="0"/><w:jc w:val="center"/>'
            '</w:pPr><w:pPr><w:sectPr>'
            '<w:pgSz w:w="11906" w:h="16838"/>'
            f'<w:pgMar w:top="{PAGE_MARGIN_TW["top"]}" w:right="{PAGE_MARGIN_TW["right"]}" '
            f'w:bottom="{PAGE_MARGIN_TW["bottom"]}" w:left="{PAGE_MARGIN_TW["left"]}" '
            'w:header="708" w:footer="677" w:gutter="0"/>'
            '</w:sectPr></w:pPr></w:p>'
            + _para(_run("MỤC LỤC", size=SZ_H2, bold=True), align="center")
            + toc_xml(md_text)
            + items_to_body_xml(body_items, image_rels, cover_mode=True)
        )
        doc_xml = build_document_xml(body_xml)
    else:
        body_xml = items_to_body_xml(items, image_rels, cover_mode=False)
        doc_xml = build_document_xml(body_xml)

    # rels cho ảnh
    image_rel_xml = "".join(
        f'<Relationship Id="rId{rid}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
        f'Target="media/{fname}"/>'
        for fname, (rid, _) in image_rels.items()
    )
    overrides = "".join(
        f'<Override PartName="/word/media/{f}" ContentType="image/png"/>'
        for f in image_parts
    )
    core, app = _doc_props(title)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CONTENT_TYPES_TEMPLATE % overrides)
        z.writestr("_rels/.rels", RELS_ROOT)
        z.writestr("word/document.xml", doc_xml)
        z.writestr("word/_rels/document.xml.rels", RELS_DOC_TEMPLATE % image_rel_xml)
        z.writestr("word/styles.xml", STYLES)
        z.writestr("word/settings.xml", SETTINGS)
        z.writestr("word/footer1.xml", FOOTER)
        z.writestr("docProps/core.xml", core)
        z.writestr("docProps/app.xml", app)
        for part, data in image_parts.items():
            z.writestr(part, data)
    return doc_xml


# ---------------------------------------------------------------------------
# Kiểm tra tuân thủ
# ---------------------------------------------------------------------------

def extract_docx_text(path: Path) -> str:
    with zipfile.ZipFile(path) as z:
        xml_bytes = z.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    texts = [t.text or "" for t in root.iter(f"{{{W_NS}}}t")]
    return "".join(texts)


def check_forbidden(text: str, source: str) -> list:
    hits = []
    low = text.lower()
    for pat in FORBIDDEN_PATTERNS:
        if pat.lower() in low:
            hits.append((source, pat))
    return hits


def count_iiib_words(md_text: str) -> int:
    body = md_text.split("**Tóm tắt kết quả**")[1]
    return len(VIMESESSE_WORD_RE.findall(body.lower()))


def estimate_pages(md_text: str, images: list = None) -> float:
    """Ước lượng trang A4: TNR 13pt single ~44 dòng/trang, ~14 từ/dòng."""
    words = len(re.findall(r"\S+", md_text))
    body_lines = words / 14.0
    # tiêu đề + bảng + ảnh
    md_tables = md_text.count("\n|")
    headings = len(re.findall(r"^#{2,3}\s", md_text, re.M))
    extra = headings * 1.5 + md_tables * 0.55
    img_lines = 0.0
    if images:
        try:
            from PIL import Image
            for f in images:
                with Image.open(FIG_DIR / f) as im:
                    w_px, h_px = im.size
                h_cm = 14.5 * h_px / w_px
                img_lines += (h_cm / 0.55) + 1.5  # 13pt line ~0.55cm + caption
        except Exception:
            img_lines += len(images) * 14
    total_lines = body_lines + extra + img_lines
    # bìa 1 trang + mục lục 1 trang
    return total_lines / 44.0 + 2.0


def validate_xml(doc_xml: str, label: str):
    try:
        ET.fromstring(doc_xml.encode("utf-8"))
        print(f"  [PASS] XML hop le: {label}")
    except ET.ParseError as e:
        print(f"  [FAIL] XML khong hop le: {label}: {e}")
        sys.exit(1)


def validate_docx_package(path: Path, label: str, expect_images: int):
    """Mở lại tệp, parse mọi part XML, kiểm ảnh nhúng."""
    with zipfile.ZipFile(path) as z:
        bad = z.testzip()
        if bad:
            print(f"  [FAIL] Zip hong: {label}: {bad}")
            sys.exit(1)
        for name in z.namelist():
            if name.endswith(".xml") or name.endswith(".rels"):
                try:
                    ET.fromstring(z.read(name))
                except ET.ParseError as e:
                    print(f"  [FAIL] XML part '{name}' khong hop le: {e}")
                    sys.exit(1)
        media = [n for n in z.namelist() if n.startswith("word/media/")]
        if expect_images and len(media) != expect_images:
            print(f"  [FAIL] {label}: du {len(media)} anh, mong doi {expect_images}")
            sys.exit(1)
        if media:
            print(f"  [PASS] {label}: {len(media)} anh duoc nhung hop le: {', '.join(Path(m).name for m in media)}")
        else:
            print(f"  [PASS] {label}: khong anh (dung theo thiet ke)")


def main():
    if not MD_IIIA.exists() or not MD_IIIB.exists():
        print("[FAIL] Khong tim thay file Markdown nguon trong docs/khkt/")
        sys.exit(1)

    md_iiia = MD_IIIA.read_text(encoding="utf-8")
    md_iiib = MD_IIIB.read_text(encoding="utf-8")

    images = find_images(md_iiia)
    print(f"Anh tham chieu trong IIIa: {images if images else '(khong)'}")

    print("Sinh", OUT_IIIA.name, "...")
    doc_iiia = write_docx(OUT_IIIA, md_iiia, "Bao cao KHKT Phu luc IIIa",
                          cover=True, images=images)
    validate_xml(doc_iiia, "IIIa document.xml")
    validate_docx_package(OUT_IIIA, "IIIa", len(images))

    print("Sinh", OUT_IIIB.name, "...")
    doc_iiib = write_docx(OUT_IIIB, md_iiib, "Bao cao Tom tat Phu luc IIIb")
    validate_xml(doc_iiib, "IIIb document.xml")
    validate_docx_package(OUT_IIIB, "IIIb", 0)

    all_ok = True

    text_iiia = extract_docx_text(OUT_IIIA)
    text_iiib = extract_docx_text(OUT_IIIB)

    # 1. từ cấm
    forbidden = check_forbidden(text_iiia, "IIIa") + check_forbidden(text_iiib, "IIIb")
    forbidden += check_forbidden(md_iiia, "IIIa.md") + check_forbidden(md_iiib, "IIIb.md")
    if forbidden:
        all_ok = False
        print("  [FAIL] Phat hien tu cam:")
        for src, pat in forbidden:
            print(f"    - {src}: '{pat}'")
    else:
        print("  [PASS] 0 tu cam (ten truong/hoc sinh/lop/URL/QR) trong ca .docx va .md")

    # 2. số từ IIIb
    wc_doc = len(VIMESESSE_WORD_RE.findall(
        text_iiib.split("Tóm tắt kết quả")[1].lower())) if "Tóm tắt kết quả" in text_iiib else -1
    wc_md = count_iiib_words(md_iiib)
    print(f"  So tu Tom tat IIIb: docx={wc_doc}, md={wc_md} (gioi han <= 300)")
    if wc_doc > 300 or wc_md > 300:
        all_ok = False
        print("  [FAIL] Vuot gioi han 300 tu!")
    else:
        print("  [PASS] Tom tat IIIb <= 300 tu")

    # 3. ước lượng trang IIIa (11-14,5 an toan, 15 la tran)
    est = estimate_pages(md_iiia, images)
    print(f"  Uoc luong so trang Phu luc IIIa: ~{est:.1f} trang (muc tieu 11-14,5; tran 15)")
    if est > 14.5:
        all_ok = False
        print(f"  [FAIL] Uoc luong {est:.1f} trang vuot muc an toan 14,5!")
    elif est < 11.0:
        print(f"  [WARN] Uoc luong {est:.1f} trang nho hon muc toi thieu 11 (phu luc khong yeu cau toi thieu, chi la khuyen nghi)")
    else:
        print("  [PASS] Uoc luong trang IIIa nam trong khoang an toan 11-14,5")

    # 4. đối chiếu đọc ngược
    def norm(s):
        s = re.sub(r"[*`#|]", "", s)
        return re.sub(r"\s+", " ", s).strip()

    docx_norm = norm(text_iiia)
    docx_nospace = re.sub(r"\s+", "", docx_norm)
    missing = []
    for line in md_iiia.splitlines():
        clean = norm(line)
        # dòng gạch đầu dòng "- " bị bỏ tiền tố khi render docx
        if clean.startswith("- "):
            clean = clean[2:]
        if len(clean) > 40 and clean not in docx_norm \
                and re.sub(r"\s+", "", clean) not in docx_nospace:
            missing.append(clean[:60])
    if missing:
        all_ok = False
        print(f"  [WARN] {len(missing)} doan dai chua doi chieu duoc:")
        for m in missing[:5]:
            print("    -", m)
    else:
        print("  [PASS] Doc nguoc: toan bo doan van khop voi Markdown nguon")

    print()
    if all_ok:
        print("=== KET QUA: TAT CA KIEM TRA TUAN THU PHU LUC IIIa/IIIb: PASS ===")
    else:
        print("=== KET QUA: CO KIEM TRA KHONG DAT - HAY SUA TRUOC KHI NOP ===")
        sys.exit(1)


if __name__ == "__main__":
    main()
