"""A file door onto the Documents (pm-artifact-catalogue) data folder of the host this backend runs on.

The Desktop SDK's `ctx.files` reads the CLIENT machine's folder, so on a remote connection the Documents plugin sees
nothing. These four reads, and the three writes (writeText, rename, trash), answer exactly what Electron's
`ctx.files` resolves to for area 'data' (apps/desktop/electron/plugin-files.ts, plugin-files-ops.ts,
plugin-files-guards.ts): the same keys, the same `ok: false` codes, the same limits and the same media-type table, so
a caller cannot tell the two apart.

Rules stricter than Electron's: a symbolic link at ANY component is refused (`outside-folder`) and left out of
`list`, even one that points inside the folder (this door is reachable over the network, so no link is followed);
a write is atomic (a temp file beside the target, then rename or link), where Electron writes in place. Trash has no
OS Trash API here: the entry is moved into ~/.Trash, else into `.trash/` in the data folder.
"""
from __future__ import annotations

import base64
import errno
import os
import re
import stat as st
import unicodedata
from pathlib import Path
from typing import Optional

TEXT_MAX_BYTES = 4 * 1024 * 1024
DATA_URL_MAX_BYTES = 16 * 1024 * 1024
LIST_MAX_ENTRIES = 10_000
READ_CHUNK_BYTES = 1024 * 1024
REL_PATH_MAX = 1024
SEGMENT_MAX = 255
DEFAULT_FOLDER = Path('~/Library/Application Support/Hermes/plugin-files/data/pm-artifact-catalogue')
READ_FLAGS = os.O_RDONLY | getattr(os, 'O_NONBLOCK', 0) | getattr(os, 'O_NOFOLLOW', 0)

IMAGE_MIME = {'.avif': 'image/avif', '.bmp': 'image/bmp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.jpeg': 'image/jpeg',
              '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp'}
# The app's sensitive-file rules (electron/hardening.ts sensitiveFileBlockReason, plugin-files-ops.ts sensitiveReason).
SAFE_ENV_SUFFIXES = {'dist', 'example', 'sample', 'template'}
SENSITIVE_EXTENSIONS = {'.kdbx', '.p12', '.pem', '.pfx'}
SENSITIVE_DIRS = {'.aws', '.gnupg', '.ssh'}
IGNORABLE_RANGES = ((0xad, 0xad), (0x34f, 0x34f), (0x115f, 0x1160), (0x17b4, 0x17b5), (0x180b, 0x180f), (0x200b, 0x200f),
                    (0x202a, 0x202e), (0x2060, 0x206f), (0x3164, 0x3164), (0xfe00, 0xfe0f), (0xfeff, 0xfeff), (0xffa0, 0xffa0))


