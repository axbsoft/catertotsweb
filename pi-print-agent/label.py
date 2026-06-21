# Renders a single box-lunch label to a PIL image, sized for Brother DK-1201
# die-cut labels (29mm x 90mm — "1.1 x 3.5 in"). The label is LANDSCAPE: text
# reads along the long (90mm) edge.
#
# Layout, centred as a tidy block (so there's no wasted space):
#   DELIVERY DATE
#   CHILD NAME      (big — what staff read at a glance)
#   School · Grade
#   Meal
#   Portion chip    (REGULAR / JUNIOR / SUPER  + FAMILY TRAY / EMERGENCY)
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


def render(label: dict) -> Image.Image:
    """`label` keys: deliveryDateLabel, childName, schoolName, grade, meal,
    portion, kind ('child'|'family_tray'), emergency (bool)."""
    img = Image.new("RGB", (WIDTH, HEIGHT), "white")
    draw = ImageDraw.Draw(img)
    inner = WIDTH - 2 * MARGIN

    # Build the stack of lines: (text, font, is_chip)
    lines = []

    date = label.get("deliveryDateLabel", "")
    if date:
        lines.append((date, _font(26, bold=True), False))

    if label.get("kind") == "family_tray":
        name = label.get("childName") or "FAMILY TRAY"
    else:
        name = label.get("childName") or "—"
    lines.append((name, _fit(draw, name, inner, 80, bold=True, min_size=30), False))

    school = label.get("schoolName", "")
    grade = label.get("grade", "")
    sub = " · ".join([s for s in [school, (f"Grade {grade}" if grade else "")] if s])
    if sub:
        lines.append((sub, _fit(draw, sub, inner, 26, bold=False, min_size=14), False))

    meal = label.get("meal", "")
    if meal:
        lines.append((meal, _fit(draw, meal, inner, 38, bold=True, min_size=18), False))

    chips = []
    portion = (label.get("portion") or "").upper()
    if portion:
        chips.append(portion)
    if label.get("kind") == "family_tray":
        chips.append("FAMILY TRAY")
    if label.get("emergency"):
        chips.append("EMERGENCY")
    if chips:
        lines.append(("   ".join(chips), _font(24, bold=True), True))

    # Measure, then vertically centre the whole block.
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
            draw.rounded_rectangle(
                [x - 16, y - 2, x + w + 16, y + heights[i] + 4], radius=14, fill="black"
            )
            draw.text((x, y), text, font=font, fill="white")
        else:
            draw.text((x, y), text, font=font, fill="black")
        y += heights[i] + GAP

    return img
