# Renders a single box-lunch label to a PIL image.
#
# Layout (top → bottom), centred, high-contrast for a thermal label:
#   CaterTots logo (if logo.png is present)
#   DELIVERY DATE  (e.g. "Mon, Jun 22")
#   CHILD NAME     (big — this is what staff read at a glance)
#   School · Grade
#   Meal name
#   Portion  (REGULAR / JUNIOR / SUPER)  +  "FAMILY TRAY" / "EMERGENCY" tag
#
# Deliberately NO allergen line — due diligence happens at order time and a big
# scary "CONTAINS…" bar on every lunch is off-brand.

from PIL import Image, ImageDraw, ImageFont
import os

# 62mm continuous stock on a QL prints ~696 px wide at 300 dpi. Height is fixed
# here for a tidy, uniform label; tweak if you use a different roll.
WIDTH = 696
HEIGHT = 430
MARGIN = 24

# DejaVu ships on Raspberry Pi OS. Fall back to PIL's default if missing.
def _font(size, bold=False):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def _text_w(draw, text, font):
    box = draw.textbbox((0, 0), text, font=font)
    return box[2] - box[0]


def _fit(draw, text, max_w, start, bold=True, min_size=20):
    """Largest font (≤ start) at which `text` fits in max_w."""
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
    y = MARGIN
    inner = WIDTH - 2 * MARGIN

    # Logo (optional) — centred, scaled to ~120px tall.
    logo_path = os.path.join(os.path.dirname(__file__), "logo.png")
    if os.path.exists(logo_path):
        try:
            logo = Image.open(logo_path).convert("RGBA")
            scale = 110 / logo.height
            logo = logo.resize((int(logo.width * scale), 110))
            bg = Image.new("RGBA", logo.size, (255, 255, 255, 255))
            bg.alpha_composite(logo)
            img.paste(bg.convert("RGB"), ((WIDTH - logo.width) // 2, y))
            y += 118
        except Exception:
            y += 4

    def centered(text, font, fill="black", pad=6):
        nonlocal y
        w = _text_w(draw, text, font)
        draw.text(((WIDTH - w) // 2, y), text, font=font, fill=fill)
        ascent, descent = font.getmetrics()
        y += ascent + descent + pad

    # Delivery date
    centered(label.get("deliveryDateLabel", ""), _font(30, bold=True), fill="black")

    # Child name — the headline. A family tray uses the tray label instead.
    if label.get("kind") == "family_tray":
        name = label.get("childName") or "FAMILY TRAY"
    else:
        name = label.get("childName") or "—"
    centered(name, _fit(draw, name, inner, 64), fill="black", pad=2)

    # School · grade
    school = label.get("schoolName", "")
    grade = label.get("grade", "")
    sub = " · ".join([s for s in [school, (f"Grade {grade}" if grade else "")] if s])
    if sub:
        centered(sub, _fit(draw, sub, inner, 28, bold=False, min_size=16), fill="black", pad=8)

    # Meal
    meal = label.get("meal", "")
    if meal:
        centered(meal, _fit(draw, meal, inner, 34), fill="black", pad=8)

    # Portion + tag chip at the bottom
    chips = []
    portion = (label.get("portion") or "").upper()
    if portion:
        chips.append(portion)
    if label.get("kind") == "family_tray":
        chips.append("FAMILY TRAY")
    if label.get("emergency"):
        chips.append("EMERGENCY")
    if chips:
        chip_font = _font(26, bold=True)
        text = "   ".join(chips)
        w = _text_w(draw, text, chip_font)
        cx = (WIDTH - w) // 2
        draw.rounded_rectangle(
            [cx - 18, y - 4, cx + w + 18, y + 42], radius=16, fill="black"
        )
        draw.text((cx, y + 2), text, font=chip_font, fill="white")

    return img
