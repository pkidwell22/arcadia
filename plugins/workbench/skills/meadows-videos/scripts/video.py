#!/usr/bin/env python3
"""Films in Hermes Artifacts: add one, show its render as it runs, save a new version, go back to an old one.

  video.py list                                          the films in Artifacts
  video.py new "Title" [--size 1920x1080]                a film not rendered yet, so its first render can be watched
  video.py add FILE [--title T] [--project P] [--tool T] put a finished film in Artifacts
  video.py open FILM                                     where it is, its version, its project, how it was made
  video.py render FILM --tool baku --frames DIR --first 1 --last 120 [--publish OUT.mp4 [--draft] --base N --note "…"] -- COMMAND…
  video.py publish FILM FILE --base N [--draft] [--note "…"] [--project P]
  video.py history FILM        video.py restore FILM VERSION

FILM is the id (fl_…) or the title. The rules: ../SKILL.md. Standard library only; prints one JSON object on the last line.
"""
import argparse
import importlib.util
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

PROGRESS = re.compile(r'@hf-progress (\{.*\})')


class Stop(Exception):
    def __init__(self, code, message, **more):
        super().__init__(message)
        self.out = {'ok': False, 'code': code, 'message': message, **more}


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def number(text):
    return 'head' if text in (None, 'head') else int(str(text).lstrip('v'))


class Films:
    def __init__(self, home, code=None):
        code = Path(code) if code else home / 'plugins/workbench/dashboard'
        if not (code / 'videos_store.py').is_file():
            raise Stop('no_meadows', 'This Hermes has no films in Artifacts: %s is missing.' % (code / 'videos_store.py'))
        self.drive_code = load('video_drive_store', code / 'drive_store.py')
        self.Problem = self.drive_code.Problem
        self.drive = self.drive_code.DriveStore(home / 'workbench/drive.sqlite3', home / 'workbench/files')
        self.films = load('video_store', code / 'videos_store.py').Videos(home, self.drive, self.Problem)

    def rows(self):
        return [row for row in self.drive.list_files() if row['subtype'] == 'video']

    def find(self, ask):
        rows = self.rows()
        hits = [r for r in rows if r['id'] == ask] or [r for r in rows if r['title'] == ask] or [r for r in rows if r['title'].lower() == ask.lower()]
        if len(hits) != 1:
            raise Stop('no_film' if not hits else 'which_film', ('No film is called “%s”.' if not hits else 'More than one film is called “%s”: use the id.') % ask,
                       films=[{'film': r['id'], 'title': r['title']} for r in hits or rows])
        return hits[0]['id']

    def told(self, film, **more):
        about = self.films.describe(film)
        about.pop('poster', None)
        return {'ok': True, 'film': film, **{k: about[k] for k in ('title', 'version', 'draft', 'empty', 'path', 'width', 'height', 'duration', 'fps', 'codec', 'sound', 'tool', 'project', 'render')}, **more}

    def card(self, film):
        row = self.drive.require_file(film)
        return '::video{id="%s" version="%d" title="%s"}' % (film, row['headVersion'], re.sub(r'["{}\n]', ' ', row['title']).strip())

    def list(self, args):
        return {'ok': True, 'films': [{'film': r['id'], 'title': r['title'], 'version': r['headVersion'], 'megabytes': round(r['sizeBytes'] / 1e6, 1)} for r in self.rows()]}

    def new(self, args):
        size = re.fullmatch(r'(\d+)x(\d+)', args.size)
        if not size:
            raise Stop('invalid_input', 'Give the size as WIDTHxHEIGHT.')
        film = self.films.new(args.title, int(size[1]), int(size[2]), args.project, args.tool)['file']['id']
        return self.told(film, card=self.card(film))

    def add(self, args):
        film = self.films.add(args.file, args.title, args.project, args.tool)['file']['id']
        return self.told(film, card=self.card(film))

    def open(self, args):
        return self.told(self.find(args.film), card=self.card(self.find(args.film)))

    def save(self, film, file, args):
        out = self.films.publish(film, file, args.base, args.draft, args.note, args.project, args.tool)
        return self.told(film, unchanged=out['unchanged'], card=self.card(film))

    def publish(self, args):
        return self.save(self.find(args.film), args.file, args)

    def history(self, args):
        film = self.find(args.film)
        return {'ok': True, 'film': film, 'versions': [{'version': r['version'], 'current': r['current'], 'saved': time.strftime('%Y-%m-%d %H:%M', time.localtime(r['createdAt'])),
                **{k: v for k, v in (r['provenance'] or {}).items() if k in ('draft', 'instruction', 'tool', 'restoredFrom')}} for r in self.drive.list_file_revisions(film)['revisions']]}

    def restore(self, args):
        film = self.find(args.film)
        self.drive.restore_file(film, version=number(args.version))
        return self.told(film, card=self.card(film))

    def render(self, args):
        """Runs the command as it would run alone, with the film in Artifacts showing how far it is, and says how it ended."""
        film = self.find(args.film)
        command = args.command
        if not command:
            raise Stop('no_command', 'Put the render command after --.')
        if args.publish:
            if args.base is None:
                raise Stop('invalid_input', '--publish needs --base: the version `open` gave.')
            if self.drive.require_file(film)['headVersion'] != args.base:      # said before an hour of rendering, not after
                raise Stop('stale_base', 'A newer version was saved. `open` the film and look at it first.')
        started = time.time()
        run = self.films.begin(film, args.tool, args.frames, args.first, args.last, args.total, os.getpid(), args.label)
        child, tail, message = None, [], 'The render was stopped.'

        ok = False
        try:
            child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', start_new_session=True,
                                     env={**os.environ, 'HYPERFRAMES_NO_TELEMETRY': '1'})
            said = 0.0

            def listen():
                nonlocal said, tail
                for line in child.stdout:
                    hit = PROGRESS.search(line)
                    if hit:
                        try:
                            step = json.loads(hit[1])
                            # Its stages count from nothing again; the frames it draws are the one worth showing.
                            if step.get('code') in ('capture', 'frames', 'render') and time.time() - said > .4 and step.get('total'):
                                self.films.progress(film, run, int(step.get('done') or 0), int(step['total']))
                                said = time.time()
                        except (ValueError, TypeError):
                            pass
                        continue
                    tail = (tail + [line.rstrip()[:400]])[-40:]
            ear = threading.Thread(target=listen, daemon=True)
            ear.start()
            code = child.wait()
            ear.join(2)         # a helper it left running may hold the line open for ever
            if code:
                message = 'The render failed (exit %d).' % code
                raise Stop('render_failed', message, exit=code, output=tail)
            if args.publish:
                target = Path(args.publish).expanduser()
                if not target.is_file() or target.stat().st_mtime < started - 1:
                    message = 'The render ended without making %s.' % target.name
                    raise Stop('no_result', message, output=tail)
                message = "The new version couldn't be saved."
                out = self.save(film, target, args)
            else:
                out = self.told(film)
            ok = True
        except OSError as error:
            message = "%s couldn't be started: %s." % (command[0], error.strerror)
            raise Stop('no_command', message)
        except KeyboardInterrupt:
            raise Stop('stopped', message, output=tail)
        finally:
            if child and child.poll() is None:
                for sig in (signal.SIGTERM, signal.SIGKILL):        # with what it started: it has a group of its own
                    try:
                        os.killpg(child.pid, sig)
                        child.wait(10)
                        break
                    except subprocess.TimeoutExpired:
                        continue
                    except OSError:
                        break
            self.films.end(film, run, ok, None if ok else message)
        return {**out, 'render': None, 'seconds': round(time.time() - started, 1), 'output': tail[-12:]}


