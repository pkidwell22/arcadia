"""Official-vector silhouette used to cut the name where the portrait stands."""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from PIL import Image, ImageChops, ImageDraw, ImageFilter

svg = Path.home()/'.hermes/hermes-agent/assets/nous-girl-white.svg'


def silhouette():
    with TemporaryDirectory(prefix='hermes-knock-') as temp:
        raster = Path(temp)/'girl.png'
        subprocess.run(['/usr/bin/sips', '-Z', '1520', '-s', 'format', 'png', str(svg), '--out', str(raster)], check=True, capture_output=True)
        alpha = Image.open(raster).convert('RGBA').getchannel('A')
    assert alpha.size == (1500, 1520), alpha.size
    ink = alpha.point(lambda v: 255 if v > 40 else 0)
    w, h = ink.size
    rows, cols = Image.new('L', ink.size), Image.new('L', ink.size)
    rd, cd = ImageDraw.Draw(rows), ImageDraw.Draw(cols)
    for y in range(h):
        box = ink.crop((0, y, w, y + 1)).getbbox()
        if box: rd.line((box[0], y, box[2] - 1, y), fill=255)
    for x in range(w):
        box = ink.crop((x, 0, x + 1, h)).getbbox()
        if box: cd.line((x, box[1], x, box[3] - 1), fill=255)
    # Rows ∩ columns fills the hair voids without leaking through the open shoulder crop.
    shape = ImageChops.multiply(rows, cols).filter(ImageFilter.MaxFilter(17)).filter(ImageFilter.GaussianBlur(1.4))
    shape = shape.resize((750, 760), Image.Resampling.LANCZOS)
    out = Image.new('RGBA', shape.size, (255, 255, 255, 0))
    out.putalpha(shape)
    blob = BytesIO(); out.save(blob, 'PNG', optimize=True)
    return 'data:image/png;base64,' + b64encode(blob.getvalue()).decode()


