"""The ear cup of her headphones, which the official drawing leaves in the dark: only its band, the yoke and one highlight are
drawn. That highlight is the top of a disc, so the cup is known: this is the rest of it, in the drawing's own kind of line, a
brush that swells and tapers and is open where the light does not reach. Units: the drawing at 987 x 1000."""
from math import cos, pi, radians, sin
from PIL import Image, ImageChops, ImageDraw

W, H = 987, 1000
OUTER, PAD, PLATE = (625, 449, 86, 112, -6), (611, 450, 88, 110, -6), (627, 482, 56, 56, -6)      # middle, half width, half height, tilt


def at(shape, angle, grow=0.0):
    cx, cy, rx, ry, tilt = shape
    x, y, t = (rx + grow) * cos(radians(angle)), (ry + grow) * sin(radians(angle)), radians(tilt)
    return cx + x * cos(t) - y * sin(t), cy + x * sin(t) + y * cos(t)


def stroke(draw, k, shape, start, end, thick, lean=.5, ink=255):
    """An arc from `start` to `end` (degrees, clockwise from the right), thickest at `lean` of its way, sharp at both ends."""
    n, line = 160, []
    for i in range(n + 1):
        u = i / n
        v = u / lean * .5 if u < lean else .5 + (u - lean) / (1 - lean) * .5
        line.append((start + (end - start) * u, thick / 2 * sin(pi * v) ** .72))
    edge = [at(shape, a, w) for a, w in line] + [at(shape, a, -w) for a, w in reversed(line)]
    draw.polygon([(x * k, y * k) for x, y in edge], fill=ink)


def cup(size, face=0.0):
    """The ink to add, as a mask of this size. `face`: how much light lies on the cup itself, 0 to 1."""
    k = max(2, round(2 * size[1] / H)) if size[1] < 1500 else 3
    big = (W * k, H * k)
    ink = Image.new('L', big); draw = ImageDraw.Draw(ink)
    stroke(draw, k, OUTER, -66, 122, 10.5, .58)       # the rim away from her face, from the yoke round to below
    stroke(draw, k, OUTER, 140, 232, 5.0, .5)         # the rim toward her face, up to the yoke
    stroke(draw, k, PAD, 128, 222, 4.4, .45)          # the cushion behind it
    stroke(draw, k, PLATE, 2, 84, 4.2, .45)           # the plate, on from the highlight
    if face:
        # In the dots of the rest of her (build-plates.py dot_screen: the same pitch and angle), larger where more light falls.
        body = Image.new('L', big); ImageDraw.Draw(body).polygon([(x * k, y * k) for x, y in (at(OUTER, a, -10) for a in range(360))], fill=255)
        dots = Image.new('L', big); draw = ImageDraw.Draw(dots); pitch, ca, sa = H / 136, cos(radians(31)), sin(radians(31))
        for j in range(-190, 191):
            for i in range(-190, 191):
                x, y = (i * ca - j * sa) * pitch, (i * sa + j * ca) * pitch
                light = max(0, min(1, ((x - 575) * .55 + (y - 370) * .5) / 125))
                if 520 < x < 730 and 320 < y < 580 and light > .06:
                    r = pitch * .56 * face * light ** .5
                    draw.ellipse(((x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k), fill=round(120 + 100 * light))
        ink = ImageChops.lighter(ink, ImageChops.multiply(body, dots))
    return ink.resize(size, Image.Resampling.LANCZOS)
