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
CHIP_GAP = 16  # extra space above a chip line (e.g. portion) so it's set apart
QR_BOX = 240   # target QR size (px); ~20mm — big enough to scan off thermal stock
QR_LANE = 262  # horizontal space reserved on the right when a QR is shown
SPINE = 64     # width of the branded left ribbon on lunch labels
SPINE_TEXT = "Catertots.com"


def _font(size, bold=False):
    path = ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
            else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    if os.path.exists(path):
        return ImageFont.truetype(path, size)
    return ImageFont.load_default()


# Brand wordmark font (Outfit, shipped next to this file). Variable font — pin a heavy
# weight. Falls back to DejaVu Bold if it's missing so printing never breaks.
_BRAND_PATH = os.path.join(os.path.dirname(__file__), "Outfit.ttf")
def _brand_font(size):
    try:
        f = ImageFont.truetype(_BRAND_PATH, size)
        try:
            f.set_variation_by_axes([800])
        except Exception:
            pass
        return f
    except Exception:
        return _font(size, bold=True)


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


def _compose(lines, invert=False, qr=None, qr_caption=None, spine=None):
    """Draw a vertically-centred stack of (text, font, is_chip) lines. When `qr` is
    given, reserve a lane on the right for it and centre the text in what's left.
    `qr_caption` (e.g. "Scan for nutrition facts") is printed under the QR.
    `spine` (text) draws a branded black ribbon down the left edge with that wordmark."""
    bg, fg = ("black", "white") if invert else ("white", "black")
    img = Image.new("RGB", (WIDTH, HEIGHT), bg)
    draw = ImageDraw.Draw(img)

    # Branded left ribbon (rotated wordmark).
    spine_w = 0
    if spine:
        spine_w = SPINE
        draw.rectangle([0, 0, SPINE, HEIGHT], fill="black")
        bf = _brand_font(30)
        strip = Image.new("RGB", (HEIGHT, SPINE), "black")
        sd = ImageDraw.Draw(strip)
        sd.text(((HEIGHT - _text_w(sd, spine, bf)) // 2, (SPINE - sum(bf.getmetrics())) // 2),
                spine, font=bf, fill="white")
        img.paste(strip.rotate(90, expand=True), (0, 0))

    lane = QR_LANE if qr is not None else 0
    if qr is not None:
        qw, qh = qr.size
        lane_cx = WIDTH - QR_LANE + QR_LANE // 2
        if qr_caption:
            cap = qr_caption.upper()
            # Shrink until it fits on ONE line under the QR.
            cap_font = _fit(draw, cap, QR_LANE - 8, 15, True, 9)
            ca, cd = cap_font.getmetrics()
            line_h = ca + cd
            block_h = qh + 6 + line_h
            qy = max(MARGIN, (HEIGHT - block_h) // 2)
            img.paste(qr, (lane_cx - qw // 2, qy))
            cw = _text_w(draw, cap, cap_font)
            draw.text((lane_cx - cw // 2, qy + qh + 6), cap, font=cap_font, fill=fg)
        else:
            img.paste(qr, (lane_cx - qw // 2, (HEIGHT - qh) // 2))
    x0, x1 = spine_w + MARGIN, WIDTH - MARGIN - lane
    cx = (x0 + x1) // 2

    heights = []
    for _, font, _is_chip in lines:
        ascent, descent = font.getmetrics()
        heights.append(ascent + descent)
    chip_extra = sum(CHIP_GAP for i, (_, _, c) in enumerate(lines) if c and i > 0)
    total = sum(heights) + GAP * (len(lines) - 1) + chip_extra
    y = max(MARGIN, (HEIGHT - total) // 2)

    for i, (text, font, is_chip) in enumerate(lines):
        if is_chip and i > 0:
            y += CHIP_GAP  # set the portion chip apart from the sides line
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


# Oven pan label — its own size (a 2"x1" label = 600x300 @ 300dpi, landscape), separate
# from the DK-1201 delivery labels. Big and legible from across the kitchen: the SCHOOL
# name on top and the servings count as the hero line. Used for pans going in the oven,
# so it's deliberately plain (no QR / spine) to keep the print simple on high-temp stock.
def _render_pan(label: dict) -> Image.Image:
    PW, PH, M = 600, 300, 18
    img = Image.new("RGB", (PW, PH), "white")
    draw = ImageDraw.Draw(img)
    inner = PW - 2 * M
    school = (label.get("schoolName") or "SCHOOL").upper()
    meal = (label.get("meal") or "").upper()
    date = label.get("deliveryDateLabel", "")
    servings = label.get("servings")
    serv_txt = f"{servings} SERVINGS" if servings not in (None, "") else "SERVINGS"

    rows = [(school, _fit(draw, school, inner, 60, True, 22))]
    if meal:
        rows.append((meal, _fit(draw, meal, inner, 34, False, 14)))
    rows.append((serv_txt, _fit(draw, serv_txt, inner, 96, True, 30)))  # hero
    if date:
        rows.append((date, _font(22, bold=False)))

    heights = [sum(f.getmetrics()) for _, f in rows]
    gap = 10
    total = sum(heights) + gap * (len(rows) - 1)
    y = max(M, (PH - total) // 2)
    for (text, font), h in zip(rows, heights):
        w = _text_w(draw, text, font)
        draw.text(((PW - w) // 2, y), text, font=font, fill="black")
        y += h + gap
    return img


def render(label: dict) -> Image.Image:
    kind = label.get("kind", "child")
    probe = ImageDraw.Draw(Image.new("RGB", (WIDTH, HEIGHT), "white"))
    date = label.get("deliveryDateLabel", "")
    school = label.get("schoolName", "")

    # ---- Oven pan label (its own 2"x1" size — SCHOOL name + servings count) ----
    if kind == "pan":
        return _render_pan(label)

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
    text_w = WIDTH - 2 * MARGIN - SPINE - (QR_LANE if qr is not None else 0)
    lines = []
    if date:
        lines.append((date, _font(24, bold=True), False))
    if kind == "family_tray":
        name = label.get("childName") or "FAMILY TRAY"
    else:
        name = label.get("childName") or "—"
    lines.append((name, _fit(probe, name, text_w, 76, True, 28), False))
    name_idx = len(lines) - 1
    grade = label.get("grade", "")
    sub = " · ".join([s for s in [school, (f"Grade {grade}" if grade else "")] if s])
    if sub:
        lines.append((sub, _fit(probe, sub, text_w, 24, False, 13), False))
    meal = label.get("meal", "")
    if meal:
        lines.append((meal, _fit(probe, meal, text_w, 36, True, 16), False))
    sides = label.get("sides", "") if kind == "child" else ""
    if sides:
        lines.append((sides, _fit(probe, sides, text_w, 24, False, 12), False))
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
    # Make sure the whole stack fits the label height (leave a safe bottom margin so
    # the portion chip never clips) — shrink the big name until it does.
    def _stack_h(ls):
        h = sum(sum(f.getmetrics()) for _, f, _c in ls) + GAP * (len(ls) - 1)
        return h + sum(CHIP_GAP for i, (_, _, c) in enumerate(ls) if c and i > 0)
    budget = HEIGHT - 2 * MARGIN - 6
    while _stack_h(lines) > budget:
        cur = lines[name_idx][1]
        size = getattr(cur, "size", 76) - 4
        if size < 28:
            break
        lines[name_idx] = (lines[name_idx][0], _font(size, True), False)
    return _compose(lines, qr=qr, qr_caption=("Scan for nutrition facts" if qr is not None else None), spine=SPINE_TEXT)