class Refusal(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.failure = fail(code, message)


def fail(code: str, message: str) -> dict:
    return {'ok': False, 'error': code, 'message': message}


def folder() -> Path:
    """The data folder as configured: `$HERMES_ARTIFACT_DATA`, else the Documents plugin's own data folder."""
    return Path(os.environ.get('HERMES_ARTIFACT_DATA') or DEFAULT_FOLDER).expanduser()


def available_root() -> Optional[str]:
    """The folder's realpath when it is an existing directory, else None (the capability is then not offered)."""
    path = folder()
    if not path.is_absolute() or not path.is_dir():
        return None
    return os.path.realpath(path)


def _js_length(text: str) -> int:
    return len(text.encode('utf-16-le')) // 2


def segments(raw) -> list:
    """Split a relative path into plain segments, refusing (never normalizing) anything that could leave the folder."""
    if not isinstance(raw, str) or _js_length(raw) > REL_PATH_MAX or '\0' in raw:
        raise Refusal('invalid-path', 'Path must be a relative path inside the folder.')
    if raw[:1] in ('/', '\\') or re.match(r'[a-zA-Z]:', raw):
        raise Refusal('invalid-path', 'Path must be relative to the folder, not absolute.')
    parts = [part for part in re.split(r'[\\/]+', raw) if part and part != '.']
    for part in parts:
        if part == '..' or _js_length(part) > SEGMENT_MAX or part.lower() == '..namedfork':
            raise Refusal('invalid-path', 'Path may not leave the folder.')
    return parts


def _ignorable(char: str) -> bool:
    code = ord(char)
    return any(low <= code <= high for low, high in IGNORABLE_RANGES)


def _block_reason(target: str) -> Optional[str]:
    normalized = target.replace('\\', '/').lower()
    base = normalized.rsplit('/', 1)[-1]
    ext = os.path.splitext(base)[1]  # as Node's path.extname: '' for '.env', '.pem' for '.x.pem'
    if not base:
        return None
    if '/.ssh/' in normalized:
        return 'SSH key/config files are blocked.'
    if '/.gnupg/' in normalized:
        return 'GPG key material is blocked.'
    if normalized.endswith('/.aws/credentials'):
        return 'AWS credential files are blocked.'
    if base == '.env':
        return '.env files are blocked because they commonly contain secrets.'
    if base.startswith('.env.') and base[len('.env.'):] not in SAFE_ENV_SUFFIXES:
        return f'{base} is blocked because it appears to contain environment secrets.'
    if re.fullmatch(r'id_(rsa|dsa|ecdsa|ed25519)(?:\..+)?', base) and not base.endswith('.pub'):
        return 'SSH private key files are blocked.'
    if ext in SENSITIVE_EXTENSIONS:
        return f'{ext} key/certificate files are blocked.'
    if base in ('.npmrc', '.netrc', '.pypirc'):
        return f'{base} is blocked because it may include auth credentials.'
    return None


def sensitive_reason(target: str) -> Optional[str]:
    folded = ''.join(c for c in unicodedata.normalize('NFKC', target) if not _ignorable(c)).lower()
    reason = _block_reason(target) or _block_reason(folded)
    if reason:
        return reason
    return 'That folder holds keys and cannot be used by a plugin.' if os.path.basename(folded) in SENSITIVE_DIRS else None


class Resolved:
    __slots__ = ('parent', 'parts', 'root', 'stat', 'target')

    def __init__(self, root, parts, parent, target, stat):
        self.root, self.parts, self.parent, self.target, self.stat = root, parts, parent, target, stat


def _lstat(path: str):
    try:
        return os.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return None


def resolve(root: str, rel) -> Resolved:
    """Walk the segments from the folder's realpath with lstat. A link anywhere is refused; a missing or non-folder
    parent is `not-found`, as Electron answers when the parent's realpath does not exist."""
    parts = segments(rel)
    if not parts:
        return Resolved(root, parts, None, root, os.stat(root))
    current = root
    for index, part in enumerate(parts):
        path = os.path.join(current, part)
        info = _lstat(path)
        last = index == len(parts) - 1
        if info is None:
            if not last:
                raise Refusal('not-found', 'The parent folder does not exist.')
            return Resolved(root, parts, current, path, None)
        if st.S_ISLNK(info.st_mode):
            raise Refusal('outside-folder', 'That path goes through a link, and links are not followed here.')
        if not last and not st.S_ISDIR(info.st_mode):
            raise Refusal('not-found', 'The parent folder does not exist.')
        if last:
            if os.path.realpath(path) != path:
                raise Refusal('outside-folder', 'That path leaves the folder.')
            return Resolved(root, parts, current, path, info)
        current = path
    raise Refusal('invalid-path', 'Path must be a relative path inside the folder.')  # unreachable: parts is not empty


def _same(a, b) -> bool:
    return a.st_dev == b.st_dev and a.st_ino == b.st_ino


def _refuse_non_plain(info) -> None:
    if not st.S_ISREG(info.st_mode):
        raise Refusal('not-a-file', 'That path is not a regular file.')
    if info.st_nlink > 1:
        raise Refusal('protected', 'That file is hard-linked elsewhere, so the app cannot tell what it belongs to.')


def _too_large(max_bytes: int) -> Refusal:
    return Refusal('too-large', f'File is larger than {round(max_bytes / (1024 * 1024))} MiB.')


def _require_file(resolved: Resolved, max_bytes: int) -> None:
    if resolved.stat is None:
        raise Refusal('not-found', 'No such file.')
    if st.S_ISDIR(resolved.stat.st_mode):
        raise Refusal('is-directory', 'That path is a folder.')
    _refuse_non_plain(resolved.stat)
    if resolved.stat.st_size > max_bytes:
        raise _too_large(max_bytes)
    reason = sensitive_reason(resolved.target)
    if reason:
        raise Refusal('sensitive-file', reason)


def _read_checked(resolved: Resolved, max_bytes: int) -> bytes:
    """Read through a no-follow handle that must still be the checked file at the checked path; the cap counts bytes
    read, not the size stat reported."""
    fd = os.open(resolved.target, READ_FLAGS)
    try:
        opened = os.fstat(fd)
        now = _lstat(resolved.target)
        if not _same(opened, resolved.stat) or os.path.realpath(resolved.target) != resolved.target or now is None or not _same(now, opened):
            raise Refusal('outside-folder', 'The file changed while it was being opened.')
        _refuse_non_plain(opened)
        chunks, total = [], 0
        while True:
            chunk = os.read(fd, min(READ_CHUNK_BYTES, max_bytes + 1 - total))
            if not chunk:
                return b''.join(chunks)
            chunks.append(chunk)
            total += len(chunk)
            if total > max_bytes:
                raise _too_large(max_bytes)
    finally:
        os.close(fd)


def _mtime_ms(info) -> float:
    return info.st_mtime_ns / 1_000_000


def op_list(root: str, rel) -> dict:
    resolved = resolve(root, rel)
    if resolved.stat is None or not st.S_ISDIR(resolved.stat.st_mode):
        return fail('not-a-directory' if resolved.stat is not None else 'not-found', 'That path is not a folder.')
    with os.scandir(resolved.target) as listing:
        dirents = list(listing)
    entries = []
    for dirent in dirents[:LIST_MAX_ENTRIES]:
        if dirent.is_symlink():
            continue
        entries.append({'name': dirent.name, 'path': '/'.join([*resolved.parts, dirent.name]), 'isDirectory': dirent.is_dir(follow_symlinks=False)})
    return {'ok': True, 'entries': entries, 'truncated': len(dirents) > LIST_MAX_ENTRIES}


def op_stat(root: str, rel) -> dict:
    info = resolve(root, rel).stat
    if info is None:
        return {'ok': True, 'exists': False}
    return {'ok': True, 'exists': True, 'isDirectory': st.S_ISDIR(info.st_mode), 'size': info.st_size, 'mtimeMs': _mtime_ms(info)}


def op_read_text(root: str, rel) -> dict:
    resolved = resolve(root, rel)
    _require_file(resolved, TEXT_MAX_BYTES)
    data = _read_checked(resolved, TEXT_MAX_BYTES)
    if b'\0' in data[:8000]:
        return fail('binary', 'That file is binary; read it as a data URL.')
    return {'ok': True, 'text': data.decode('utf-8', errors='replace'), 'size': len(data), 'mtimeMs': _mtime_ms(resolved.stat)}


def op_read_data_url(root: str, rel) -> dict:
    resolved = resolve(root, rel)
    _require_file(resolved, DATA_URL_MAX_BYTES)
    data = _read_checked(resolved, DATA_URL_MAX_BYTES)
    mime = IMAGE_MIME.get(os.path.splitext(resolved.target)[1].lower(), 'application/octet-stream')
    return {'ok': True, 'url': f'data:{mime};base64,{base64.b64encode(data).decode("ascii")}'}


# --- the write half (docfiles.write.v1): writeText, rename, trash, as plugin-files-ops.ts 388-468 ---------------------
# JavaScript's String.prototype.trim() set (Electron trims a new name with it), which Python's strip() differs from.
JS_TRIM = '\t\n\x0b\x0c\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
TEMP_PREFIX = '.hermes-write-'
TRASH_FALLBACK = '.trash'
CREATE_FLAGS = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0)


