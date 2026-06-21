# Renders a single box-lunch label to a PIL image, sized for Brother DK-1201
# die-cut labels (29mm x 90mm — "1.1 x 3.5 in"). The label is LANDSCAPE: text
# reads along the long (90mm) edge.
#
# Label kinds (by the "kind" field):
#   "child"        — a kid's lunch: DATE / NAME (big) / School·Grade / Meal / portion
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


def _draw_stack(lines, invert=False):
    """Draw a vertically-centred stack of (text, font, is_chip) lines.
    invert=True → black card with white text (used for the school header)."""
    bg, fg = ("black", "white") if invert else ("white", "black")
    img = Image.new("RGB", (WIDTH, HEIGHT), bg)
    draw = ImageDraw.Draw(img)

    heights = []
    for _, font, _is_chip in lines:
        ascent, descent = font.getmetrics()
        heights.append(ascent + descent)
    total = sum(heights) + GAP * (len(lines) - 1)
    y = max(MARGIN, (HEIGHT - total) // 2)

    for i, (text, font, is_chip) in enumerate(lines):
        w = _text_w(draw, text, font)
        x = (WIDTH - w) // 2
        if is_chip:
            # A filled pill; colours flip with the card so it stays high-contrast.
            pill, ink = ("white", "black") if invert else ("black", "white")
            draw.rounded_rectangle([x - 16, y - 2, x + w + 16, y + heights[i] + 4], radius=14, fill=pill)
            draw.text((x, y), text, font=font, fill=ink)
        else:
            draw.text((x, y), text, font=font, fill=fg)
        y += heights[i] + GAP
    return img


def render(label: dict) -> Image.Image:
    kind = label.get("kind", "child")
    inner = WIDTH - 2 * MARGIN
    # A throwaway draw context for text measurement while choosing font sizes.
    probe = ImageDraw.Draw(Image.new("RGB", (WIDTH, HEIGHT), "white"))
    date = label.get("deliveryDateLabel", "")
    school = label.get("schoolName", "")

    # ---- School header / divider card (inverted) ----
    if kind == "school_header":
        count = label.get("count")
        bits = [b for b in [date, (f"{count} lunches" if count else "")] if b]
        lines = [(school.upper() or "SCHOOL", _fit(probe, school.upper() or "SCHOOL", inner, 90, True, 36), False)]
        if bits:
            lines.append(("   •   ".join(bits), _font(32, bold=False), False))
        return _draw_stack(lines, invert=True)

    # ---- Nameless bulk box ----
    if kind == "box":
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
        return _draw_stack(lines)

    # ---- Child / family-tray lunch ----
    lines = []
    if date:
        lines.append((date, _font(26, bold=True), False))
    if kind == "family_tray":
        name = label.get("childName") or "FAMILY TRAY"
    else:
        name = label.get("childName") or "—"
    lines.append((name, _fit(probe, name, inner, 80, True, 30), False))
    grade = label.get("grade", "")
    sub = " · ".join([s for s in [school, (f"Grade {grade}" if grade else "")] if s])
    if sub:
        lines.append((sub, _fit(probe, sub, inner, 26, False, 14), False))
    meal = label.get("meal", "")
    if meal:
        lines.append((meal, _fit(probe, meal, inner, 38, True, 18), False))
    chips = []
    portion = (label.get("portion") or "").upper()
    if portion:
        chips.append(portion)
    if kind == "family_tray":
        chips.append("FAMILY TRAY")
    if label.get("emergency"):
        chips.append("EMERGENCY")
    if chips:
        lines.append(("   ".join(chips), _font(24, bold=True), True))
    return _draw_stack(lines)
