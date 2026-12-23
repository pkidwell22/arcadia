"""Rebuild ../desktop/plugin.js from the official vector.

Usage: python3 build.py   (macOS: uses sips; needs Pillow)
Reads ~/.hermes/hermes-agent/assets/nous-girl-white.svg. Writes ../desktop/plugin.js and prints its SHA-256.
"""
import hashlib, json, os, re, subprocess, sys, tempfile
from pathlib import Path

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))
from knock import silhouette

with tempfile.TemporaryDirectory(prefix='pm-girl-build-') as out:
    subprocess.run([sys.executable, str(here/'build-plates.py')], check=True, env={**os.environ, 'PM_GIRL_OUT': out})
    preview = (Path(out)/'hermes-girl-motion.html').read_text()
raw = re.search(r'^const ASSET = (\{[^\n]+\});$', preview, re.M)
assert raw, 'plates missing'
assert all(v.startswith('data:image/webp;base64,') for v in json.loads(raw.group(1)).values() if isinstance(v, str))
src = (here/'plugin.template.js').read_text()
assert src.count('/* PREVIEW_ASSET */') == 1 and src.count("'KNOCK_URL'") == 1
data = src.replace('/* PREVIEW_ASSET */', raw.group(1)).replace("'KNOCK_URL'", repr(silhouette())).encode()
(here.parent/'desktop/plugin.js').write_bytes(data)
print(f'{len(data):,} bytes; {hashlib.sha256(data).hexdigest()}')