def _js_truthy(value) -> bool:
    """`Boolean(value)` in JavaScript: an empty list or object is true there."""
    return True if isinstance(value, (list, dict)) else bool(value)


def _utf8(text: str) -> bytes:
    """The bytes Node writes for a JS string: a lone surrogate (JSON allows one) becomes U+FFFD."""
    return text.encode('utf-16-le', 'surrogatepass').decode('utf-16-le', 'replace').encode('utf-8')


def _require_child(resolved: Resolved) -> None:
    if resolved.parent is None:
        raise Refusal('invalid-path', 'This operation needs a path inside the folder, not the folder itself.')


def _refuse_sensitive(*targets: str) -> None:
    for target in targets:
        reason = sensitive_reason(target)
        if reason:
            raise Refusal('sensitive-file', reason)


def _refuse_changed(resolved: Resolved) -> None:
    """Right before (and for rename right after) a path operation: the entry is still the checked one in the checked
    folder, and no component has become a link."""
    now = _lstat(resolved.target)
    if (os.path.realpath(resolved.parent) != resolved.parent or os.path.realpath(resolved.target) != resolved.target
            or now is None or not _same(now, resolved.stat)):
        raise Refusal('outside-folder', 'The folder changed while it was being used.')


def _temp_beside(parent: str, data: bytes, mode: Optional[int]) -> tuple:
    """A new file in `parent` holding `data`, created O_EXCL and no-follow. Returns (path, its fstat)."""
    for _ in range(8):
        temp = os.path.join(parent, f'{TEMP_PREFIX}{os.urandom(8).hex()}.tmp')
        try:
            fd = os.open(temp, CREATE_FLAGS, 0o666)
        except FileExistsError:
            continue
        try:
            if mode is not None:
                os.fchmod(fd, mode)
            view = memoryview(data)
            while view:
                view = view[os.write(fd, view):]
            return temp, os.fstat(fd)
        except BaseException:
            os.unlink(temp)
            raise
        finally:
            os.close(fd)
    raise Refusal('io-error', 'A temporary file could not be created.')


