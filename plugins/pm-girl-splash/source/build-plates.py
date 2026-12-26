"""Bake the layered ink plates (and the A/B motion preview) from the official Nous girl vector."""
from base64 import b64encode
from io import BytesIO
from math import cos, exp, hypot, radians, sin
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import subprocess
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from headphones import cup

HERE = Path(__file__).resolve().parent
SVG = Path.home() / '.hermes/hermes-agent/assets/nous-girl-white.svg'
EDGE = 64
FACE = .85       # the light on the ear cup of her headphones (headphones.py); 0 leaves the outline alone
OUT = Path(__import__('os').environ.get('PM_GIRL_OUT', HERE))


BAND = .3       # the dots on her headband: few, so that it stands out from the hair


def field(x, y, cx, cy, sx, sy):
    return exp(-0.5 * (((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))


def soft(size, shape):
    # Interpolate a low-res design field, not the vector silhouette.
    w, h = size
    gw, gh = 144, 144
    mask = Image.new('L', (gw, gh))
    mask.putdata([round(255 * max(0, min(1, shape(x / (gw - 1), y / (gh - 1)))))
                  for y in range(gh) for x in range(gw)])
    return mask.resize((w, h), Image.Resampling.BICUBIC)


def grain(x, y):
    return min(1.0, (
        0.96 * field(x, y, .465, .65, .077, .107) +
        0.87 * field(x, y, .465, .858, .091, .063) +
        0.96 * field(x, y, .75, .982, .16, .104) +
        BAND * field(x, y, .589, .26, .081, .125) +
        0.68 * field(x, y, .206, .23, .10, .06) +
        0.6 * field(x, y, .16, .842, .105, .084) +
        0.56 * field(x, y, .895, .52, .1, .265)))


def dot_screen(size):
    w, h = size
    result = Image.new('L', (w, h), 255)
    draw = ImageDraw.Draw(result)
    angle = radians(31)
    ca, sa = cos(angle), sin(angle)
    pitch = h / 136
    diagonal = int(hypot(w, h) / pitch) + 1
    for j in range(-diagonal, diagonal + 1):
        for i in range(-diagonal, diagonal + 1):
            x, y = (i * ca - j * sa) * pitch, (i * sa + j * ca) * pitch
            if not (-pitch < x < w + pitch and -pitch < y < h + pitch):
                continue
            ink = grain(x / w, y / h)
            if ink < .18:
                continue
            radius = pitch * (.09 + .47 * ((ink - .18) / .82) ** .85)
            draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=round(246 - 229 * ink))
    return result.filter(ImageFilter.GaussianBlur(.36))


def webp(mask, tint):
    # Keep the color and the ink mask independent, including antialiased edges.
    rgb = Image.new('RGBA', (mask.width + 2 * EDGE, mask.height + 2 * EDGE), (*tint, 0))
    alpha = Image.new('L', rgb.size)
    alpha.paste(mask, (EDGE, EDGE))
    rgb.putalpha(alpha)
    blob = BytesIO()
    rgb.save(blob, 'WEBP', lossless=True, method=6)
    return 'data:image/webp;base64,' + b64encode(blob.getvalue()).decode()


def main():
    with TemporaryDirectory(prefix='hermes-girl-ink-') as temp:
        raster = Path(temp) / 'official.png'
        subprocess.run(['/usr/bin/sips', '-Z', '1520', '-s', 'format', 'png', str(SVG), '--out', str(raster)], check=True)
        art = Image.open(raster).convert('RGBA').getchannel('A')
        art = ImageChops.lighter(art, cup(art.size, FACE))
        # Use the original viewBox rather than cropping away intentional frame margins.
        w, h = art.size
        dots = dot_screen(art.size)
        tone = soft(art.size, lambda x,y: .97 - .21 * grain(x,y) + .045 * field(x,y,.38,.45,.14,.10))
        ink = ImageChops.multiply(ImageChops.multiply(art, dots), tone)
        # Zero depth in the face and soft transitions on either side of the moving ink.
        moving_ink = soft(art.size, lambda x,y: max(
            .78 * field(x,y,.454,.177,.245,.085),
            .57 * field(x,y,.89,.43,.086,.22),
            .78 * field(x,y,.774,.93,.135,.075),
            .67 * field(x,y,.132,.83,.084,.094)))
        # The secondary colors stay quiet in facial features and stronger at the edges.
        guarded = soft(art.size, lambda x,y: .97 - .92 * field(x,y,.335,.515,.125,.138))
        fringe = ImageChops.multiply(ink, guarded)
        fringe_hair = soft(art.size, lambda x,y: min(.98, max(
            field(x,y,.50,.20,.52,.14),
            field(x,y,.89,.55,.15,.205),
            field(x,y,.751,.95,.235,.16),
            field(x,y,.15,.835,.12,.145))))
        blue = (27, 12, 255)
        white = (255, 255, 255)
        data = {'w': w, 'h': h, 'edge': EDGE,
                'full': webp(ink, white),
                'faceInk': webp(ImageChops.multiply(ink, ImageChops.invert(moving_ink)), white),
                'movingInk': webp(ImageChops.multiply(ink, moving_ink), white),
                'fringe': webp(fringe, white),
                'faceFringe': webp(ImageChops.multiply(fringe, ImageChops.invert(fringe_hair)), white),
                'outerFringe': webp(ImageChops.multiply(fringe, fringe_hair), white),
                'blue': blue}
        output = (HERE / 'plates-preview.template').read_text().replace('/* INK_DATA */', json.dumps(data, separators=(',', ':')))
        path = OUT / 'hermes-girl-motion.html'
        path.write_text(output)
        print(f'{path} — {path.stat().st_size:,} bytes, {w}×{h} vector master')


if __name__ == '__main__':
    main()
