#!/usr/bin/env python3
"""The painting library of the Paintings site: what is there, and fetching the rest.

    library.py status       how many paintings there are and how many can still be had
    library.py fetch        download those, one at a time from each museum; it can be stopped and started again

The library is `<home>/sites-shared/paintings-v1/`: a folder for each painting with `small.webp` and one large picture,
`catalogue.json` for the site, `covers.json` for the books' covers and `wall/` with the thumbnails. `library.json`, beside this
program, has every painting's facts, its source page and the address of its picture. The last line printed is JSON.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
LARGE, SMALL, MOST = 2048, 720, 64 * 1024 * 1024
AGENT = 'Mozilla/5.0 (compatible; ArcadiaCollection/1.0)'
ASK = ('Download the full painting library for the Paintings site. Use the painting-library skill, let it run in the background, '
       'and tell me when all the paintings are there.')
PICTURE = ('large.webp', 'large.avif')


def catalogue_of(works: list, left: int, at: float | None = None) -> dict:
    more = {'left': left, 'size': 'about half a gigabyte', 'ask': ASK, **({'at': int(at)} if at else {})}
    return {'version': 1, 'essays': False, 'wall': 'library/wall', 'works': works, **({'more': more} if left else {})}


def cover_of(work: dict) -> dict:
    """What the bookcase looks a painting up by (scripts/sync-book-covers.mjs has the same)."""
    parts = [work['title'], *work['subjects'], *work['themes'], *work['movement'], work['school'], work['description']]
    words = ' '.join(re.sub(r'[^a-z0-9 ]+', ' ', ' '.join(p for p in parts if isinstance(p, str)).lower()).split())
    return {'id': work['id'], 'title': work['title'], 'artist': work['artist'], 'x': work['focal'][0], 'y': work['focal'][1], 'text': words[:1200]}


def write(path: Path, data: bytes) -> None:
    fresh = path.with_name('.%s.new' % path.name)
    fresh.write_bytes(data)
    os.replace(fresh, path)


def compact(data) -> bytes:
    return json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


class Library:
    def __init__(self, folder: Path):
        self.folder = Path(folder)
        self.works = json.loads((HERE / 'library.json').read_text(encoding='utf-8'))['works']

    def large(self, work: dict):
        return next((name for name in PICTURE if (self.folder / work['id'] / name).is_file()), None)

    def split(self) -> tuple:
        have, missing = [], []
        for work in self.works:
            name = self.large(work)
            if name:
                have.append({**{k: v for k, v in work.items() if k not in ('image', 'focal')}, 'large': name})
            else:
                missing.append(work)
        return have, missing

    def compose(self, at: float | None = None) -> None:
        """Write what the site and the bookcase read, for the pictures that are there. The thumbnails come first: the page
        looks for every painting of the catalogue on them."""
        have, missing = self.split()
        self.wall([w['id'] for w in have])
        ids = {w['id'] for w in have}
        write(self.folder / 'covers.json', compact({'version': 1, 'works': [cover_of(w) for w in self.works if w['id'] in ids]}))
        write(self.folder / 'catalogue.json', compact(catalogue_of(have, len(missing), at)))

    def wall(self, ids: list) -> None:
        """Every painting 128 pixels wide, packed into a few sheets (as sites/paintings/wall.py does)."""
        from PIL import Image
        width, gap, side = 128, 2, 2048
        out = self.folder / 'wall'
        out.mkdir(parents=True, exist_ok=True)

        def thumb(name):
            with Image.open(self.folder / name / 'small.webp') as im:
                return im.convert('RGB').resize((width, min(side, max(8, round(width * im.height / im.width)))), Image.LANCZOS)
        thumbs = {name: thumb(name) for name in ids}
        sheets, at, x, y = [Image.new('RGB', (side, side))], {}, 0, 0
        for name in sorted(ids, key=lambda n: -thumbs[n].height):
            height = thumbs[name].height
            if y + height > side:
                x, y = x + width + gap, 0
                if x + width > side:
                    sheets.append(Image.new('RGB', (side, side)))
                    x = 0
            sheets[-1].paste(thumbs[name], (x, y))
            at[name] = [len(sheets) - 1, x, y, width, height]
            y += height + gap
        names = []
        for sheet in sheets:
            body = io.BytesIO()
            sheet.save(body, 'WEBP', quality=84, method=4)
            names.append(hashlib.sha256(body.getvalue()).hexdigest()[:12] + '.webp')
            write(out / names[-1], body.getvalue())
        before = json.loads((out / 'index.json').read_text())['sheets'] if (out / 'index.json').is_file() else []
        write(out / 'index.json', compact({'sheets': names, 'at': at}))
        for old in out.glob('*.webp'):      # the sheets of the last time stay for a page that is just opening
            if old.name not in names and old.name not in before:
                old.unlink()

    def keep(self, work: dict, data: bytes) -> None:
        from PIL import Image
        Image.MAX_IMAGE_PIXELS = 400_000_000
        with Image.open(io.BytesIO(data)) as source:
            source.draft('RGB', (LARGE, LARGE))
            picture = source.convert('RGB')
        if max(picture.size) < 600:
            raise ValueError('the picture is too small')
        if abs(picture.width / picture.height / (work['width'] / work['height']) - 1) > .06:
            raise ValueError('it is not the same picture any more')
        fresh, folder = self.folder / ('.%s.new' % work['id']), self.folder / work['id']
        shutil.rmtree(fresh, ignore_errors=True)
        fresh.mkdir(parents=True)
        for name, side, quality in (('large.webp', LARGE, 84), ('small.webp', SMALL, 80)):
            scale = min(1, side / max(picture.size))
            out = picture if scale == 1 else picture.resize((max(1, round(picture.width * scale)), max(1, round(picture.height * scale))), Image.LANCZOS)
            out.save(fresh / name, 'WEBP', quality=quality, method=4)
        shutil.rmtree(folder, ignore_errors=True)
        os.rename(fresh, folder)


def addresses(work: dict) -> list:
    """Commons has its pictures ready in these widths. Asked for one as wide as the file or wider it sends the file itself, and
    those it rations: so never wider than the file is known to be, and the next width when it turns out smaller."""
    if work['image'].startswith('commons:'):
        page = 'https://commons.wikimedia.org/wiki/Special:FilePath/%s?width=%d'
        return [page % (urllib.parse.quote(work['image'][8:]), w) for w in (1920, 1280, 960) if w < work['width'] or w == 960]
    return [work['image']]


class Rationed(Exception):
    pass


def picture_of(work: dict) -> bytes:
    *wider, last = addresses(work)
    for url in wider:
        try:
            return download(url)
        except Rationed:
            pass
    return download(last)


def download(url: str) -> bytes:
    """The picture, or an error. A museum that says it is busy is asked again after the time it names."""
    for wait in (5, 30, 120, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': AGENT}), timeout=60) as answer:
                data = answer.read(MOST + 1)
            if len(data) > MOST:
                raise ValueError('the picture is too large')
            return data
        except urllib.error.HTTPError as problem:
            if problem.code == 429 and 'thumbnail_unscaled' in problem.geturl():
                raise Rationed('Wikimedia Commons rations this file')
            if wait is None or problem.code not in (408, 429, 500, 502, 503, 504):
                raise
            named = problem.headers.get('Retry-After') or ''
            time.sleep(min(600, max(wait, int(named))) if named.isdigit() else wait)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if wait is None:
                raise
            time.sleep(wait)


def fetch(library: Library, pause: float, every: float) -> dict:
    library.folder.mkdir(parents=True, exist_ok=True)
    with open(library.folder / '.fetch.lock', 'w') as lock:
        try:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except ImportError:
            pass
        except OSError:
            return {'ok': False, 'message': 'It is being fetched already.'}
        _, missing = library.split()
        failed, done, guard = {}, [0], threading.Lock()
        places: dict = {}
        for work in missing:
            places.setdefault('commons' if work['image'].startswith('commons:') else urllib.parse.urlsplit(work['image']).netloc, []).append(work)

        def visit(works):
            row = 0
            for work in works:
                try:
                    data = picture_of(work)
                    with guard:         # one picture is worked on at a time, so the computer stays usable
                        library.keep(work, data)
                        done[0] += 1
                    row = 0
                except Exception as problem:
                    failed[work['id']] = str(problem)[:160]
                    row += 1
                    if row >= 8:        # this museum is not answering today
                        for rest in works[works.index(work) + 1:]:
                            failed[rest['id']] = 'not tried: the ones before it all failed'
                        return
                time.sleep(pause)
        threads = [threading.Thread(target=visit, args=(works,), daemon=True) for works in places.values()]
        for thread in threads:
            thread.start()
        shown = 0
        while any(thread.is_alive() for thread in threads):
            until = time.time() + every
            for thread in threads:
                thread.join(max(0, until - time.time()))
            with guard:
                if done[0] > shown and any(thread.is_alive() for thread in threads):
                    shown = done[0]
                    library.compose(time.time())
                    print('%d of %d' % (shown, len(missing)), flush=True)
        library.compose()
    have, missing = library.split()
    return {'ok': not failed, 'paintings': len(have), 'fetched': done[0], 'left': len(missing), 'failed': failed}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=('status', 'fetch'))
    parser.add_argument('--home', type=Path, default=Path(os.environ.get('HERMES_HOME') or '~/.hermes'))
    parser.add_argument('--pause', type=float, default=1.0, help=argparse.SUPPRESS)
    parser.add_argument('--every', type=float, default=60.0, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    home = args.home.expanduser().resolve()
    try:
        import PIL  # noqa: F401
    except ImportError:     # Hermes's own Python has it
        own = next((p for p in (home / 'hermes-agent/venv/bin/python', home / 'hermes-agent/venv/Scripts/python.exe') if p.is_file()), None)
        if args.command == 'fetch' and own and Path(sys.executable).resolve() != own.resolve() and not os.environ.get('ARCADIA_SECOND_TRY'):
            return subprocess.call([str(own), str(Path(__file__).resolve()), *(argv or sys.argv[1:])], env={**os.environ, 'ARCADIA_SECOND_TRY': '1'})
        if args.command == 'fetch':
            print(json.dumps({'ok': False, 'message': 'Python here cannot work with pictures (Pillow is missing).'}))
            return 1
    library = Library(home / 'sites-shared/paintings-v1')
    if args.command == 'status':
        have, missing = library.split()
        out = {'ok': True, 'paintings': len(have), 'left': len(missing), 'free_gb': round(shutil.disk_usage(home).free / 1e9)}
    else:
        out = fetch(library, args.pause, args.every)
    print(json.dumps(out, ensure_ascii=False))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
