# Renders a single box-lunch label to a PIL image, sized for Brother DK-1201
# die-cut labels (29mm x 90mm — "1.1 x 3.5 in"). The label is LANDSCAPE: text
# reads along the long (90mm) edge.
#
# Label kinds (by the "kind" field):
#   "child"        — a kid's lunch: DATE / NAME (big) / School·Grade / Meal / portion.
#                    If a "feedbackUrl" is present, a QR is added on the right — scan
#                    it (box goes home) to open the app and rate the meal.
#   "family_tray"  — like child, but the tray name headlines and a FAMILY TRAY chip
#   "box"          — a nameless bulk box: DATE / MEAL (big) / School / portion + BOX n OF N
#   "school_header"— an inverted "title card" that tops each school's strip:
#                    SCHOOL NAME (big) / date · N lunches
#
# Deliberately NO allergen line — due diligence happens at order time.

from PIL import Image, ImageDraw, ImageFont
import os

# DK-1201 = 29mm x 90mm. At 300 dpi the printable area is ~991 x 306 dots.
# We draw landscape (long edge horizontal); the printer rotation is set in config.
WIDTH = 991    # along the 90mm length
HEIGHT = 306   # across the 29mm width
MARGIN = 14
GAP = 7        # vertical space between lines
QR_BOX = 240   # target QR size (px); ~20mm — big enough to scan off thermal stock
QR_LANE = 262  # horizontal space reserved on the right when a QR is shown


def _font(size, bold=False):
    path = ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
            else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    if os.path.exists(path):
        return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def _text_w(draw, text, font):
    box = draw.textbbox((0, 0), text, font=font)
    return box[2] - box[0]


def _fit(draw, text, max_w, start, bold=True, min_size=16):
    """Largest font (<= start) at which `text` fits in max_w."""
    size = start
    while size > min_size:
        font = _font(size, bold)
        if _text_w(draw, text, font) <= max_w:
            return font
        size -= 2
    return _font(min_size, bold)


