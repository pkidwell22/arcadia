#!/usr/bin/env python3
"""Sites in Hermes Artifacts: make one, change one, take a change back.

    site.py list                                every site in Artifacts
    site.py fragments                           the painting fragments a new site can have
    site.py start <name> --title "…" [--about "…"] [--fragment <id>|none]     a new working folder
    site.py open <name | fl_id>                 a site that exists, as a working folder
    site.py check <name | folder>               what would not work, without publishing
    site.py publish <name | folder> [--note "…"]
    site.py history <name>                      the published releases that are kept
    site.py restore <name> <release>            publish an earlier release again
    site.py refresh <name>                      fetch the site's data again now (what its scheduled job runs)

A site is a folder with an index.html and a site.json ({"version": 1, "title": "…", "links": {…}}). With a build.mjs it is
built first and its dist/ is published. index.html becomes the site's page in Artifacts (a new version each time it changes);
everything else goes to <home>/sites/<name>/, which only that page can read. The release before is kept whole, its files
with its page. What a site has saved is kept elsewhere (<home>/sites-state/) and never touched here.
A site that stays current has a refresh.py. It runs sealed (public internet only: nothing of the home folder, no writes
outside its own scratch folder, no other programs), and what it leaves in data/ replaces the site's data/. When it fails
the last good data stays. refresh.json, beside the page, says when the data was fetched. A refresh is not a release.
The rules a site's frame runs under: plugins/workbench/CONTRACT.md, section 10. Standard library only; prints JSON.
"""
import argparse
import fcntl
import importlib.util
import json
import os
import pwd
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unicodedata
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote

