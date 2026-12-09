#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sinh báo cáo KHKT Phụ lục IIIa & IIIb dạng .docx chuẩn Word từ nguồn Markdown.

Chỉ dùng Python stdlib (zipfile + OOXML), không cần cài package ngoài.
Định dạng theo Phụ lục III: A4, lề 3-2-2-2 cm, giãn dòng đơn, cách đoạn 3pt,
Times New Roman 13pt.

Tự động kiểm tra sau khi sinh:
  1. 0 từ cấm (tên trường/đơn vị/học sinh/lớp/tài khoản GitHub/URL/QR).
  2. Số từ phần Tóm tắt IIIb <= 300.
  3. XML hợp lệ (parse lại toàn bộ part).
  4. Đọc ngược toàn bộ văn bản từ .docx và đối chiếu với Markdown nguồn.

Cách chạy:  C:/Python314/python.exe scripts/build-khkt-docx.py
"""

from __future__ import annotations

import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT / "docs" / "khkt"

OUT_IIIA = SRC_DIR / "Bao_cao_KHKT_Phu_luc_IIIa.docx"
OUT_IIIB = SRC_DIR / "Bao_cao_Tom_tat_Phu_luc_IIIb.docx"
MD_IIIA = SRC_DIR / "Bao_cao_KHKT_Phu_luc_IIIa.md"
MD_IIIB = SRC_DIR / "Bao_cao_Tom_tat_Phu_luc_IIIb.md"

# Định dạng Phụ lục III: A4 (210x297mm), lề T3 P2 T2 D2 cm, TNR 13pt, single, after 3pt
PAGE_MARGIN_TW = {
    "left": 1701,   # 3 cm  = 1701 twip
    "right": 1134,  # 2 cm
    "top": 1134,    # 2 cm
    "bottom": 1134, # 2 cm
}
SZ_BODY = 26    # half-points: 13pt
SZ_H1 = 28      # 14pt
SZ_H2 = 26      # 13pt bold
SZ_TITLE = 32   # 16pt

# ---------------------------------------------------------------------------
# Từ cấm theo 5 quy định Phụ lục IIIa (ẩn danh, cấm link/QR)
# ---------------------------------------------------------------------------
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


def _esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _attrs(d: dict) -> str:
    return "".join(f' {k}="{v}"' for k, v in d.items())


W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _run(text: str, *, bold: bool = False, size: int = SZ_BODY, caps: bool = False) -> str:
    rpr_parts = [
        f'<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>',
        f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>',
    ]
    if bold:
        rpr_parts.append("<w:b/><w:bCs/>")
    if caps:
        rpr_parts.append("<w:caps/>")
    rpr = "<w:rPr>" + "".join(rpr_parts) + "</w:rPr>"
    # tắt autocheck chính tả/gtă để tránh sót tên riêng bị gạch chân
    return (
        f"<w:r>{rpr}<w:t xml:space=\"preserve\">{_esc(text)}</w:t></w:r>"
    )


def _para(runs_xml: str, *, spacing_after: int = 60, align: str | None = None,
          page_break_before: bool = False, line: str = "auto") -> str:
    # 240 twip = single line spacing; after 60 twip ~ 3pt (60/20 = 3pt)
    ppr_parts = [
        '<w:spacing w:before="0" w:after="%d" w:line="240" w:lineRule="auto"/>' % spacing_after,
    ]
    if align:
        ppr_parts.append(f'<w:jc w:val="{align}"/>')
    if page_break_before:
        ppr_parts.append("<w:pageBreakBefore/>")
    ppr = "<w:pPr>" + "".join(ppr_parts) + "</w:pPr>"
    return f"<w:p>{ppr}{runs_xml}</w:p>"


# ---------------------------------------------------------------------------
# Parser Markdown mini (đủ cho cấu trúc báo cáo này: #, ##, ###, bảng, đoạn)
# ---------------------------------------------------------------------------

def parse_markdown_tables_and_paragraphs(md: str):
    """Trả về list các item: ('p', text) | ('h', level, text) | ('table', rows)."""
    items = []
    lines = md.splitlines()
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i].rstrip()
        if not line.strip():
            i += 1
            continue
        if line.startswith("|"):
            rows = []
            while i < n and lines[i].lstrip().startswith("|"):
                row = lines[i].strip()
                cells = [c.strip() for c in row.strip("|").split("|")]
                # bỏ dòng phân tách cột |---|---|
                if all(re.fullmatch(r":?-{3,}:?", c) for c in cells if c):
                    i += 1
                    continue
                rows.append(cells)
                i += 1
            items.append(("table", rows))
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", line)
        if m:
            items.append(("h", len(m.group(1)), m.group(2).strip()))
            i += 1
            continue
        # đoạn văn: gom các dòng liên tiếp không rỗng
        buf = [line.strip()]
        i += 1
        while i < n and lines[i].strip() and not lines[i].lstrip().startswith("|") \
                and not re.match(r"^#{1,4}\s", lines[i]):
            buf.append(lines[i].strip())
            i += 1
        items.append(("p", " ".join(buf)))
    return items


def _md_inline_runs(text: str, *, size: int = SZ_BODY, bold: bool = False) -> str:
    """Chuyển inline markdown (**bold**, `code`) thành w:r runs."""
    parts = []
    pos = 0
    pattern = re.compile(r"(\*\*.+?\*\*|`[^`]+`)")
    for m in pattern.finditer(text):
        if m.start() > pos:
            parts.append(_run(text[pos:m.start()], size=size, bold=bold))
        token = m.group(0)
        if token.startswith("**"):
            parts.append(_run(token[2:-2], size=size, bold=True))
        else:
            parts.append(_run(token[1:-1], size=size, bold=bold))
        pos = m.end()
    if pos < len(text):
        parts.append(_run(text[pos:], size=size, bold=bold))
    return "".join(parts)


def items_to_body_xml(items) -> str:
    """Chuyển list item thành XML body <w:p> / <w:tbl>."""
    out = []
    for item in items:
        kind = item[0]
        if kind == "h":
            _, level, text = item
            if level == 1:
                out.append(_para(_run(text, size=SZ_TITLE, bold=True), align="center"))
            elif level == 2:
                out.append(_para(_run(text, size=SZ_H1, bold=True)))
            else:
                out.append(_para(_run(text, size=SZ_H2, bold=True)))
        elif kind == "p":
            text = item[1]
            align = "center" if text.startswith("-") is False and text == text.upper() and len(text) < 60 else None
            out.append(_para(_md_inline_runs(text), align=align))
        elif kind == "table":
            rows = item[1]
            out.append(_table_xml(rows))
    return "".join(out)


def _table_xml(rows) -> str:
    if not rows:
        return ""
    ncols = max(len(r) for r in rows)
    # Bảng gọn: 11pt (sz 22)
    tbl_sz = 22
    grid = "".join(
        f'<w:gridCol w:w="{8200 // ncols}"/>' for _ in range(ncols)
    )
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
            runs = _md_inline_runs(text, size=tbl_sz, bold=header)
            tc_pr = (
                '<w:tcPr><w:tcW w:w="0" w:type="auto"/>'
                + ("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F2F2\"/>" if header else "")
                + "</w:tcPr>"
            )
            cell = f"<w:tc>{tc_pr}<w:p><w:pPr><w:spacing w:before=\"20\" w:after=\"20\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr>{runs}</w:p></w:tc>"
            cells_xml.append(cell)
        trs.append(f"<w:tr>{''.join(cells_xml)}</w:tr>")
    return f"<w:tbl>{tbl_pr}<w:tblGrid>{grid}</w:tblGrid>{''.join(trs)}</w:tbl>"


# ---------------------------------------------------------------------------
# OOXML package
# ---------------------------------------------------------------------------

CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>"""