def main(argv=None, code=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--home', type=Path, default=Path(os.environ.get('HERMES_HOME') or '~/.hermes'))
    sub = parser.add_subparsers(dest='do', required=True)
    tools = ('baku', 'filmcraft', 'hyperframes', 'other')

    def word(name, *names):
        one = sub.add_parser(name)
        for each in names:
            one.add_argument(each)
        return one

    def made(one):
        one.add_argument('--project')
        one.add_argument('--tool', choices=tools)

    def saved(one, base):
        one.add_argument('--base', type=int, required=base)
        one.add_argument('--draft', action='store_true')
        one.add_argument('--note')
    word('list')
    word('open', 'film')
    word('history', 'film')
    word('restore', 'film', 'version')
    one = word('new', 'title'); one.add_argument('--size', default='1920x1080'); made(one)
    one = word('add', 'file'); one.add_argument('--title'); made(one)
    one = word('publish', 'film', 'file'); saved(one, True); made(one)
    one = word('render', 'film'); saved(one, False); one.add_argument('--project'); one.add_argument('--tool', choices=tools, required=True)
    one.add_argument('--frames'); one.add_argument('--publish'); one.add_argument('--label')
    for flag in ('--first', '--last', '--total'):
        one.add_argument(flag, type=int)
    argv = list(sys.argv[1:] if argv is None else argv)
    cut = argv.index('--') if '--' in argv else len(argv)
    args = parser.parse_args(argv[:cut])
    args.command = argv[cut + 1:]

    def quit_(*_):
        raise KeyboardInterrupt
    for sig in (signal.SIGTERM, signal.SIGHUP):      # so that a stopped copy or render tidies up after itself
        signal.signal(sig, quit_)
    try:
        films = Films(args.home.expanduser().resolve(), code)
        try:
            out = getattr(films, args.do)(args)
        except films.Problem as problem:
            raise Stop(problem.code, problem.message, **problem.extra)
        except KeyboardInterrupt:
            raise Stop('stopped', 'Stopped. Nothing was saved.')
    except Stop as stop:
        out = stop.out
    print(json.dumps(out, ensure_ascii=False))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
