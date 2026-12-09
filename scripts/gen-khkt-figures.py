#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sinh 3 hình minh họa PNG sạch (không mặt người, không logo, không URL) cho báo cáo KHKT.

Dùng Pillow (đã có sẵn trong máy). Chạy:
  C:/Python314/python.exe -X utf8 scripts/gen-khkt-figures.py
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "khkt" / "figures"
OUT_DIR.mkdir(parents=True, exist_ok=True)

SCALE = 2  # vẽ 2x để nét khi chèn vào Word

FONT_PATHS = [
    r"C:\Windows\Fonts\times.ttf",
    r"C:\Windows\Fonts\arial.ttf",
]


def font(size: int, bold: bool = False):
    candidates = ([r"C:\Windows\Fonts\timesbd.ttf"] if bold else []) + FONT_PATHS
    for p in candidates:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def rr(d, box, r=12, **kw):
    d.rounded_rectangle(box, radius=r, **kw)


def draw_architecture(path: Path):
    """Hình 1: Sơ đồ kiến trúc lai ba tầng của hệ thống."""
    W, H = 1200, 900
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    f_big = font(23, bold=True)
    f = font(19)
    f_small = font(16)

    def rbox(box, title, lines, fill, outline, title_h=44):
        rr(d, box, fill=fill, outline=outline, width=3)
        x0, y0, x1, y1 = box
        d.text(((x0 + x1) // 2, y0 + title_h // 2 + 8), title, font=f_big, fill="black", anchor="mm")
        yy = y0 + title_h + 22
        for ln in lines:
            d.text(((x0 + x1) // 2, yy), ln, font=f_small, fill="black", anchor="mm")
            yy += 26

    # Tầng 3: dải kiểm chứng bao phủ phía trên
    rbox((90, 60, W - 90, 210),
         "TẦNG 3 — KIỂM CHỨNG ĐỊNH LƯỢNG TỰ ĐỘNG",
         ["Kiểm toán đảo chiều toàn kho 9.203 mục từ sau mỗi thay đổi",
          "Bộ 50 câu chuẩn · ma trận 126 tình huống kiểm thử thực tế"],
         "#eef3fa", "#1f4e79")

    # Tầng 2
    rbox((90, 300, W - 90, 460),
         "TẦNG 2 — AI THEO NGỮ CẢNH (RAG, CẦN MẠNG)",
         ["Truy hồi bảng từ điển đa nghĩa và cặp câu song ngữ tương đồng",
          "Giải nhập nhằng nghĩa theo ngữ cảnh toàn câu · bộ nhớ đệm theo câu"],
         "#fdf1e7", "#b26b00")

    # Tầng 1
    rbox((90, 550, W - 90, 710),
         "TẦNG 1 — TRA CỨU CỤC BỘ (TỨC THỜI, NGOẠI TUYẾN)",
         ["Khớp từ / cụm chính xác + chuẩn hóa biến thể phương ngữ",
          "Bộ nhớ dịch 6.327 cặp câu · giải mã Viterbi cho câu chưa khớp"],
         "#eef7ee", "#1e7a1e")

    # Đầu vào
    rr(d, (330, 770, W - 330, 830), fill="#f2f2f2", outline="#555555", width=2)
    d.text((W // 2, 800), "Đầu vào: câu tiếng Việt hoặc tiếng Xơ Đăng", font=f, fill="black", anchor="mm")

    def varrow(x, y_from, y_to, label=None, label_dx=16):
        d.line((x, y_from, x, y_to), fill="black", width=4)
        d.polygon([(x - 10, y_to + 2), (x + 10, y_to + 2), (x, y_to - 14)], fill="black")
        if label:
            d.text((x + label_dx, (y_from + y_to) // 2), label, font=f_small, fill="black", anchor="lm")

    # Đầu vào -> Tầng 1
    varrow(W // 2, 770, 714)
    # Tầng 1 -> Tầng 2 (câu tự do chưa khớp)
    varrow(W // 2, 550, 464, "câu tự do chưa khớp → nâng cấp AI")
    # Tầng 1/2 -> Tầng 3 (audit), mũi tên đứt nét lên hai bên
    for x in (250, W - 250):
        d.line((x, 300, x, 214), fill="#666666", width=3)
        for yy in range(300, 214, -12):
            d.line((x - 5, yy, x + 5, yy - 8), fill="#666666", width=2)
        d.polygon([(x - 9, 218), (x + 9, 218), (x, 204)], fill="#666666")
    d.text((W // 2, 254), "đo lường, kiểm chứng sau mỗi thay đổi", font=f_small, fill="#333333", anchor="mm")

    # Nhánh trả kết quả tức thì bên phải tầng 1
    d.line((W - 90, 630, W - 40, 630), fill="black", width=4)
    d.text((W - 40, 630), "khớp trọn vẹn\n→ trả tức thì", font=f_small, fill="black", anchor="lm")

    img = img.resize((W * SCALE, H * SCALE), Image.LANCZOS)
    img.save(path, dpi=(220, 220))


def draw_provenance(path: Path):
    """Hình 2: Biểu đồ cột kết quả kiểm chứng nguồn gốc kho từ điển 9.203 mục."""
    W, H = 1200, 640
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    f = font(20)
    f_small = font(17)
    f_axis = font(16)

    data = [
        ("Xác thực đa nguồn\n(≥ 2 cụm độc lập)", 42.13, "#1f4e79"),
        ("Nguồn học thuật\nbậc A", 65.14, "#2e75b6"),
        ("Sẵn dùng\n(đã kiểm định)", 78.10, "#548235"),
        ("Chờ giáo viên\nbản ngữ duyệt", 21.90, "#bf8f00"),
        ("Độ phủ ghi âm\nbản ngữ", 100.00, "#c00000"),
    ]
    left, right, top, bottom = 130, W - 60, 90, H - 110
    plot_w = right - left
    # axes
    d.line((left, top, left, bottom), fill="black", width=3)
    d.line((left, bottom, right, bottom), fill="black", width=3)
    # gridlines + y labels
    for pct in (0, 20, 40, 60, 80, 100):
        y = bottom - (bottom - top) * pct / 100
        d.line((left, y, right, y), fill="#cccccc", width=1)
        d.text((left - 16, y), f"{pct}%", font=f_axis, fill="black", anchor="rm")
    # bars
    n = len(data)
    slot = plot_w / n
    bar_w = slot * 0.52
    for i, (label, val, color) in enumerate(data):
        cx = left + slot * (i + 0.5)
        x0 = cx - bar_w / 2
        y0 = bottom - (bottom - top) * val / 100
        d.rectangle((x0, y0, x0 + bar_w, bottom), fill=color)
        d.text((cx, y0 - 16), f"{val:.2f}%".replace(".", ","), font=f, fill="black", anchor="mm")
        # wrap label lines
        lines = label.split("\n")
        yy = bottom + 26
        for ln in lines:
            d.text((cx, yy), ln, font=f_small, fill="black", anchor="mm")
            yy += 26
    d.text((left, 46), "Kết quả kiểm chứng nguồn gốc kho từ điển 9.203 mục từ",
           font=font(24, bold=True), fill="black", anchor="lm")

    img = img.resize((W * SCALE, H * SCALE), Image.LANCZOS)
    img.save(path, dpi=(220, 220))


def draw_translation(path: Path):
    """Hình 3: Biểu đồ cột nhóm kết quả dịch hai chiều và kiểm thử."""
    W, H = 1200, 640
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    f = font(20)
    f_small = font(17)
    f_axis = font(16)

    groups = [
        ("Đảo chiều Việt → XĐ → Việt", [("Khớp nguyên văn", 72.15, "#1f4e79"), ("Tương thích", 99.97, "#2e75b6")]),
        ("Đảo chiều XĐ → Việt → XĐ", [("Khớp nguyên văn", 73.28, "#1f4e79"), ("Tương thích", 100.00, "#2e75b6")]),
        ("Ma trận 126 tình huống", [("Kho đầy đủ", 90.46, "#548235"), ("Gói tĩnh", 68.62, "#a9d18e")]),
        ("5.822 cặp câu (bộ nhớ dịch)", [("Chiều Việt → XĐ", 97.37, "#c00000"), ("Chiều XĐ → Việt", 97.29, "#e06666")]),
    ]
    left, right, top, bottom = 130, W - 60, 90, H - 110
    plot_w = right - left
    d.line((left, top, left, bottom), fill="black", width=3)
    d.line((left, bottom, right, bottom), fill="black", width=3)
    for pct in (0, 20, 40, 60, 80, 100):
        y = bottom - (bottom - top) * pct / 100
        d.line((left, y, right, y), fill="#cccccc", width=1)
        d.text((left - 16, y), f"{pct}%", font=f_axis, fill="black", anchor="rm")

    n = len(groups)
    slot = plot_w / n
    bar_w = slot * 0.26
    for gi, (glabel, bars) in enumerate(groups):
        gxc = left + slot * (gi + 0.5)
        for bi, (blabel, val, color) in enumerate(bars):
            cx = gxc + (bi - 0.5) * (bar_w + 14)
            x0 = cx - bar_w / 2
            y0 = bottom - (bottom - top) * val / 100
            d.rectangle((x0, y0, x0 + bar_w, bottom), fill=color)
            d.text((cx, y0 - 16), f"{val:.2f}%".replace(".", ","), font=f_axis, fill="black", anchor="mm")
            d.text((cx, bottom + 26), blabel.split()[0], font=f_axis, fill="black", anchor="mm")
        # group label (2 lines)
        d.text((gxc, bottom + 52), glabel.split("(")[0].strip(), font=f_small, fill="black", anchor="mm")
        if "(" in glabel:
            d.text((gxc, bottom + 78), "(" + glabel.split("(")[1], font=f_axis, fill="black", anchor="mm")

    d.text((left, 46), "Kết quả kiểm định engine dịch hai chiều trên toàn kho 9.203 mục từ",
           font=font(24, bold=True), fill="black", anchor="lm")

    img = img.resize((W * SCALE, H * SCALE), Image.LANCZOS)
    img.save(path, dpi=(220, 220))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    draw_architecture(OUT_DIR / "hinh-1-kien-truc.png")
    draw_provenance(OUT_DIR / "hinh-2-kiem-chung.png")
    draw_translation(OUT_DIR / "hinh-3-dich-thuat.png")
    for p in sorted(OUT_DIR.glob("*.png")):
        print("OK", p.name, p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
