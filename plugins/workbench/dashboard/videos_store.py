"""Films in Artifacts (CONTRACT.md section 11): what a film is made from, its measured facts, and a render as it runs.

A film is an ordinary artifact whose versions are whole films, kept by drive_store.py. Beside each version's bytes sit
three small things named after them: the same file under a name the app's media stream accepts, a still, and the facts
ffprobe gave. What belongs to the film rather than to a version (its project, the render going on now) is one JSON file in
`<home>/workbench/videos/`. Only the agent script writes a render; the gateway only looks, and only when asked.

Used by the gateway and by skills/meadows-videos/scripts/video.py. Pillow is needed for frames alone.
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Optional

CODECS = ('h264', 'hevc', 'vp8', 'vp9', 'av1')      # what the app's player can draw
TOOLS = ('baku', 'filmcraft', 'hyperframes', 'other')
FRAME_EXTS = ('.png', '.jpg', '.jpeg', '.webp')
FRAME_WIDTH = 1280
STILL_WIDTH = 960
MAX_FRAMES = 200_000
_ID = re.compile(r'fl_[0-9a-f]{32}', re.ASCII)
_NUMBER = re.compile(r'(\d+)\D*$', re.ASCII)
_PLACES = ('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin')


def program(name: str) -> str:
    """The gateway is started with a short PATH."""
    return shutil.which(name) or shutil.which(name, path=os.pathsep.join(_PLACES)) or name


def _alive(pid: Any) -> bool:
    if type(pid) is not int or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True
    return True


class Videos:
    """`drive` is the DriveStore, `problem` its Problem class."""

    def __init__(self, home: Path, drive, problem):
        self.folder, self.drive, self.problem = Path(home) / 'workbench' / 'videos', drive, problem

    # --- the facts of one file ---------------------------------------------------
    def measure(self, path: Any) -> dict:
        path = Path(path)
        if not path.is_file():
            raise self.problem('invalid_input', 'There is no film at that place.')
        try:
            done = subprocess.run([program('ffprobe'), '-v', 'error', '-show_entries',
                                   'stream=codec_type,codec_name,width,height,avg_frame_rate:stream_side_data=rotation:stream_disposition=attached_pic:format=duration',
                                   '-of', 'json', str(path)], capture_output=True, text=True, timeout=60)
            out = json.loads(done.stdout or '{}')
        except (OSError, subprocess.TimeoutExpired, ValueError):
            raise self.problem('unavailable', "The film couldn't be measured: ffprobe did not answer.")
        streams = out.get('streams') or []
        picture = next((s for s in streams if s.get('codec_type') == 'video' and not (s.get('disposition') or {}).get('attached_pic')), None)
        try:
            duration = float((out.get('format') or {}).get('duration') or 0)
        except ValueError:
            duration = 0
        if not picture or not picture.get('width') or duration <= 0:
            raise self.problem('invalid_input', "That file isn't a film Artifacts can read.")
        if picture.get('codec_name') not in CODECS:
            raise self.problem('invalid_input', f"Hermes can't play {picture.get('codec_name')} video. Export it as H.264 first.")
        width, height = picture['width'], picture['height']
        if any(abs(int(d.get('rotation') or 0)) % 180 == 90 for d in picture.get('side_data_list') or []):
            width, height = height, width
        top, _, bottom = str(picture.get('avg_frame_rate') or '0/1').partition('/')
        fps = round(int(top) / int(bottom or 1), 3) if top.isdigit() and (bottom or '1').isdigit() and int(bottom or 1) else 0
        return {'width': width, 'height': height, 'duration': round(duration, 3), 'fps': fps, 'codec': picture['codec_name'],
                'sound': any(s.get('codec_type') == 'audio' for s in streams)}

    def _still(self, path: Path, duration: float) -> bytes:
        """The busiest of three frames: many films open on black."""
        shots = []
        with tempfile.TemporaryDirectory() as folder:
            for n, part in enumerate((.2, .45, .7)):
                target = Path(folder) / f'{n}.jpg'
                subprocess.run([program('ffmpeg'), '-v', 'error', '-y', '-ss', f'{duration * part:.3f}', '-i', str(path), '-frames:v', '1',
                                '-vf', f"scale='min({STILL_WIDTH},iw)':-2", '-q:v', '4', str(target)], capture_output=True, timeout=60)
                if target.is_file():
                    shots.append(target.read_bytes())
        return max(shots, key=len, default=b'')

    def _facts(self, sha: str, filename: str) -> dict:
        """What is kept beside a version's bytes; made again if it has gone."""
        blob = self.drive._blob_path(sha)
        if not blob.is_file():
            raise self.problem('blob_missing', "This film's data is missing.")
        # An earlier version may have been the other kind: the name it was given then is the one that fits.
        names = [blob.with_name(sha + ext) for ext in ('.mp4', '.webm')]
        play = next((p for p in names if p.is_file()), names[filename.lower().endswith('.webm')])
        facts, still = blob.with_name(sha + '.json'), blob.with_name(sha + '.jpg')
        if not play.is_file():
            try:
                os.link(blob, play)
            except FileExistsError:
                pass
        try:
            out = json.loads(facts.read_text())
        except (OSError, ValueError):
            out = self.measure(play)
            try:
                still.write_bytes(self._still(play, out['duration']))
            except (OSError, subprocess.TimeoutExpired):
                pass
            facts.write_text(json.dumps(out))
        poster = still.read_bytes() if still.is_file() else b''
        return {**out, 'path': str(play), 'poster': base64.b64encode(poster).decode('ascii') or None}

    # --- what belongs to the film ------------------------------------------------
    def _file(self, file_id: Any) -> Path:
        if not isinstance(file_id, str) or not _ID.fullmatch(file_id):
            raise self.problem('unavailable', 'Unavailable.')
        return self.folder / f'{file_id}.json'

    def _about(self, file_id: str) -> dict:
        try:
            out = json.loads(self._file(file_id).read_text())
            return out if isinstance(out, dict) else {}
        except (OSError, ValueError):
            return {}

    def _keep(self, file_id: str, about: dict) -> None:
        self.folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        temp = self.folder / f'.{file_id}-{uuid.uuid4().hex}'
        try:
            temp.write_text(json.dumps(about))
            os.replace(temp, self._file(file_id))
        finally:
            temp.unlink(missing_ok=True)

    def forget(self, file_id: str) -> None:
        self._file(file_id).unlink(missing_ok=True)

    def _require(self, file_id: str) -> dict:
        row = self.drive.require_file(file_id)
        if row['subtype'] != 'video':
            raise self.problem('invalid_input', "That file isn't a film.")
        return row

    # --- films and their versions --------------------------------------------------
    def _source(self, path: Any) -> Path:
        source = Path(path).expanduser().resolve()
        if source.suffix.lower() not in ('.mp4', '.m4v', '.mov', '.webm'):
            raise self.problem('invalid_input', 'Artifacts takes .mp4, .m4v, .mov and .webm films.')
        self.measure(source)
        return source

    def add(self, path: Any, title: Any = None, project: Any = None, tool: Any = None, folder_id: Optional[str] = None, record: Optional[dict] = None) -> dict:
        source = self._source(path)
        out = self.drive.add_media(source, source.name, title=title or source.stem, folder_id=folder_id, provenance=record)
        self._facts(out['file']['sha256'], source.name)
        if project or tool:
            self._keep(out['file']['id'], {'project': str(Path(project).expanduser().resolve()) if project else None, 'tool': tool})
        return out

    def new(self, title: Any, width: int = 1920, height: int = 1080, project: Any = None, tool: Any = None, folder_id: Optional[str] = None) -> dict:
        """A film nobody has rendered yet, so its first render has somewhere to be seen: a second of black, gone at the first version."""
        if not (type(width) is int and type(height) is int and 16 <= width <= 8192 and 16 <= height <= 8192):
            raise self.problem('invalid_input', 'Give a width and a height in pixels.')
        with tempfile.TemporaryDirectory() as folder:
            blank = Path(folder) / 'film.mp4'
            subprocess.run([program('ffmpeg'), '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=black:s={width // 2 * 2}x{height // 2 * 2}:r=24:d=1',
                            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(blank)], capture_output=True, timeout=60)
            return self.add(blank, title, project, tool, folder_id, record={'draft': True, 'empty': True})

    def publish(self, file_id: str, path: Any, base: int, draft: bool = False, note: Any = None, project: Any = None, tool: Any = None) -> dict:
        self._require(file_id)
        source = self._source(path)
        record = {**({'draft': True} if draft else {}), **({'instruction': str(note)[:500]} if note else {}), **({'tool': tool} if tool else {})}
        out = self.drive.commit_media(file_id, base, source, filename=source.name, provenance=record or None,
                                      drop=lambda was: bool(was.get('empty') or (was.get('draft') and not draft)))
        self._facts(out['file']['sha256'], source.name)
        about = self._about(file_id)
        if project:
            about['project'] = str(Path(project).expanduser().resolve())
        if tool:
            about['tool'] = tool
        if self._render(about) and self._render(about)['state'] != 'running':
            about.pop('render', None)
        self._keep(file_id, about)
        return out

    def describe(self, file_id: str, version: Any = None) -> dict:
        row, about = self._require(file_id), self._about(file_id)
        rev = self.drive.get_file_revision(file_id, 'head' if version is None else version)
        was = rev['provenance'] or {}
        project = about.get('project')
        return {'fileId': file_id, 'title': row['title'], 'version': rev['version'], 'headVersion': rev['headVersion'],
                'draft': bool(was.get('draft')), 'empty': bool(was.get('empty')), 'tool': about.get('tool'),
                'project': {'path': project, 'exists': os.path.exists(project)} if project else None,
                **self._facts(rev['sha256'], row['filename']), 'render': self._render(about)}

    def render(self, file_id: str) -> Optional[dict]:
        """The render alone: what the view asks for once a second while one runs."""
        row = self._require(file_id)
        return {'headVersion': row['headVersion'], 'render': self._render(self._about(file_id))}

    # --- a render as it runs -------------------------------------------------------
    def begin(self, file_id: str, tool: str, frames: Any = None, first: Any = None, last: Any = None, total: Any = None, pid: Any = None, label: Any = None) -> str:
        self._require(file_id)
        if tool not in TOOLS:
            raise self.problem('invalid_input', f"The tool is one of {', '.join(TOOLS)}.")
        if type(first) is int and type(last) is int and last >= first:
            total = last - first + 1
        run = uuid.uuid4().hex
        self._keep(file_id, {**self._about(file_id), 'render': {
            'id': run, 'tool': tool, 'label': str(label)[:80] if label else None, 'frames': str(Path(frames).expanduser().resolve()) if frames else None,
            'first': first, 'last': last, 'total': total, 'done': 0, 'pid': pid, 'started': time.time(), 'state': 'running'}})
        return run

    def _change(self, file_id: str, run: str, **more) -> None:
        about = self._about(file_id)
        if (about.get('render') or {}).get('id') == run:       # else a later render has taken its place
            about['render'].update(more)
            self._keep(file_id, about)

    def progress(self, file_id: str, run: str, done: int, total: Optional[int] = None) -> None:
        now, was = time.time(), self._about(file_id).get('render') or {}
        more = {} if was.get('from') or not done else {'from': [now, done]}
        self._change(file_id, run, done=done, at=now, **({'total': total} if total else {}), **more)

    def end(self, file_id: str, run: str, ok: bool, message: Any = None) -> None:
        about = self._about(file_id)
        if (about.get('render') or {}).get('id') != run:
            return
        if ok:
            about.pop('render')
        else:
            about['render'].update(state='failed', message=str(message)[:300] if message else None)
        self._keep(file_id, about)

    @staticmethod
    def _frames(render: dict) -> list:
        """(number, name, when) of the frames this render has written, in order. What an earlier one left in the folder is older."""
        found = []
        try:
            with os.scandir(render['frames']) as entries:
                for entry in entries:
                    number = _NUMBER.search(os.path.splitext(entry.name)[0])
                    if not number or entry.name.startswith('.') or not entry.name.lower().endswith(FRAME_EXTS):
                        continue
                    n = int(number[1])
                    if (render.get('first') is not None and n < render['first']) or (render.get('last') is not None and n > render['last']):
                        continue
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    when = entry.stat(follow_symlinks=False).st_mtime
                    if when >= render['started'] - 1:
                        found.append((n, entry.name, when))
                    if len(found) >= MAX_FRAMES:
                        break
        except (OSError, KeyError, TypeError):
            return []
        return sorted(found)

    def _render(self, about: dict) -> Optional[dict]:
        render = about.get('render')
        if not isinstance(render, dict):
            return None
        done, total, newest, left = render.get('done') or 0, render.get('total'), None, None
        since, now = render.get('from'), render.get('at')
        if render.get('frames'):
            found = self._frames(render)
            if found:
                # The first frame waits for shaders, so the pace is counted from when it was done.
                times = [when for _, _, when in found]
                done, newest, since, now = len(found), found[-1][1], [min(times), 1], max(times)
        if since and now and total and done - since[1] >= 2 and now > since[0]:
            left = max(0, round((total - done) * (now - since[0]) / (done - since[1])))
        state = render.get('state')
        if state == 'running' and render.get('pid') is not None and not _alive(render['pid']):
            state = 'stopped'
        return {'id': render.get('id'), 'tool': render.get('tool'), 'label': render.get('label'), 'state': state, 'message': render.get('message'),
                'done': done, 'total': total, 'frame': newest, 'secondsLeft': left, 'startedAt': render.get('started')}

    def frame(self, file_id: str, name: Any = None) -> dict:
        self._require(file_id)
        render = self._about(file_id).get('render') or {}
        found = self._frames(render)
        if name is not None:
            found = [row for row in found if row[1] == name]
        from PIL import Image
        for number, own, _ in reversed(found[-4:]):       # the newest may still be being written
            try:
                fd = os.open(Path(render['frames']) / own, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))
                with os.fdopen(fd, 'rb') as handle:
                    raw = handle.read(128 * 1024 * 1024)
                picture = Image.open(io.BytesIO(raw))
                picture.load()
            except Exception:      # Pillow raises many kinds for a file cut short
                continue
            picture = picture.convert('RGBA') if picture.mode in ('RGBA', 'LA', 'P') else picture.convert('RGB')
            if picture.mode == 'RGBA':
                picture = Image.alpha_composite(Image.new('RGBA', picture.size, 'black'), picture).convert('RGB')
            picture.thumbnail((FRAME_WIDTH, FRAME_WIDTH))
            out = io.BytesIO()
            picture.save(out, 'JPEG', quality=82)
            return {'name': own, 'index': number, 'width': picture.width, 'height': picture.height, 'mime': 'image/jpeg',
                    'data': base64.b64encode(out.getvalue()).decode('ascii')}
        raise self.problem('unavailable', 'No frame is finished yet.')