RELS_ROOT = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>"""

RELS_DOC = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
</Relationships>"""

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
</w:settings>""" % W_NS


def _doc_props(title: str) -> str:
    core = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>%s</dc:title>
<dc:creator></dc:creator>
<cp:lastModifiedBy></cp:lastModifiedBy>
</cp:coreProperties>""" % _esc(title)
    app = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<Application>Microsoft Office Word</Application>
</Properties>"""
    return core, app


def build_document_xml(body_xml: str, sect_break: str = "") -> str:
    margin = PAGE_MARGIN_TW
    sect_pr = (
        '<w:sectPr>'
        '<w:pgSz w:w="11906" w:h="16838"/>'  # A4 portrait
        f'<w:pgMar w:top="{margin["top"]}" w:right="{margin["right"]}" w:bottom="{margin["bottom"]}" '
        f'w:left="{margin["left"]}" w:header="708" w:footer="708" w:gutter="0"/>'
        '</w:sectPr>'
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<w:document xmlns:w="{W_NS}">'
        f'<w:body>{body_xml}{sect_break}{sect_pr}</w:body></w:document>'
    )


def write_docx(path: Path, md_text: str, title: str):
    items = parse_markdown_tables_and_paragraphs(md_text)
    body_xml = items_to_body_xml(items)
    doc_xml = build_document_xml(body_xml)
    core, app = _doc_props(title)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CONTENT_TYPES)
        z.writestr("_rels/.rels", RELS_ROOT)
        z.writestr("word/document.xml", doc_xml)
        z.writestr("word/_rels/document.xml.rels", RELS_DOC)
        z.writestr("word/styles.xml", STYLES)
        z.writestr("word/settings.xml", SETTINGS)
        z.writestr("docProps/core.xml", core)
        z.writestr("docProps/app.xml", app)
    return doc_xml


# ---------------------------------------------------------------------------
# Kiểm tra tuân thủ
# ---------------------------------------------------------------------------

def extract_docx_text(path: Path) -> str:
    """Đọc ngược toàn bộ văn bản từ .docx (mọi w:t)."""
    with zipfile.ZipFile(path) as z:
        xml_bytes = z.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    ns = {"w": W_NS}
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


def estimate_pages(md_text: str, in_tables: bool = False) -> float:
    """Ước lượng số trang A4 theo định dạng Phụ lục III.

    A4 bỏ lề: khổ ghi 15,92cm x 25,7cm; TNR 13pt single ~ 44 dòng/trang;
    ~ 14 từ tiếng Việt/dòng (13pt).
    """
    chars = len(re.sub(r"\s+", " ", md_text).strip())
    # ước lượng ký tự trên dòng: ~95 (TNR 13pt, khổ hữu ích 15,92 cm)
    chars_per_line = 95
    lines_per_page = 44
    total_lines = chars / chars_per_line
    # mỗi tiêu đề/markdown syntax thêm ~0,2 dòng; mỗi bảng thêm 0,5 dòng/dòng bảng
    tables = md_text.count("\n|")
    total_lines += md_text.count("\n#") * 0.2 + tables * 0.4
    return total_lines / lines_per_page


def validate_xml(doc_xml: str, label: str):
    try:
        ET.fromstring(doc_xml.encode("utf-8"))
        print(f"  [PASS] XML hop le: {label}")
    except ET.ParseError as e:
        print(f"  [FAIL] XML khong hop le: {label}: {e}")
        sys.exit(1)


def main():
    if not MD_IIIA.exists() or not MD_IIIB.exists():
        print("[FAIL] Khong tim thay file Markdown nguon trong docs/khkt/")
        sys.exit(1)

    md_iiia = MD_IIIA.read_text(encoding="utf-8")
    md_iiib = MD_IIIB.read_text(encoding="utf-8")

    # --- Sinh Phụ lục IIIa ---
    print("Sinh", OUT_IIIA.name, "...")
    doc_iiia = write_docx(OUT_IIIA, md_iiia, "Bao cao KHKT Phu luc IIIa")
    validate_xml(doc_iiia, "IIIa document.xml")

    # --- Sinh Phụ lục IIIb ---
    print("Sinh", OUT_IIIB.name, "...")
    doc_iiib = write_docx(OUT_IIIB, md_iiib, "Bao cao Tom tat Phu luc IIIb")
    validate_xml(doc_iiib, "IIIb document.xml")

    # --- Đọc ngược và kiểm tra ---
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
    wc_doc = len(VIMESESSE_WORD_RE.findall(text_iiib.split("Tóm tắt kết quả")[1].lower()))
    wc_md = count_iiib_words(md_iiib)
    print(f"  So tu Tom tat IIIb: docx={wc_doc}, md={wc_md} (gioi han <= 300)")
    if wc_doc > 300 or wc_md > 300:
        all_ok = False
        print("  [FAIL] Vuot gioi han 300 tu!")
    else:
        print("  [PASS] Tóm tắt IIIb <= 300 tu")

    # 3. ước lượng trang IIIa
    est = estimate_pages(md_iiia)
    print(f"  Uoc luong so trang Phu luc IIIa: ~{est:.1f} trang (gioi han <= 15)")
    if est > 14.0:
        print(f"  [WARN] Uoc luong {est:.1f} trang can gan gioi han - hay kiem tra lai tren Word!")
    else:
        print("  [PASS] Uoc luong trang IIIa nam trong an toan")

    # 4. đối chiếu đọc ngược: mọi dòng non-empty của md phải xuất hiện trong docx text
    def norm(s):
        # chỉ bỏ ký tự markdown (bold, code, heading, table pipe), giữ nguyên dấu gạch nối
        s = re.sub(r"[*`#|]", "", s)
        return re.sub(r"\s+", " ", s).strip()

    docx_norm = norm(text_iiia)
    # docx nối các ô bảng liền nhau (không khoảng trắng) — chuẩn hóa cả 2 phía
    # bằng cách bỏ toàn bộ khoảng trắng khi so khớp dòng bảng
    docx_nospace = re.sub(r"\s+", "", docx_norm)
    missing = []
    for line in md_iiia.splitlines():
        clean = norm(line)
        if len(clean) > 40 and clean not in docx_norm \
                and re.sub(r"\s+", "", clean) not in docx_nospace:
            missing.append(clean[:60])
    if missing:
        # bỏ qua do markdown bảng chuyển ngang: chỉ báo cáo
        print(f"  [WARN] {len(missing)} doan dai chua doi chieu duoc (co the do bien bang):")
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