def _landed(resolved: Resolved, written) -> bool:
    now = _lstat(resolved.target)
    return os.path.realpath(resolved.target) == resolved.target and now is not None and _same(now, written)


def _write_checked(resolved: Resolved, data: bytes) -> None:
    """Atomic: the whole text goes to a temp file beside the target first. An existing file (plain and singly linked,
    as Electron requires) is then replaced by rename, only while it is still the checked file; a new one is linked
    into place, which refuses an existing name exactly as Electron's O_EXCL ('wx') create does."""
    if resolved.stat is not None:
        _refuse_non_plain(resolved.stat)
    temp, written = _temp_beside(resolved.parent, data, st.S_IMODE(resolved.stat.st_mode) if resolved.stat is not None else None)
    try:
        if resolved.stat is not None:
            now = _lstat(resolved.target)
            if now is None or not _same(now, resolved.stat) or os.path.realpath(resolved.target) != resolved.target:
                raise Refusal('outside-folder', 'The file changed while it was being opened.')
            _refuse_non_plain(now)
            os.replace(temp, resolved.target)
        else:
            os.link(temp, resolved.target, follow_symlinks=False)
            os.unlink(temp)
            if not _landed(resolved, written):
                raise Refusal('outside-folder', 'The folder changed while the file was being created.')
    finally:
        if os.path.lexists(temp):
            os.unlink(temp)


def op_write_text(root: str, body: dict) -> dict:
    text = body.get('text') if isinstance(body.get('text'), str) else ''
    options = body.get('options')
    exclusive = _js_truthy(options.get('exclusive')) if isinstance(options, dict) else False
    data = _utf8(text)
    if len(data) > TEXT_MAX_BYTES:
        return fail('too-large', 'Text is larger than 4 MiB.')
    resolved = resolve(root, body.get('path'))
    _require_child(resolved)
    if resolved.stat is not None and st.S_ISDIR(resolved.stat.st_mode):
        return fail('is-directory', 'That path is a folder.')
    if resolved.stat is not None and exclusive:
        return fail('exists', 'A file with that name already exists.')
    _refuse_sensitive(resolved.target)
    _write_checked(resolved, data)
    info = os.stat(resolved.target)
    return {'ok': True, 'path': '/'.join(resolved.parts), 'size': info.st_size, 'mtimeMs': _mtime_ms(info)}


def op_rename(root: str, body: dict) -> dict:
    raw = body.get('to')
    name = raw.strip(JS_TRIM) if isinstance(raw, str) else ''
    if len(segments(name)) != 1 or re.search(r'[\\/]', name) or name == '.':
        return fail('invalid-path', 'A new name is one plain file or folder name.')
    resolved = resolve(root, body.get('from'))
    _require_child(resolved)
    if resolved.stat is None:
        return fail('not-found', 'No such file or folder.')
    destination = os.path.join(resolved.parent, name)
    _refuse_sensitive(resolved.target, destination)
    if _lstat(destination) is not None:
        return fail('exists', f'"{name}" already exists.')
    _refuse_changed(resolved)
    os.rename(resolved.target, destination)
    landed = _lstat(destination)
    if os.path.realpath(os.path.dirname(destination)) != resolved.parent or landed is None or not _same(landed, resolved.stat):
        undone = _move_without_overwrite(destination, resolved.target)
        raise Refusal('outside-folder', 'The folder changed during the rename, so it was undone.' if undone
                      else 'The folder changed during the rename and it could not be undone safely.')
    return {'ok': True, 'path': '/'.join([*resolved.parts[:-1], name])}