NAME = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*', re.ASCII)
FILE_ID = re.compile(r'fl_[A-Za-z0-9_-]{4,64}', re.ASCII)
SKIP = {'site.json', 'index.html', '.DS_Store', 'node_modules', '.git', '.gitignore', '.base.json', 'refresh.json'}
TEXT = {'.html', '.htm', '.css', '.js', '.mjs', '.json', '.txt', '.md', '.csv', '.svg'}
DATA = {'.avif', '.gif', '.jpeg', '.jpg', '.png', '.webp', '.mp3', '.m4a', '.mp4', '.woff2'}
TEXT_MAX, DATA_MAX, PAGE_MAX, KEEP = 4 * 1024 * 1024, 16 * 1024 * 1024, 25 * 1024 * 1024, 10
FETCH, FETCHED, FETCH_SECONDS, FETCH_MAX = 'refresh.py', 'refresh.json', 120, 64 * 1024 * 1024
FETCH_KINDS = (TEXT - {'.html', '.htm', '.css', '.js', '.mjs'}) | DATA      # data, never code: it comes from the network
PYTHON = '/usr/bin/python3'
SEAL = '''(version 1)
(allow default)
(deny file-write*)
(allow file-write* (subpath (param "WORK")) (literal "/dev/null"))
(deny file-read-data (subpath (param "HOME")) (subpath (param "REAL")) (subpath (param "HERMES")) (subpath "/Volumes"))
(allow file-read-data (subpath (param "WORK")))
(deny process-exec*)
(allow process-exec* (literal "/usr/bin/python3") (literal "/usr/bin/xcrun") (subpath "/Library/Developer/CommandLineTools") (subpath "/Applications/Xcode.app"))
(deny network-outbound (remote ip "localhost:*"))
(deny network-inbound)
(deny appleevent-send)
'''
SKILL = Path(__file__).resolve().parents[1]
# Beside the skill where it is installed; in the repo, where the project pages have them too.
FRAGMENTS = next((p for p in (SKILL / 'fragments', SKILL.parents[1] / 'plugins/_shared/fragments') if (p / 'fragments.json').is_file()), None)
HERO = '''<!-- The figure: %s, %s. -->
<header class="hero" data-hero%s>
  <h1>%s</h1>
  <img src="%s" alt="">
</header>
'''
START = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#000000">
<title>%s</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
%s<main></main>
%s<script src="app.js"></script>
</body>
</html>
'''


class Stop(Exception):
    """Something the caller has to put right. `code` is for the agent, the message for anyone."""

    def __init__(self, code, message, **more):
        super().__init__(message)
        self.out = {'ok': False, 'code': code, 'message': message, **more}


def read_json(path):
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as problem:
        raise Stop('bad_json', '%s cannot be read as JSON: %s' % (path, problem))
    return data if isinstance(data, dict) else {}


def write_json(path, data):
    fresh = path.with_name('.%s.new' % path.name)
    fresh.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    os.replace(fresh, path)


def words(text):
    # Letters without their accents, as fragments-pick.mjs has them.
    return re.findall('[a-z0-9]+', unicodedata.normalize('NFKD', str(text or '')).lower())


def stem(word):
    return re.sub('s$', '', re.sub('ies$', 'y', word)) if len(word) > 3 else word


def pick(text, used, library):
    """(id, repeat): the fragment for something new. The same rule as plugins/_shared/fragments-pick.mjs: least used first, then
    the best match, then one that is no page's own figure, then the library's order."""
    said = {stem(w) for w in words(text)}
    rank = lambda at: (used.count(at[1]['id']), -len(said & {stem(w) for w in at[1]['topics'] + [w for w in words(at[1]['subject']) if len(w) > 3]}), bool(at[1].get('at')), at[0])
    best = min((at for at in enumerate(library) if at[1]['auto']), key=rank, default=None)
    return (best[1]['id'], best[1]['id'] in used) if best else (None, False)


def named(name):
    if not isinstance(name, str) or len(name) > 64 or not NAME.fullmatch(name):
        raise Stop('bad_name', 'A site\'s name is lowercase words joined by hyphens (at most 64 characters), not "%s".' % name)
    return name


class References(HTMLParser):
    """What a page points at, and what it asks of the browser that its frame refuses."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.files, self.pages, self.inline, self._in = [], [], [], None

    def handle_starttag(self, tag, attrs):
        a = {k: v or '' for k, v in attrs}
        if tag in ('img', 'video', 'audio', 'source', 'script', 'iframe', 'embed') and a.get('src'):
            self.files.append((tag, a['src']))
        if tag == 'link' and a.get('href') and 'stylesheet' in a.get('rel', '').lower():
            self.files.append(('link', a['href']))
        if tag == 'a' and a.get('href'):
            self.pages.append(a['href'])
        if a.get('style'):
            self.inline.append(('style', a['style']))
        if tag in ('style', 'script') and not a.get('src'):
            self._in = tag

    def handle_endtag(self, tag):
        if tag == self._in:
            self._in = None

    def handle_data(self, data):
        if self._in:
            self.inline.append((self._in, data))


def check(folder, borrowed=()):
    """(errors, warnings): errors keep a site from being published. Read as text; nothing of the site is run."""
    errors, warnings, folder = [], [], Path(folder)
    index = folder / 'index.html'
    if not index.is_file():
        return ['There is no index.html.'], []
    every = {}
    for path in sorted(folder.rglob('*')):
        at = path.relative_to(folder)
        if any(part in SKIP and part not in ('index.html', 'site.json') for part in at.parts):
            continue
        name = at.as_posix()
        if path.is_symlink():
            errors.append('%s is a link. Hermes does not follow links: copy the file instead.' % name)
        elif path.is_file():
            every[name] = path
            kind, size = path.suffix.lower(), path.stat().st_size
            if any(part.startswith('.') for part in at.parts):
                warnings.append('%s is a hidden file: the site cannot read it.' % name)
            elif name == 'index.html':
                if size > PAGE_MAX:
                    errors.append('index.html is over 25 MiB. Put its data in files beside it.')
            elif name == FETCH:
                try:
                    compile(path.read_bytes(), FETCH, 'exec')
                except (SyntaxError, ValueError) as problem:
                    errors.append('refresh.py does not compile: %s' % problem)
            elif kind not in TEXT and kind not in DATA:
                errors.append('%s: a site cannot read this kind of file. It reads %s.' % (name, ' '.join(sorted(TEXT | DATA))))
            elif size > (TEXT_MAX if kind in TEXT else DATA_MAX):
                errors.append('%s is %.1f MiB; the limit is %d MiB for %s.' % (name, size / 1048576, (TEXT_MAX if kind in TEXT else DATA_MAX) // 1048576, 'text' if kind in TEXT else 'pictures, sound and fonts'))

    def there(page, value, what):
        if re.match(r'(?:data|blob|mailto|tel|javascript):|#', value, re.I) or not value.strip():
            return
        if re.match(r'(?:[a-z][a-z0-9+.-]*:)?//', value, re.I):
            errors.append('%s loads %s from the network, which a site cannot reach. Put the file in the site\'s folder.' % (page, value[:120]))
            return
        path = unquote(re.split(r'[?#]', value)[0])
        parts = [] if path.startswith('/') else page.split('/')[:-1]
        for part in path.split('/'):
            if part == '..':
                if not parts:
                    errors.append('%s points outside the site: %s' % (page, value[:120]))
                    return
                parts.pop()
            elif part not in ('', '.'):
                parts.append(part)
        if parts and parts[0] == 'data' and FETCH in every:
            return
        if parts and parts[0] not in borrowed and '/'.join(parts) not in every:
            errors.append('%s %s %s, which is not in the site.' % (page, what, '/'.join(parts)[:120]))

    def script(page, code):
        plain = re.sub(r'/\*.*?\*/|(?<![:"\'])//[^\n]*', '', code, flags=re.S)
        for rx, says in ((r'\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b', 'uses the network, which a site cannot reach. Read files with site.json(path), site.text(path) or site.url(path)'),
                         (r'\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie', 'uses browser storage, which fails in a site\'s frame. Keep things with site.save(data) and site.state()'),
                         (r'(?m)^\s*import\s[^(]*from\s|^\s*import\s*["\']|\bimport\s*\(', 'imports a module, which does not resolve in a site. Bundle it, or load files in order with <script src>'),
                         (r'\b(?:alert|confirm|prompt)\s*\(', 'opens a browser dialog, which the frame blocks. Draw it in the page')):
            if re.search(rx, plain):
                warnings.append('%s %s.' % (page, says))

    def sheet(page, code):
        for value in re.findall(r'url\(\s*["\']?([^"\')]+)', code):
            there(page, value.strip(), 'uses')
        if re.search(r'@import', code):
            warnings.append('%s uses @import, which does not load in a site. Link each stylesheet from the page.' % page)

    for name, path in every.items():
        kind = path.suffix.lower()
        if kind not in ('.html', '.htm', '.css', '.js', '.mjs') or path.stat().st_size > PAGE_MAX:
            continue
        try:
            text = path.read_text(encoding='utf-8')
        except ValueError:
            errors.append('%s is not UTF-8 text.' % name)
            continue
        if kind == '.css':
            sheet(name, text)
        elif kind in ('.js', '.mjs'):
            script(name, text)
        else:
            found = References()
            found.feed(text)
            for tag, value in found.files:
                if tag in ('iframe', 'embed'):
                    warnings.append('%s has an <%s>, which stays empty in a site.' % (name, tag))
                else:
                    there(name, value, 'loads')
            for value in found.pages:
                if not re.match(r'[a-z][a-z0-9+.-]*:', value, re.I):
                    there(name, value, 'links to')
            for what, code in found.inline:
                (script if what == 'script' else sheet)(name, code)
    same = lambda rows: list(dict.fromkeys(rows))
    return same(errors)[:40], same(warnings)[:40]


def data_files(folder):
    """What a refresh left in data/, as {name: path}; Stop when a site could not use it."""
    out, total = {}, 0
    for path in sorted(folder.rglob('*')) if folder.is_dir() and not folder.is_symlink() else []:
        name, kind = 'data/' + path.relative_to(folder).as_posix(), path.suffix.lower()
        if path.is_symlink():
            raise Stop('bad_data', '%s is a link; write the file itself.' % name)
        if not path.is_file():
            continue
        size = path.stat().st_size
        total += size
        if path.name.startswith('.') or kind not in FETCH_KINDS:
            raise Stop('bad_data', '%s: refreshed data can be %s.' % (name, ' '.join(sorted(FETCH_KINDS))))
        if size > (TEXT_MAX if kind in TEXT else DATA_MAX) or total > FETCH_MAX:
            raise Stop('bad_data', '%s is too large: 4 MiB for text, 16 MiB for a picture or sound, 64 MiB in all.' % name)
        if kind in TEXT:
            try:
                text = path.read_text(encoding='utf-8')
                if kind == '.json':
                    json.loads(text, parse_constant=lambda word: float('x'))
            except ValueError:
                raise Stop('bad_data', '%s cannot be read as %s.' % (name, 'JSON' if kind == '.json' else 'UTF-8 text'))
        out[name[5:]] = path
    if not out:
        raise Stop('bad_data', 'refresh.py finished without leaving a file in data/.')
    return out


def fetch(script, seed, work, hermes):
    """Run a site's refresh.py in `work`, sealed, with the data of last time in data/. Returns its checked files."""
    work = Path(work).resolve()
    shutil.copyfile(script, work / FETCH)
    shutil.copytree(seed, work / 'data') if seed and seed.is_dir() else (work / 'data').mkdir()
    (work / '.tmp').mkdir()
    env = {'PATH': '/usr/bin:/bin', 'HOME': str(work), 'TMPDIR': str(work / '.tmp'), 'LANG': 'en_US.UTF-8'}
    # Kept from it: the home folder, whatever $HOME says it is, and Hermes's own, which may lie outside it.
    away = {'HOME': Path.home(), 'REAL': pwd.getpwuid(os.getuid()).pw_dir, 'HERMES': hermes}
    if not os.path.exists('/usr/bin/sandbox-exec'):
        raise Stop('refresh_failed', 'Data can only be fetched on a Mac, where refresh.py can be sealed off.')
    with open(work / '.said', 'w+b') as said:
        run = subprocess.Popen(['/usr/bin/sandbox-exec', '-D', 'WORK=%s' % work, *(part for name, path in away.items() for part in ('-D', '%s=%s' % (name, Path(path).resolve()))), '-p', SEAL, PYTHON, '-I', '-B', FETCH],
                               cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=said, start_new_session=True)
        try:
            code = run.wait(FETCH_SECONDS)
        except subprocess.TimeoutExpired:
            code = None
        try:
            os.killpg(run.pid, signal.SIGKILL)      # the script, or anything it left running
        except (ProcessLookupError, PermissionError):
            pass
        run.wait()
        said.seek(max(0, said.seek(0, os.SEEK_END) - 4000))
        words = said.read().decode('utf-8', 'replace').strip()
    if code is None:
        raise Stop('refresh_failed', 'refresh.py was stopped after %d seconds.' % FETCH_SECONDS)
    if code:
        raise Stop('refresh_failed', (words.splitlines() or ['refresh.py ended with code %d.' % code])[-1][:300], output=words)
    return data_files(work / 'data')


class Sites:
    def __init__(self, home, store_file=None, drive=True):
        self.home = Path(home)
        self.live, self.work, self.past = self.home / 'sites', self.home / 'sites-work', self.home / 'sites-history'
        if not drive:
            return
        path = Path(store_file) if store_file else self.home / 'plugins/workbench/dashboard/drive_store.py'
        if not path.is_file():
            raise Stop('no_drive', 'Artifacts is not installed here: %s is missing.' % path)
        spec = importlib.util.spec_from_file_location('site_drive_store', path)
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)
        try:        # what a site may ask to read of the owner's accounts, by the rules Artifacts goes by
            spec = importlib.util.spec_from_file_location('site_live_rules', path.with_name('sites_live.py'))
            self.asks = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.asks)
        except (OSError, ImportError):
            self.asks = None
        self.store = self.module.DriveStore(self.home / 'workbench/drive.sqlite3', self.home / 'workbench/files')

    def manifest(self, name):
        return read_json(self.live / name / 'site.json')

    def folders(self):
        """name → manifest of every published folder."""
        if not self.live.is_dir():
            return {}
        return {p.name: read_json(p / 'site.json') for p in sorted(self.live.iterdir()) if p.is_dir() and not p.is_symlink() and NAME.fullmatch(p.name)}

    def page(self, file_id):
        try:
            self.store.require_file(file_id, allow_trashed=False)
            return self.store.get_file(file_id)
        except self.module.Problem:
            return None

    def list(self):
        owned = {m.get('file'): (n, m) for n, m in self.folders().items()}
        out = []
        for row in self.store.list_files():
            if not str(row.get('mime') or '').startswith('text/html') and not str(row.get('filename') or '').lower().endswith(('.html', '.htm')):
                continue
            name, manifest = owned.get(row['id'], (None, {}))
            out.append({'file': row['id'], 'name': name, 'title': row.get('title'), 'version': row.get('headVersion'), 'updated': row.get('updatedAt'),
                        **({'source': manifest['source']} if manifest.get('source') else {}), **({'release': manifest['release']} if manifest.get('release') else {}),
                        **({'refresh': {**read_json(self.live / name / FETCHED), 'job': self.job(name)}} if name and (self.live / name / FETCH).is_file() else {})})
        return {'ok': True, 'sites': out}

    @staticmethod
    def library():
        try:
            return json.loads((FRAGMENTS / 'fragments.json').read_text(encoding='utf-8')) if FRAGMENTS else []
        except (OSError, ValueError):
            return []       # an older or a half-installed skill: sites start plain

    def _figures(self):
        """name -> fragment, of every site that is published or begun."""
        begun = {p.name: read_json(p / 'site.json') for p in self.work.iterdir() if p.is_dir() and NAME.fullmatch(p.name)} if self.work.is_dir() else {}
        return {n: m['fragment'] for n, m in {**begun, **self.folders()}.items() if isinstance(m.get('fragment'), str)}

    def fragments(self):
        figures = self._figures()
        return {'ok': True, 'fragments': [{**{k: f[k] for k in ('id', 'title', 'by', 'subject', 'topics')}, 'used_by': sorted(n for n, i in figures.items() if i == f['id']),
                                           **({} if f['auto'] else {'only_when_asked_for': True})} for f in self.library()]}

    def _hero(self, title, about, wanted):
        """(fragment, repeat) of a new site; (None, False) when it is to start plain."""
        library = self.library()
        if wanted == 'none' or not library or not (SKILL / 'starter/hero.js').is_file():
            return None, False
        used = list(self._figures().values())
        if not wanted:
            wanted, _ = pick('%s %s' % (title, about or ''), used, library)
        found = next((f for f in library if f['id'] == wanted), None)
        if wanted and not found:
            raise Stop('no_fragment', 'There is no painting fragment "%s". There are: %s.' % (wanted, ', '.join(f['id'] for f in library)))
        return found, bool(found) and found['id'] in used

    def start(self, name, title, about=None, fragment=None):
        named(name)
        title = ' '.join(str(title or '').split())
        if not title or len(title) > 100:
            raise Stop('bad_title', 'A site needs a title of at most 100 characters.')
        if name in self.folders():
            raise Stop('name_taken', 'There is already a site called %s. Open it, or choose another name.' % name)
        folder = self.work / name
        if folder.exists():
            raise Stop('work_exists', 'A site of this name was started and not published: %s. Go on with it, or choose another name.' % folder, folder=str(folder))
        figure, repeat = self._hero(title, about, fragment)
        folder.mkdir(mode=0o700, parents=True)
        write_json(folder / 'site.json', {'version': 1, 'title': title, **({'fragment': figure['id']} if figure else {})})
        safe = title.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
        starter, picture, hero, script = SKILL / 'starter', None, '', ''
        style = ':root{color-scheme:dark}\nbody{margin:0;background:#000;color:#f5f5f5}\n'
        if figure:
            picture = figure['id'] + '.webp'
            shutil.copyfile(FRAGMENTS / picture, folder / picture)
            shutil.copyfile(starter / 'hero.js', folder / 'hero.js')
            place = ''.join(' data-%s="%s"' % (k, figure[k]) for k in ('x', 'w', 'room', 'pair') if k in figure) + (' data-hangs' if figure.get('hangs') else '')
            hero, script = HERO % (figure['title'], figure['by'], place, safe, picture), '<script src="hero.js"></script>\n'
            style = (starter / 'style.css').read_text(encoding='utf-8') + (starter / 'hero.css').read_text(encoding='utf-8')
        (folder / 'index.html').write_text(START % (safe, hero, script), encoding='utf-8')
        (folder / 'style.css').write_text(style, encoding='utf-8')
        (folder / 'app.js').write_text('', encoding='utf-8')
        return {'ok': True, 'name': name, 'folder': str(folder), 'new': True,
                **({'fragment': {k: figure[k] for k in ('id', 'title', 'by', 'subject')}, 'repeat': repeat} if figure else {})}

    # --- sites that stay current -------------------------------------------------------------------------------------
    def _stub(self, name):
        return 'site-refresh-%s.py' % name

    def job(self, name):
        """Hermes's own scheduled job for this site, read from its list; only Hermes changes it."""
        try:
            jobs = json.loads((self.home / 'cron/jobs.json').read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return None
        for job in (jobs.get('jobs') if isinstance(jobs, dict) else jobs) or []:
            if isinstance(job, dict) and Path(str(job.get('script') or '')).name == self._stub(name):
                return {'id': job.get('id'), 'schedule': job.get('schedule_display'), 'enabled': bool(job.get('enabled')), 'next': job.get('next_run_at')}
        return None

    def _told(self, name, title):
        """What to say about a site's schedule after publishing it."""
        job = self.job(name)
        return {'job': job} if job else {'job': None, 'make_job': {'action': 'create', 'name': 'Refresh %s' % title, 'script': self._stub(name), 'no_agent': True, 'deliver': 'local'},
                                         'message': 'Nothing refreshes this site yet. Make the job with the cronjob tool, adding the schedule that was asked for.'}

    def _write_stub(self, name):
        found = sorted(self.home.glob('skills/**/meadows-sites/scripts/site.py'))
        folder = self.home / 'scripts'
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        path, body = folder / self._stub(name), (
            '"""Hermes scheduled job: fetch the data of the site "%s" in Artifacts again. Written by arcadia-sites; do not edit."""\n'
            'import runpy\nimport sys\n\nsys.argv = ["site.py", "--home", %r, "refresh", %r]\nrunpy.run_path(%r, run_name="__main__")\n'
            % (name, str(self.home), name, str(found[0] if found else Path(__file__).resolve())))
        if not path.is_file() or path.read_text(encoding='utf-8') != body:
            fresh = path.with_name('.%s.new' % path.name)
            fresh.write_text(body, encoding='utf-8')
            os.replace(fresh, path)

    def _status(self, name, now, error=None, was=None):
        """refresh.json: at (the data shown), tried, next (when the job runs again), error (why the last try failed)."""
        out = {'at': now if error is None else (was or {}).get('at'), 'tried': now}
        try:
            out['next'] = int(datetime.strptime(re.sub(r'\.\d+', '', re.sub(r':(\d\d)$', r'\1', self.job(name)['next'])), '%Y-%m-%dT%H:%M:%S%z').timestamp())
        except (TypeError, KeyError, ValueError):
            pass
        return {**out, **({'error': error} if error else {})}

    def _scratch(self, name):
        self.live.mkdir(mode=0o700, parents=True, exist_ok=True)
        return tempfile.TemporaryDirectory(prefix='.%s.refresh-' % name, dir=str(self.live))

    def refresh(self, name):
        named(name)
        live = self.live / name
        if not (live / FETCH).is_file():
            raise Stop('no_refresh', 'The site "%s" has no refresh.py, or is gone. Its scheduled job can be removed.' % name)
        with open(self.live / ('.%s.busy' % name), 'w') as busy:
            try:
                fcntl.flock(busy, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                return {'ok': True, 'name': name, 'message': 'Already refreshing.'}
            script, release = (live / FETCH).read_bytes(), self.manifest(name).get('release')
            with self._scratch(name) as work:
                files, problem = {}, None
                try:
                    files = fetch(live / FETCH, live / 'data', work, self.home)
                except Stop as stop:
                    problem = stop
                with open(self.live / '.lock', 'w') as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    if not (live / FETCH).is_file() or (live / FETCH).read_bytes() != script or self.manifest(name).get('release') != release:
                        return {'ok': True, 'name': name, 'message': 'The site was published meanwhile, with fresh data of its own.'}
                    if problem is None:
                        # File by file, so a page that is open never finds one missing.
                        for at, path in files.items():
                            (live / 'data' / at).parent.mkdir(parents=True, exist_ok=True)
                            os.replace(path, live / 'data' / at)
                        for path in [p for p in (live / 'data').rglob('*') if p.is_file() and p.relative_to(live / 'data').as_posix() not in files]:
                            path.unlink()
                    status = self._status(name, int(time.time()), problem and str(problem), read_json(live / FETCHED))
                    write_json(live / FETCHED, status)
        if problem:
            raise Stop(problem.out['code'], 'Not refreshed, the last good data stays: %s' % problem, **{k: v for k, v in problem.out.items() if k == 'output'})
        return {'ok': True, 'name': name, 'files': sorted('data/' + at for at in files), 'at': status['at']}

    def _data_for(self, name, folder, work):
        """(data folder, refresh.json, warning) to publish with a site that has a refresh.py: fetched now by the script being
        published. If that fails, data the same script fetched before will do; without any, the site is not published."""
        live = self.live / name
        try:
            fetch(folder / FETCH, live / 'data' if (live / FETCH).is_file() else folder / 'data', work, self.home)
            return Path(work) / 'data', self._status(name, int(time.time())), None
        except Stop as stop:
            for have in (live, folder):
                was = read_json(have / FETCHED)
                if was.get('at') and (have / 'data').is_dir() and (have / FETCH).is_file() and (have / FETCH).read_bytes() == (folder / FETCH).read_bytes():
                    return have / 'data', self._status(name, int(time.time()), str(stop), was), 'The data could not be fetched just now, so the site shows the last good data: %s' % stop
            raise Stop('refresh_failed', 'refresh.py did not work, so the site was not published: %s' % stop, **{k: v for k, v in stop.out.items() if k == 'output'})

    def _which(self, ask):
        """(name or None, manifest, file id) of a site named by its folder or by its artifact."""
        folders = self.folders()
        if ask in folders:
            return ask, folders[ask], folders[ask].get('file')
        if FILE_ID.fullmatch(str(ask)):
            for name, manifest in folders.items():
                if manifest.get('file') == ask:
                    return name, manifest, ask
            return None, {}, ask
        raise Stop('unknown_site', 'There is no site called "%s". `list` shows them.' % ask)

    def open(self, ask):
        name, manifest, file_id = self._which(ask)
        page = self.page(file_id)
        if page is None:
            raise Stop('not_in_drive', 'This site\'s page is not in Artifacts any more. It may be in the Trash.')
        head, title = page['file']['headVersion'], page['file']['title']
        source = manifest.get('source')
        if source and Path(source).is_dir():
            return {'ok': True, 'name': name, 'title': title, 'folder': source, 'version': head, 'built': (Path(source) / 'build.mjs').exists(),
                    'message': 'This site is kept in a folder of its own. Change it there, then publish that folder.'}
        if not str(page.get('mime') or page['file'].get('mime') or '').startswith('text/html') or not isinstance(page.get('text'), str):
            raise Stop('not_a_site', 'This artifact is not a web page.')
        if name is None:
            slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')[:56].strip('-') or 'site'
            name, n, taken = slug, 2, self.folders()
            while name in taken or ((self.work / name).exists() and read_json(self.work / name / '.base.json').get('file') != file_id):
                name, n = '%s-%d' % (slug, n), n + 1
        folder, kept = self.work / name, None
        if folder.exists():
            base = read_json(folder / '.base.json')
            if base == {'file': file_id, 'page': head, 'release': manifest.get('release', 0)}:
                return {'ok': True, 'name': name, 'title': title, 'folder': str(folder), 'version': head, 'message': 'The working folder from before, with whatever was changed in it.'}
            stamp, n = time.strftime('%Y%m%d-%H%M%S'), 1
            kept = self.work / ('%s.before-%s' % (name, stamp))
            while kept.exists():
                n += 1
                kept = self.work / ('%s.before-%s-%d' % (name, stamp, n))
            os.rename(folder, kept)
        self.work.mkdir(mode=0o700, parents=True, exist_ok=True)
        fresh = self.work / ('.%s.new' % name)
        shutil.rmtree(fresh, ignore_errors=True)
        if (self.live / name).is_dir():
            shutil.copytree(self.live / name, fresh, ignore=lambda at, names: [FETCHED] if Path(at) == self.live / name else [])
        else:
            fresh.mkdir(mode=0o700)
        write_json(fresh / 'site.json', {k: v for k, v in {**manifest, 'version': 1, 'title': title}.items() if k in ('version', 'title', 'links', 'live', 'fragment')})
        (fresh / 'index.html').write_text(page['text'], encoding='utf-8')
        write_json(fresh / '.base.json', {'file': file_id, 'page': head, 'release': manifest.get('release', 0)})
        os.rename(fresh, folder)
        return {'ok': True, 'name': name, 'title': title, 'folder': str(folder), 'version': head,
                **({'earlier': str(kept), 'message': 'The site was changed in Artifacts since the working folder was made. This is a fresh copy; the earlier folder is kept.'} if kept else {})}

    def _folder(self, ask):
        """The folder to publish or check: a working folder by its name, or a path."""
        text = str(ask)
        if NAME.fullmatch(text) and (self.work / text).is_dir():
            return self.work / text
        path = Path(text).expanduser().resolve()
        if not path.is_dir():
            if NAME.fullmatch(text) and text in self.folders():
                raise Stop('open_first', 'Open the site first: `open %s` makes the folder to change.' % text)
            raise Stop('no_folder', 'There is no working folder "%s".' % ask)
        return path

    def _check(self, folder, manifest):
        errors, warnings = check(folder, self._links(manifest))
        if 'live' in manifest:
            try:
                if self.asks is None:
                    raise ValueError('this Artifacts cannot give a site live data yet')
                self.asks.asks_of(manifest)
            except ValueError as problem:
                errors.append('site.json: %s.' % problem)
            for path in sorted(Path(folder).rglob('*.htm*')):
                if re.search(r'<[a-z][^>]*\son[a-z]+\s*=', re.sub(r'(?s)<script\b.*?</script>', '', path.read_text(encoding='utf-8', errors='replace')), re.I):
                    errors.append('%s has an inline handler (onclick="…"), which does not run in a site with live data. Use addEventListener.' % path.relative_to(folder).as_posix())
        return errors, warnings

    def check(self, ask):
        folder = self._folder(ask)
        built = folder / 'dist' if (folder / 'build.mjs').exists() else folder
        errors, warnings = self._check(built, read_json(built / 'site.json'))
        return {'ok': not errors, 'folder': str(folder), 'errors': errors, 'warnings': warnings}

    @staticmethod
    def _links(manifest):
        links = manifest.get('links')
        return tuple(links) if isinstance(links, dict) else ()

    def publish(self, ask, note=None):
        source = self._folder(ask)
        name, folder = named(source.name), source
        if (source / 'build.mjs').exists():
            subprocess.run(['node', str(source / 'build.mjs')], check=True, stdout=sys.stderr)
            folder = source / 'dist'
        manifest = read_json(folder / 'site.json')
        title = manifest.get('title')
        if manifest.get('version') != 1 or not isinstance(title, str) or not title.strip():
            raise Stop('bad_manifest', 'site.json needs "version": 1 and a "title".')
        errors, warnings = self._check(folder, manifest)
        if errors:
            raise Stop('not_ready', 'The site would not work as it is.', errors=errors, warnings=warnings)
        mine = source.parent == self.work.resolve() or source.parent == self.work
        base = read_json(source / '.base.json') if mine else None
        out = self._put(name, folder, manifest, title.strip(), note, base, None if mine else str(source))
        warnings = out.pop('warnings', []) + warnings
        if mine:
            write_json(source / '.base.json', {'file': out['file'], 'page': out['version'], 'release': out['release']})
        return {**out, **({'warnings': warnings} if warnings else {})}

    def _put(self, name, folder, manifest, title, note, base, source):
        """_replace under the lock, after the site's data has been fetched when it has a refresh.py."""
        with self._scratch(name) as work:
            data, status, warning = self._data_for(name, folder, work) if (folder / FETCH).is_file() else (None, None, None)
            with open(self.live / '.lock', 'w') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                out = self._replace(name, folder, manifest, title, note, base, source, data, status)
        if status:
            self._write_stub(name)
            out['refresh'] = {**status, **self._told(name, title)}
        elif self.job(name):
            out['refresh'] = {'job': self.job(name), 'message': 'This site has no refresh.py any more: remove its job with the cronjob tool.'}
        return {**out, **({'warnings': [warning]} if warning else {})}

    def _replace(self, name, folder, manifest, title, note, base, source, data=None, status=None):
        html = (folder / 'index.html').read_text(encoding='utf-8')
        live, fresh = self.live / name, self.live / ('.%s.new' % name)
        now = self.manifest(name)
        file_id = now.get('file') or (base or {}).get('file')
        page = self.page(file_id) if file_id else None
        if file_id and page is None:
            raise Stop('not_in_drive', 'The page of this site (%s) is not in Artifacts any more. Restore it from the Trash, or publish under another name.' % file_id)
        version = page['file']['headVersion'] if page else None
        if base is not None and (base.get('page'), base.get('release', 0)) != (version, now.get('release', 0)):
            raise Stop('changed_in_drive', 'The site was changed since this folder was made. Run `open %s`: it makes a fresh copy and keeps this one. Bring your changes over, then publish.' % name)

        # The folder is complete before it replaces the one in use.
        shutil.rmtree(fresh, ignore_errors=True)
        shutil.copytree(folder, fresh, ignore=lambda at, names: [n for n in names if n in SKIP and (Path(at) == Path(folder) or n not in ('site.json', 'index.html'))])
        if data is not None:
            shutil.rmtree(fresh / 'data', ignore_errors=True)
            shutil.copytree(data, fresh / 'data')
            write_json(fresh / FETCHED, status)
        was = page['text'] if page else None
        if page is None:
            made = self.store.upload_file('index.html', html.encode('utf-8'), title=title, mime='text/html')
            file_id, version = made['file']['id'], made['file']['headVersion']
            self.store.set_starred('file', file_id, True)
        else:
            shown = title if base is not None else page['file']['title']   # a folder kept elsewhere does not undo a rename in Artifacts
            if was != html.replace('\r\n', '\n') or shown != page['file']['title']:
                version = self.store.commit_file(file_id, version, html, title=shown, reason='edit')['file']['headVersion']
        release = int(now.get('release', 0)) + 1
        kept = {'version': 1, 'title': title, **{k: manifest[k] for k in ('links', 'live', 'fragment') if manifest.get(k)}, 'file': file_id, 'release': release, 'published': int(time.time())}
        if note:
            kept['note'] = ' '.join(str(note).split())[:200]
        if source:
            kept['source'] = source
        if os.environ.get('HERMES_SESSION_ID'):
            kept['session'] = os.environ['HERMES_SESSION_ID']
        write_json(fresh / 'site.json', kept)
        if live.exists():
            before = self.past / name / ('r%d' % int(now.get('release', 0)))
            before.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            shutil.rmtree(before, ignore_errors=True)
            os.rename(live, before)
            (before / 'index.html').write_text(was or '', encoding='utf-8')
        os.rename(fresh, live)
        self._trim(name)
        return {'ok': True, 'name': name, 'title': title, 'file': file_id, 'version': version, 'release': release, 'folder': str(live),
                'card': '::site{id="%s" version="%d" title="%s"}' % (file_id, version, re.sub(r'["{}\n]', ' ', title).strip())}

    def _releases(self, name):
        folder = self.past / name
        found = [(int(p.name[1:]), p) for p in folder.iterdir() if re.fullmatch(r'r\d+', p.name)] if folder.is_dir() else []
        return sorted(found, reverse=True)

    def _trim(self, name):
        for _, path in self._releases(name)[KEEP:]:
            shutil.rmtree(path, ignore_errors=True)

    def history(self, name):
        name, manifest, _ = self._which(name)
        if name is None:
            raise Stop('no_history', 'This page has no folder. Its versions are under History in Artifacts.')
        row = lambda n, m, current: {'release': n, 'title': m.get('title'), 'note': m.get('note'), 'published': time.strftime('%Y-%m-%d %H:%M', time.localtime(m['published'])) if m.get('published') else None, 'current': current}
        return {'ok': True, 'name': name, 'releases': [row(manifest.get('release', 0), manifest, True)] + [row(n, read_json(p / 'site.json'), False) for n, p in self._releases(name)]}

    def restore(self, name, release):
        name, now, _ = self._which(name)
        hit = dict(self._releases(name)).get(release) if name else None
        if hit is None:
            raise Stop('no_release', 'Release %s is not kept. `history` shows which are.' % release)
        return self._put(name, hit, read_json(hit / 'site.json'), now.get('title') or name, 'Release %d again' % release, None, now.get('source'))


def main(argv=None, store_file=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--home', type=Path, default=Path(os.environ.get('HERMES_HOME') or '~/.hermes'))
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('list')
    sub.add_parser('fragments')
    one = sub.add_parser('start'); one.add_argument('name'); one.add_argument('--title', required=True); one.add_argument('--about'); one.add_argument('--fragment')
    for word in ('open', 'check', 'history', 'refresh'):
        sub.add_parser(word).add_argument('site')
    one = sub.add_parser('publish'); one.add_argument('site'); one.add_argument('--note'); one.add_argument('--home', type=Path, default=argparse.SUPPRESS)
    one = sub.add_parser('restore'); one.add_argument('site'); one.add_argument('release', type=int)
    args = parser.parse_args(argv)
    try:
        if args.command == 'refresh':
            out = Sites(args.home.expanduser().resolve(), drive=False).refresh(args.site)
            print(json.dumps(out, ensure_ascii=False))
            return 0
        sites = Sites(args.home.expanduser().resolve(), store_file)
        try:
            out = {'list': sites.list, 'fragments': sites.fragments, 'start': lambda: sites.start(args.name, args.title, args.about, args.fragment), 'open': lambda: sites.open(args.site), 'check': lambda: sites.check(args.site),
                   'publish': lambda: sites.publish(args.site, args.note), 'history': lambda: sites.history(args.site), 'restore': lambda: sites.restore(args.site, args.release)}[args.command]()
        except sites.module.Problem as problem:
            raise Stop(getattr(problem, 'code', 'drive'), str(problem))
    except Stop as stop:
        out = stop.out
        if args.command == 'refresh':
            print(out['message'], file=sys.stderr)      # what Hermes keeps of a failed job
    print(json.dumps(out, ensure_ascii=False))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