def _wrap(draw, text, max_w, font):
    """Greedily wrap `text` into lines that each fit within max_w."""
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if _text_w(draw, trial, font) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _qr_image(data):
    """A crisp QR for `data`, or None if the qrcode lib isn't installed (so a missing
    dependency degrades to a normal label instead of breaking printing). Uses integer
    module pixels (no blurry resize) and low error-correction so the squares stay big
    and scannable when printed on thermal stock."""
    try:
        import qrcode
        qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_L, border=4)
        qr.add_data(data)
        qr.make(fit=True)
        modules = qr.modules_count + 2 * qr.border
        qr.box_size = max(4, QR_BOX // modules)  # whole-pixel modules → sharp edges
        return qr.make_image(fill_color="black", back_color="white").convert("RGB")
    except Exception:
        return None


def _compose(lines, invert=False, qr=None, qr_caption=None):
    """Draw a vertically-centred stack of (text, font, is_chip) lines. When `qr` is
    given, reserve a lane on the right for it and centre the text in what's left.
    `qr_caption` (e.g. "Scan for nutrition facts") is printed under the QR."""
    bg, fg = ("black", "white") if invert else ("white", "black")
    img = Image.new("RGB", (WIDTH, HEIGHT), bg)
    draw = ImageDraw.Draw(img)

    lane = QR_LANE if qr is not None else 0
    if qr is not None:
        qw, qh = qr.size
        lane_cx = WIDTH - QR_LANE + QR_LANE // 2
        if qr_caption:
            cap_font = _font(18, bold=True)
            cap_lines = _wrap(draw, qr_caption.upper(), QR_LANE - 8, cap_font)
            ca, cd = cap_font.getmetrics()
            line_h = ca + cd
            cap_h = line_h * len(cap_lines) + 3 * (len(cap_lines) - 1)
            block_h = qh + 8 + cap_h
            qy = max(MARGIN, (HEIGHT - block_h) // 2)
            img.paste(qr, (lane_cx - qw // 2, qy))
            ty = qy + qh + 8
            for cl in cap_lines:
                cw = _text_w(draw, cl, cap_font)
                draw.text((lane_cx - cw // 2, ty), cl, font=cap_font, fill=fg)
                ty += line_h + 3
        else:
            img.paste(qr, (lane_cx - qw // 2, (HEIGHT - qh) // 2))
    x0, x1 = MARGIN, WIDTH - MARGIN - lane
    cx = (x0 + x1) // 2

    heights = []
    for _, font, _is_chip in lines:
        ascent, descent = font.getmetrics()
        heights.append(ascent + descent)
    total = sum(heights) + GAP * (len(lines) - 1)
    y = max(MARGIN, (HEIGHT - total) // 2)

    for i, (text, font, is_chip) in enumerate(lines):
        w = _text_w(draw, text, font)
        x = cx - w // 2
        if is_chip:
            pill, ink = ("white", "black") if invert else ("black", "white")
            draw.rounded_rectangle([x - 16, y - 2, x + w + 16, y + heights[i] + 4], radius=14, fill=pill)
            draw.text((x, y), text, font=font, fill=ink)
        else:
            draw.text((x, y), text, font=font, fill=fg)
        y += heights[i] + GAP
    return img


def render(label: dict) -> Image.Image:
    kind = label.get("kind", "child")
    probe = ImageDraw.Draw(Image.new("RGB", (WIDTH, HEIGHT), "white"))
    date = label.get("deliveryDateLabel", "")
    school = label.get("schoolName", "")

    # ---- School header / divider card (inverted) ----
    if kind == "school_header":
        count = label.get("count")
        bits = [b for b in [date, (f"{count} lunches" if count else "")] if b]
        inner = WIDTH - 2 * MARGIN
        lines = [(school.upper() or "SCHOOL", _fit(probe, school.upper() or "SCHOOL", inner, 90, True, 36), False)]
        if bits:
            lines.append(("   •   ".join(bits), _font(32, bold=False), False))
        return _compose(lines, invert=True)

    # ---- Nameless bulk box (never has a QR) ----
    if kind == "box":
        inner = WIDTH - 2 * MARGIN
        meal = label.get("meal", "") or "Lunch"
        lines = []
        if date:
            lines.append((date, _font(26, bold=True), False))
        lines.append((meal, _fit(probe, meal, inner, 76, True, 28), False))
        if school:
            lines.append((school, _fit(probe, school, inner, 26, False, 14), False))
        chips = []
        portion = (label.get("portion") or "").upper()
        if portion:
            chips.append(portion)
        idx, tot = label.get("boxIndex"), label.get("boxTotal")
        if idx and tot:
            chips.append(f"{label.get('unit', 'BOX')} {idx} OF {tot}")
        if chips:
            lines.append(("    ".join(chips), _font(24, bold=True), True))
        return _compose(lines)

    # ---- Child / family-tray lunch (child labels may carry a feedback QR) ----
    qr = _qr_image(label["feedbackUrl"]) if (kind == "child" and label.get("feedbackUrl")) else None
    text_w = WIDTH - 2 * MARGIN - (QR_LANE if qr is not None else 0)
    lines = []
    if date:
        lines.append((date, _font(24, bold=True), False))
    if kind == "family_tray":
        name = label.get("childName") or "FAMILY TRAY"
    else:
        name = label.get("childName") or "—"
    lines.append((name, _fit(probe, name, text_w, 76, True, 28), False))
    grade = label.get("grade", "")
    sub = " · ".join([s for s in [school, (f"Grade {grade}" if grade else "")] if s])
    if sub:
        lines.append((sub, _fit(probe, sub, text_w, 24, False, 13), False))
    meal = label.get("meal", "")
    if meal:
        lines.append((meal, _fit(probe, meal, text_w, 36, True, 16), False))
    chips = []
    portion = (label.get("portion") or "").upper()
    if portion:
        chips.append(portion)
    if kind == "family_tray":
        chips.append("FAMILY TRAY")
    if label.get("emergency"):
        chips.append("EMERGENCY")
    if chips:
        lines.append(("   ".join(chips), _font(22, bold=True), True))
    return _compose(lines, qr=qr, qr_caption=("Scan for nutrition facts" if qr is not None else None))