def _move_without_overwrite(source: str, target: str) -> bool:
    """Move `source` to `target` only if nothing is there: a file by hard link plus unlink (the link refuses an
    existing name), a folder by rename after checking the name is free (Electron's restoreWithoutOverwrite)."""
    moved = _lstat(source)
    if moved is None or _lstat(target) is not None:
        return False
    try:
        if st.S_ISDIR(moved.st_mode):
            os.rename(source, target)
        else:
            os.link(source, target, follow_symlinks=False)
            os.unlink(source)
        return True
    except OSError:
        return False


def default_trash() -> Path:
    return Path('~/.Trash').expanduser()


def _trash_into(folder: str, source: str) -> bool:
    """Move `source` into `folder` under its own name, or `name 2.ext`, `name 3.ext`… when that is taken. False when
    the folder cannot take it (missing, a link, another volume, no permission)."""
    info = _lstat(folder)
    if info is None or not st.S_ISDIR(info.st_mode):
        return False
    base = os.path.basename(source)
    stem, ext = os.path.splitext(base)
    if not stem:
        stem, ext = base, ''
    is_dir = st.S_ISDIR(_lstat(source).st_mode)
    for number in range(1, 1000):
        candidate = os.path.join(folder, base if number == 1 else f'{stem} {number}{ext}')
        if _lstat(candidate) is not None:
            continue
        try:
            if is_dir:
                os.rename(source, candidate)    # the name was free a moment ago; a folder cannot be hard-linked
            else:
                os.link(source, candidate, follow_symlinks=False)   # refuses a name taken meanwhile
                try:
                    os.unlink(source)
                except OSError:
                    os.unlink(candidate)
                    raise
            return True
        except FileExistsError:
            continue
        except OSError:
            return False      # another volume, no permission, a protected folder: not a name clash
    return False


def op_trash(root: str, body: dict, trash: Optional[Path] = None) -> dict:
    """Electron moves the entry to the OS Trash (shell.trashItem). There is no Trash API here, so the entry is moved
    into the user's ~/.Trash, else into `.trash/` inside the data folder (made on first use, never a link)."""
    resolved = resolve(root, body.get('path'))
    _require_child(resolved)
    if resolved.stat is None:
        return fail('not-found', 'No such file or folder.')
    _refuse_sensitive(resolved.target)
    _refuse_changed(resolved)
    if _trash_into(str(trash if trash is not None else default_trash()), resolved.target):
        return {'ok': True}
    fallback = os.path.join(root, TRASH_FALLBACK)
    if resolved.target == fallback:
        raise Refusal('io-error', 'The trash folder itself cannot be moved to the trash.')
    try:
        os.mkdir(fallback, 0o700)
    except FileExistsError:
        pass
    if not _trash_into(fallback, resolved.target):
        raise Refusal('io-error', 'The item could not be moved to the trash.')
    return {'ok': True}


OPS = {'list': op_list, 'stat': op_stat, 'read-text': op_read_text, 'read-data-url': op_read_data_url}
WRITE_OPS = {'write-text': op_write_text, 'rename': op_rename, 'trash': op_trash}


def writable_root() -> Optional[str]:
    """The folder's realpath when it exists AND this process may write it (docfiles.write.v1), else None."""
    root = available_root()
    return root if root is not None and os.access(root, os.W_OK | os.X_OK) else None


def answer(op: str, root: str, body) -> dict:
    """What `ctx.files.<op>('data', …)` resolves to, from the route's JSON body. A refusal is its failure;
    ENOENT/ENOTDIR is `not-found`, EEXIST `exists` and any other OS error `io-error`, as Electron's `answer` maps them
    (with the OS's words, never a path)."""
    body = body if isinstance(body, dict) else {}
    try:
        if op in WRITE_OPS:
            return WRITE_OPS[op](root, body)
        return OPS[op](root, body.get('path'))
    except Refusal as refusal:
        return refusal.failure
    except OSError as error:
        if error.errno in (errno.ENOENT, errno.ENOTDIR):
            return fail('not-found', 'No such file or folder.')
        if error.errno == errno.EEXIST:
            return fail('exists', 'A file with that name already exists.')
        return fail('io-error', os.strerror(error.errno) if error.errno else 'The file could not be read.')
