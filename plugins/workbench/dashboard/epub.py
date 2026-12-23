"""EPUB import: check one DRM-free EPUB file and turn it into plain data.

`parse(path, put_blob)` reads the file with `zipfile` (members are read into memory under caps, never
extracted to disk by name), the package and table of contents with `defusedxml`, and each chapter with
the standard library's `html.parser`. Every chapter becomes an allowlisted JSON block tree: that tree is
the security boundary. The reader builds DOM from it with `createElement`; nothing from the book is
ever used as markup, an attribute or a URL that the browser acts on.

A book protected by DRM is refused with a stable code and a plain sentence. Nothing here decrypts or
de-obfuscates anything: obfuscated fonts are allowed only because book fonts are never read at all.

Plain text and offsets (CONTRACT.md section 7): a chapter's text is its leaf text blocks (`h`, `p`, `pre`)
in document order, joined by one "\n". A leaf's text is its string children in order, with one "\n" per
`br`; footnote markers and image alt text are attributes, never text. Offsets are Unicode code points.
"""
from __future__ import annotations

import codecs
import hashlib
import io
import json
import os
import posixpath
import re
import time
import zipfile
import zlib
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any, Callable, Optional
from urllib.parse import unquote, urlsplit

import defusedxml.ElementTree as SafeET


def _load_style():
    import importlib.util
    import sys
    name = 'hermes_workbench_epub_style'
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'epub_style.py'))
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


style = _load_style()

SANITIZER = 4          # bump whenever the cleaning rules change; stored per book in books.sanitizer. A book cleaned
                       # by an older version is cleaned again from its kept EPUB when the reader first opens it
                       # (books_store.BooksStore.reclean). 2: headings named by role/class, footnote markers in
                       # <sup> and note blocks named by class, back-links dropped, more title and language sources,
                       # empty chapters left out of a made-up contents list.
                       # 3: chapter labels and main titles that Bible EPUBs name by class are headings.
                       # 4: the book's own CSS read for what it means (epub_style.py: hidden, small and raised, small
                       # capitals, headings, indents, drop labels, new pages); navigation repeated in the text dropped;
                       # the contents as structure (headings at contents targets, openers); spacer paragraphs become
                       # space; chapter outlines (`heads`) and contents pages (`contents`) in the parts.
MiB = 1024 * 1024
LIMITS = {
    'fileBytes': 50 * MiB,          # the EPUB file itself
    'unpackedBytes': 200 * MiB,     # every member, as the zip declares them
    'entries': 5000,
    'ratio': 100,                   # uncompressed : compressed, per member and overall
    'chapterBytes': 8 * MiB,        # one XHTML chapter
    'packageBytes': 4 * MiB,        # container.xml, the OPF, the nav document, the NCX, encryption.xml
    'imageBytes': 16 * MiB,
    'imagePixels': 40_000_000,
    'displayEdge': 2400,            # longest side of the display copy
    'thumbEdge': 512,               # longest side of the cover thumbnail
    'svgBytes': 2 * MiB,
    'partBytes': 192 * 1024,        # one delivered part of a chapter (JSON of its top-level blocks)
    'tocEntries': 5000,
}
_RATIO_FLOOR = 256 * 1024           # members smaller than this are not judged by their own ratio

FONT_OBFUSCATION = {'http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'}
_FONT_EXT = ('.ttf', '.otf', '.woff', '.woff2', '.eot', '.pfb', '.pfm', '.afm')
_FONT_TYPES = re.compile(r'(font/|application/(x-)?font|application/vnd\.ms-opentype|application/x-truetype)', re.IGNORECASE)

# code -> (HTTP status, plain-English message). Stable: the Desktop plugin shows the message as is.
REFUSALS = {
    'file_too_large': (413, "This file is larger than 50 MiB, so it wasn't imported."),
    'pdf_file': (415, 'This is a PDF, not an EPUB book. Only EPUB files can be imported.'),
    'kindle_format': (415, 'This looks like a Kindle book (MOBI, AZW or KFX). Only DRM-free EPUB files can be imported.'),
    'not_epub': (415, "This file isn't an EPUB book."),
    'unsafe_path': (422, "This EPUB contains a file name that points outside the book, so it wasn't imported."),
    'too_many_entries': (422, "This EPUB contains more than 5,000 files, so it wasn't imported."),
    'unpacked_too_large': (422, "This EPUB would unpack to more than 200 MiB, so it wasn't imported."),
    'compression_ratio': (422, "This EPUB is compressed in a way that looks like a zip bomb, so it wasn't imported."),
    'encrypted_entry': (422, 'Part of this EPUB is encrypted, which means it is protected by DRM. Only DRM-free books can be imported.'),
    'drm_encryption': (422, 'This EPUB lists encrypted content, which means it is protected by DRM. Only DRM-free books can be imported.'),
    'drm_adobe': (422, 'This EPUB carries an Adobe DRM rights file. Only DRM-free books can be imported.'),
    'drm_lcp': (422, 'This EPUB carries a Readium LCP licence, which means it is protected by DRM. Only DRM-free books can be imported.'),
    'drm_apple': (422, 'This EPUB carries Apple FairPlay DRM. Only DRM-free books can be imported.'),
    'bad_package': (422, "This EPUB's package file (the OPF) is missing or can't be read, so it wasn't imported."),
    'fixed_layout': (422, 'This is a fixed-layout EPUB (pages laid out like a picture book or a comic). Only reflowable books can be imported.'),
    'no_content': (422, "None of this EPUB's chapters could be read, so it wasn't imported."),
}
_DRM_FILES = {'meta-inf/rights.xml': 'drm_adobe', 'meta-inf/license.lcpl': 'drm_lcp', 'meta-inf/sinf.xml': 'drm_apple'}

WARNINGS = {
    'chapter_missing': 'A chapter listed by the book is missing from the file.',
    'chapter_unsupported': "A chapter is in a format other than XHTML and can't be shown.",
    'chapter_too_large': 'A chapter is larger than 8 MiB and was left out.',
    'chapter_unreadable': "A chapter couldn't be read and was left out.",
    'image_missing': 'An image the book refers to is missing.',
    'image_too_large': 'An image is too large to show and was left out.',
    'image_unreadable': "An image couldn't be read and was left out.",
    'toc_unreadable': "The book's table of contents couldn't be read; chapters are listed instead.",
    'no_toc': 'The book has no table of contents; chapters are listed instead.',
}


class Refusal(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
        self.status, self.message = REFUSALS[code]


@dataclass
class Chapter:
    idx: int
    href: str
    linear: bool
    title: Optional[str] = None
    text: str = ''
    digest: str = hashlib.sha256(b'').hexdigest()
    blocks: list = field(default_factory=list)       # [(block_idx, start, text)]
    tree: Optional[dict] = None                      # None: unavailable (see warnings)
    parts: list = field(default_factory=list)
    anchors: dict = field(default_factory=dict)
    heading: Optional[str] = None
    doc_title: Optional[str] = None
    first_image: Optional[str] = None
    start_char: int = 0
    doc_lang: Optional[str] = None
    contents: bool = False                           # a contents page (its links are its text; not where reading starts)
    heads: list = field(default_factory=list)        # [(block_idx, level, label)]: the chapter's headings, in order


@dataclass
class Book:
    identifier: Optional[str]
    title: str
    authors: list
    language: Optional[str]
    direction: str
    epub_version: Optional[str]
    chapters: list
    toc: list                                        # [(ord, depth, label, spine_idx, block_idx)]
    cover_sha: Optional[str]
    images: dict                                     # sha -> (media_type, bytes length, role)
    warnings: list
    text_chars: int
    title_source: str = 'package'                    # package | toc | file | heading | none


# --- small helpers -------------------------------------------------------------------------------
_CONTROL = re.compile('[\x00-\x08\x0b\x0e-\x1f\x7f\u00ad\ufeff]')
_WS = re.compile('[ \t\n\r\f]+')
_LANG = re.compile(r'[A-Za-z]{1,8}(-[A-Za-z0-9]{1,8}){0,6}')
_TOKEN = re.compile(r'[a-z][a-z0-9:_-]{0,40}')
_RTL = {'ar', 'he', 'iw', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv', 'ckb', 'syr', 'arc'}
# Values generators write where they have no language (one converter writes lang="None" on every page).
_NO_LANG = {'none', 'null', 'nil', 'und', 'undefined', 'zxx', 'mul', 'x-none', 'unknown'}


def _lang(value: Any) -> Optional[str]:
    """A language tag worth keeping, or None."""
    value = value.strip() if isinstance(value, str) else ''
    return value if value and _LANG.fullmatch(value) and value.lower() not in _NO_LANG else None


def _plain(value: Any, limit: int = 500) -> str:
    """Attribute or label text: no control characters, whitespace collapsed, bounded."""
    if not isinstance(value, str):
        return ''
    return _WS.sub(' ', _CONTROL.sub('', value)).strip()[:limit]


def _local(name: str) -> str:
    return name.rsplit('}', 1)[-1].rsplit(':', 1)[-1].lower()


def _attr(el, name: str) -> Optional[str]:
    for key, value in el.attrib.items():
        if _local(key) == name:
            return value
    return None


def _children(el, name: str) -> list:
    return [c for c in list(el) if isinstance(c.tag, str) and _local(c.tag) == name]


def _text(el) -> str:
    return ''.join(el.itertext()) if el is not None else ''


def _resolve(base_dir: str, href: str) -> Optional[str]:
    """A zip path for `href` relative to `base_dir`, or None when it would leave the book."""
    path = posixpath.normpath(posixpath.join(base_dir, unquote(href))) if href else ''
    if not path or path == '.' or path.startswith('../') or path == '..' or path.startswith('/'):
        return None
    return path


def _unsafe_name(name: str) -> bool:
    if not name or '\x00' in name or name.startswith(('/', '\\')) or re.match(r'^[A-Za-z]:', name):
        return True
    return any(part == '..' for part in name.replace('\\', '/').split('/'))


def sniff(head: bytes) -> Optional[str]:
    """A refusal code for a file that is plainly not an EPUB, from its first bytes."""
    if head.startswith(b'%PDF'):
        return 'pdf_file'
    if head[60:68] in (b'BOOKMOBI', b'TEXtREAd') or head.startswith((b'CONT', b'\xeaDRMION\xee', b'TPZ')):
        return 'kindle_format'
    if not head.startswith(b'PK\x03\x04'):
        return 'not_epub'
    return None


class _Zip:
    """Members by name, read into memory under a cap. Checked as a whole before any member is read."""

    def __init__(self, path):
        try:
            self.zf = zipfile.ZipFile(path)
            infos = self.zf.infolist()
        except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, ValueError, EOFError):
            raise Refusal('not_epub')
        if len(infos) > LIMITS['entries']:
            raise Refusal('too_many_entries')
        seen = set()
        for info in infos:
            if _unsafe_name(info.orig_filename) or _unsafe_name(info.filename) or info.filename in seen:
                raise Refusal('unsafe_path')
            seen.add(info.filename)
        if any(info.flag_bits & 0x1 for info in infos):
            raise Refusal('encrypted_entry')
        total = sum(info.file_size for info in infos)
        packed = sum(info.compress_size for info in infos)
        if total > LIMITS['unpackedBytes']:
            raise Refusal('unpacked_too_large')
        for info in infos:
            if info.file_size >= _RATIO_FLOOR and info.file_size > LIMITS['ratio'] * max(info.compress_size, 1):
                raise Refusal('compression_ratio')
        if total >= _RATIO_FLOOR and total > LIMITS['ratio'] * max(packed, 1):
            raise Refusal('compression_ratio')
        self.infos = {info.filename: info for info in infos if not info.is_dir()}
        self.lower = {}
        for name in self.infos:
            self.lower.setdefault(name.lower(), name)

    def name(self, path: Optional[str]) -> Optional[str]:
        if not path:
            return None
        if path in self.infos:
            return path
        return self.lower.get(path.lower())

    def has(self, path: str) -> bool:
        return self.name(path) is not None

    def read(self, path: str, cap: int) -> Optional[bytes]:
        """The member's bytes, or None when it is missing or larger than `cap`. Never more than declared."""
        name = self.name(path)
        if name is None:
            return None
        info = self.infos[name]
        if info.file_size > cap:
            raise OverflowError(name)
        with self.zf.open(info) as handle:
            data = handle.read(cap + 1)
        if len(data) > cap:
            raise OverflowError(name)
        return data

    def close(self):
        self.zf.close()


def _xml(data: Optional[bytes]):
    if data is None:
        raise ValueError('missing')
    return SafeET.fromstring(data)   # entities and external references are refused by defusedxml


def _decode(data: bytes) -> str:
    if data.startswith(codecs.BOM_UTF8):
        return data[3:].decode('utf-8', 'replace')
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return data.decode('utf-16', 'replace')
    head = data[:1024]
    found = re.match(rb'^\s*<\?xml[^>]*encoding=["\']([A-Za-z0-9._-]{1,40})', head) or re.search(rb'<meta[^>]+charset=["\']?([A-Za-z0-9._-]{1,40})', head, re.IGNORECASE)
    encoding = 'utf-8'
    if found:
        try:
            encoding = codecs.lookup(found.group(1).decode('ascii')).name
        except LookupError:
            encoding = 'utf-8'
    return data.decode(encoding, 'replace')


# --- phase 1: a small raw tree from html.parser -----------------------------------------------------
class _El:
    __slots__ = ('attrs', 'kids', 'st', 'tag')

    def __init__(self, tag: str, attrs: dict):
        self.tag, self.attrs, self.kids, self.st = tag, attrs, [], None


_VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'keygen'}
# Dropped with everything inside them. `head` goes too (its <title> is kept aside as a title fallback).
_DROP = {'script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'applet', 'audio', 'video', 'canvas',
         'form', 'input', 'button', 'select', 'textarea', 'option', 'optgroup', 'datalist', 'output', 'keygen', 'head',
         'meta', 'link', 'base', 'frameset', 'frame', 'noframes', 'param', 'source', 'track', 'map', 'area', 'dialog',
         'portal', 'slot', 'rp', 'case', 'title', 'colgroup', 'col'}
_MAX_DEPTH = 120
_CLOSES_P = {'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'dl', 'table', 'blockquote', 'pre', 'figure',
             'section', 'article', 'aside', 'header', 'footer', 'hr', 'nav', 'address', 'main'}


class _RawParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = _El('#root', {})
        self.stack = [self.root]
        self.skip: Optional[list] = None      # [tag, depth, kind, collected]
        self.title: list = []
        self.in_title = False
        self.sheets: list = []                # ('link', href) or ('style', css text), in document order
        self.style_text: Optional[list] = None   # inside a <style> element: its text so far

    @staticmethod
    def _screen(found: dict) -> bool:
        media = (found.get('media') or '').strip().lower()
        return not media or all(w in ('screen', 'all', 'only') for w in re.split(r'[\s,]+', media) if w)

    def _sheet_start(self, tag: str, found: dict):
        if tag == 'link' and 'stylesheet' in (found.get('rel') or '').lower().split() and 'alternate' not in (found.get('rel') or '').lower() \
                and self._screen(found) and found.get('href') and len(self.sheets) < 32:
            self.sheets.append(('link', found['href']))
        elif tag == 'style' and self._screen(found) and self.style_text is None:
            self.style_text = []

    def _top(self):
        return self.stack[-1]

    def _attrs(self, attrs) -> dict:
        out = {}
        for key, value in attrs:
            key = (key or '').lower()
            if key and key not in out:
                out[key] = value if isinstance(value, str) else ''
        return out

    def handle_starttag(self, raw_tag, attrs):
        tag = _local(raw_tag)
        if self.skip is not None:
            if tag == self.skip[0]:
                self.skip[1] += 1
            if self.skip[0] == 'head' and tag == 'title':
                self.in_title = True
            if self.skip[0] == 'head' and tag in ('link', 'style'):
                self._sheet_start(tag, self._attrs(attrs))
            if self.skip[2] == 'svg' and tag == 'image':
                found = self._attrs(attrs)
                href = found.get('xlink:href') or found.get('href')
                if href:
                    self.skip[3].append(href)
            return
        found = self._attrs(attrs)
        if tag in ('svg', 'math'):
            self.skip = [tag, 1, tag, [] if tag == 'svg' else [found.get('alttext') or '']]
            return
        if tag in _DROP:
            if tag in ('link', 'style'):
                self._sheet_start(tag, found)
            if tag not in _VOID:
                self.skip = [tag, 1, 'drop', []]
            return
        top = self._top()
        if tag in _CLOSES_P and top.tag == 'p':
            self.stack.pop()
        elif tag in ('li', 'dt', 'dd', 'tr', 'td', 'th'):
            self._close_open(tag)
        el = _El(tag, found)
        self._top().kids.append(el)
        if tag not in _VOID and len(self.stack) < _MAX_DEPTH:
            self.stack.append(el)

    def _close_open(self, tag: str):
        """An open <li> (or row, cell, term) closes when its sibling starts, as in HTML."""
        stop = {'li': {'ul', 'ol'}, 'dt': {'dl'}, 'dd': {'dl'}, 'tr': {'table', 'tbody', 'thead', 'tfoot'}, 'td': {'tr'}, 'th': {'tr'}}[tag]
        same = {'li': {'li'}, 'dt': {'dt', 'dd'}, 'dd': {'dt', 'dd'}, 'tr': {'tr'}, 'td': {'td', 'th'}, 'th': {'td', 'th'}}[tag]
        for i in range(len(self.stack) - 1, 0, -1):
            name = self.stack[i].tag
            if name in stop:
                return
            if name in same:
                del self.stack[i:]
                return

    def handle_endtag(self, raw_tag):
        tag = _local(raw_tag)
        if tag == 'style' and self.style_text is not None:
            if len(self.sheets) < 32:
                self.sheets.append(('style', ''.join(self.style_text)))
            self.style_text = None
        if self.skip is not None:
            if tag == 'title':
                self.in_title = False
            if tag == self.skip[0]:
                self.skip[1] -= 1
                if self.skip[1] == 0:
                    self._end_skip()
            return
        if tag in _VOID:
            return
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def _end_skip(self):
        _, _, kind, collected = self.skip
        self.skip = None
        if kind == 'svg':
            # An SVG image file stays an image; inline SVG markup never does.
            for href in collected:
                self._top().kids.append(_El('img', {'src': href, 'alt': ''}))
        elif kind == 'math':
            # MathML is dropped as markup; its alternative text (or, failing that, its characters) is kept.
            alt = collected[0].strip() or ' '.join(t.strip() for t in collected[1:] if t.strip())
            if alt.strip():
                span = _El('span', {'epub:type': 'math'})
                span.kids.append(alt)
                self._top().kids.append(span)

    def handle_data(self, data):
        if self.style_text is not None:
            if sum(len(t) for t in self.style_text) < style.SHEET_BYTES:
                self.style_text.append(data)
            return
        if self.skip is not None:
            if self.skip[2] == 'math':
                self.skip[3].append(data)
            elif self.in_title and self.skip[0] == 'head':
                self.title.append(data)
            return
        self._top().kids.append(data)

    def unknown_decl(self, data):
        if data.upper().startswith('CDATA[') and self.skip is None:
            self._top().kids.append(data[6:])


def _raw(text: str, sheets: Optional[list] = None):
    """(root, document title). With `sheets` (a list), the chapter's stylesheet references are appended to it."""
    parser = _RawParser()
    parser.feed(text)
    parser.close()
    if sheets is not None:
        sheets.extend(parser.sheets)
    return parser.root, _plain(''.join(parser.title), 300) or None


# --- phase 2: the allowlisted block tree ------------------------------------------------------------
_HEADINGS = {'h1': 1, 'h2': 2, 'h3': 3, 'h4': 4, 'h5': 5, 'h6': 6}
_LEAF = {'p': 'p', 'dt': 'p', 'dd': 'p', 'pre': 'pre', 'listing': 'pre', 'plaintext': 'pre', 'xmp': 'pre', **{h: 'h' for h in _HEADINGS}}
_CONTAINER = {'blockquote': 'quote', 'ul': 'list', 'ol': 'list', 'li': 'li', 'table': 'table', 'tr': 'tr', 'td': 'td',
              'th': 'td', 'figure': 'figure', 'figcaption': 'caption', 'caption': 'caption'}
_UNWRAP_BLOCK = {'#root', 'html', 'body', 'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'hgroup',
                 'address', 'center', 'dl', 'details', 'summary', 'fieldset', 'legend', 'thead', 'tbody', 'tfoot', 'menu',
                 'dir', 'switch', 'default', 'search', 'blockcode'}
_MARKS = {'em': 'em', 'i': 'em', 'cite': 'em', 'dfn': 'em', 'var': 'em', 'strong': 'strong', 'b': 'strong',
          'sup': 'sup', 'sub': 'sub', 'code': 'code', 'kbd': 'code', 'samp': 'code', 'tt': 'code'}
_NOTE_TYPES = {'footnote', 'endnote', 'rearnote', 'note', 'footnotes', 'endnotes', 'rearnotes'}
_ALIGN = re.compile(r'text-align\s*:\s*(left|right|center|justify|start|end)', re.IGNORECASE)
# A heading a book marks with something other than h1-h6, read only from its markup (never guessed from the text):
# role="heading" (aria-level), an EPUB title semantic, or a class name that says so. Short text only.
_HEADING_TYPES = {'title': 1, 'fulltitle': 1, 'subtitle': 2, 'bridgehead': 3}
_HEADING_CLASSES = {'title': 1, 'chapter-title': 1, 'chaptertitle': 1, 'chapter-head': 1, 'chapterhead': 1, 'chapter-heading': 1,
                    'ct': 1, 'part-title': 1, 'parttitle': 1, 'section-title': 2, 'sectiontitle': 2, 'section-head': 2, 'heading': 2,
                    'subtitle': 2, 'h1': 1, 'h2': 2, 'h3': 3, 'h4': 4, 'h5': 5, 'h6': 6,
                    # Bible EPUBs (eBible.org and similar) mark a book's title and each chapter's number this way.
                    'mt': 1, 'mt1': 1, 'chapterlabel': 2, 'chapter-label': 2, 'psalmlabel': 2, 'chapter-number': 2,
                    'chapternumber': 2, 'chapter-num': 2}
_HEADING_CHARS = 160
# Footnote markers and note blocks that are not marked with epub:type / role but say so in a class name.
_NOTEREF_CLASSES = {'noteref', 'note-ref', 'footnote-ref', 'footnoteref', 'footnote-reference', 'fnref', 'fn-ref', 'endnote-ref',
                    'endnoteref', 'footnote-link', 'fnlink'}
_NOTE_CLASSES = {'footnote': 'footnote', 'footnotes': 'footnotes', 'endnote': 'endnote', 'endnotes': 'endnotes'}
_MARKER = re.compile(r'[\[(]?(\d{1,3}|[a-z]|[ivxlc]{1,6}|[*†‡§¶‖#]{1,3})[\])]?\.?', re.IGNORECASE)
_BACKLINK_CLASSES = {'footnote-back', 'footnote-backref', 'fn-back', 'backlink'}


def _classes(attrs: dict) -> set:
    return {token.lower() for token in (attrs.get('class') or '').split()[:12]}


def _heading_level(attrs: dict) -> Optional[int]:
    if (attrs.get('role') or '').strip().lower() == 'heading':
        level = (attrs.get('aria-level') or '').strip()
        return min(6, max(1, int(level))) if level.isdigit() else 2
    for token in _roles(attrs):
        if token in _HEADING_TYPES:
            return _HEADING_TYPES[token]
    for token in _classes(attrs):
        if token in _HEADING_CLASSES:
            return _HEADING_CLASSES[token]
    return None


def _note_role(attrs: dict) -> Optional[str]:
    """The role of a footnote or endnote block: from epub:type / role, else from a class that names it."""
    found = set(_roles(attrs)) & _NOTE_TYPES
    if found:
        return None          # already carried by _common
    for token in _classes(attrs):
        if token in _NOTE_CLASSES:
            return _NOTE_CLASSES[token]
    return None


def _backlink(attrs: dict) -> bool:
    return 'backlink' in _roles(attrs) or bool(_BACKLINK_CLASSES & _classes(attrs))


def _roles(attrs: dict) -> list:
    tokens = (attrs.get('epub:type') or '').split() + [t.replace('doc-', '', 1) for t in (attrs.get('role') or '').split() if t.startswith('doc-')]
    out = []
    for token in tokens:
        token = token.lower()
        if _TOKEN.fullmatch(token) and token not in out:
            out.append(token)
    return out[:4]


def _common(attrs: dict, block: bool) -> dict:
    out = {}
    lang = _lang(attrs.get('xml:lang') or attrs.get('lang'))
    if lang:
        out['lang'] = lang
    direction = (attrs.get('dir') or '').lower()
    if direction in ('ltr', 'rtl'):
        out['dir'] = direction
    roles = _roles(attrs)
    if roles:
        out['role'] = ' '.join(roles)
    if block:
        found = _ALIGN.search(attrs.get('style') or '')
        align = (found.group(1) if found else attrs.get('align') or '').lower()
        if align in ('left', 'right', 'center', 'justify', 'start', 'end'):
            out['align'] = align
    return out


def _flat(nodes: list) -> str:
    out = []
    for node in nodes:
        if isinstance(node, str):
            out.append(node)
        elif node['t'] == 'br':
            out.append('\n')
        elif 'c' in node:
            out.append(_flat(node['c']))
    return ''.join(out)


def _collapse(nodes: list) -> list:
    """HTML whitespace rules applied once, here, so the strings are exactly the text a reader selects."""
    state = {'space': True}

    def walk(items):
        out = []
        for node in items:
            if isinstance(node, str):
                text = _WS.sub(' ', node)
                if state['space'] and text.startswith(' '):
                    text = text[1:]
                if text:
                    state['space'] = text.endswith(' ')
                    if out and isinstance(out[-1], str):
                        out[-1] += text
                    else:
                        out.append(text)
            elif node['t'] == 'br':
                state['space'] = True
                out.append(node)
            elif node['t'] in ('img', 'nref'):
                state['space'] = False
                out.append(node)
            else:
                node['c'] = walk(node['c'])
                if node['c']:
                    out.append(node)
        return out

    result = walk(nodes)
    _trim_end(result)
    return result


def _trim_end(items: list) -> bool:
    """Drop trailing spaces and line breaks. True when something that is not space was reached."""
    while items:
        last = items[-1]
        if isinstance(last, str):
            stripped = last.rstrip(' ')
            if stripped:
                items[-1] = stripped
                return True
            items.pop()
        elif last['t'] == 'br':
            items.pop()
        elif last['t'] in ('img', 'nref'):
            return True
        else:
            done = _trim_end(last['c'])
            if not last['c']:
                items.pop()
            if done:
                return True
    return False


# Inline numbers (verse and line numbers) and small capitals named by a class, read when the book's CSS says nothing.
_NUMBER_CLASSES = {'verse', 'versenum', 'verse-num', 'verse-number', 'versenumber', 'verseno', 'verse_num', 'v', 'vn',
                   'chapter-verse', 'linenum', 'line-num', 'line-number', 'lineno'}
_CAPS_CLASSES = {'sc', 'smallcaps', 'small-caps', 'smcap', 'smcaps', 'small-cap', 'smallcap'}
_BLANK = re.compile(r'[\s\u00a0\u2000-\u200b\u202f\u205f\u3000\ufeff]*')
_NUMERAL = re.compile(r'(\d{1,4}|[ivxlcdm]{1,8})[.:]?', re.IGNORECASE)
_SEPARATORS = re.compile(r'[\s\u00a0|\u00b7\u2022\u2219/\\,;:()\[\]<>\u00ab\u00bb\u2039\u203a\u2190-\u2193\u21a9\u21e6\u21e8^*.\u2013\u2014-]*')
_SPACE_EM = 1.4          # a top or bottom margin at least this large (in em) is "space before / after"
_DROP_CHARS = 6          # a drop label (a chapter number, a first letter) is at most this long


def _level(em: float) -> int:
    """A block indent of `em` as one of four steps."""
    return 0 if em < 0.5 else 1 if em < 1.5 else 2 if em < 3 else 3


def _fx(node: dict, tokens) -> dict:
    """Add hint tokens to a node's `fx` (sorted, space separated)."""
    tokens = set(tokens)
    if tokens:
        node['fx'] = ' '.join(sorted(tokens | set((node.get('fx') or '').split())))
    return node


@dataclass
class BookContext:
    """What cleaning one chapter knows about the rest of the book."""
    cache: Any = None                          # epub_style.SheetCache: the book's stylesheet files, parsed once
    toc: frozenset = frozenset()               # (path, fragment) the contents points at ('' for a document's start)
    contents: frozenset = frozenset()          # documents that are contents pages (the nav document)
    direction: str = 'ltr'
    lang: Optional[str] = None
    keep_nav: bool = False                     # a contents page: its links are its text


class _Cleaner:
    def __init__(self, href: str, spine_hrefs: set, image: Callable[[str], Optional[dict]], styler=None, context: Optional[BookContext] = None):
        self.href, self.dir, self.spine_hrefs, self.image = href, posixpath.dirname(href), spine_hrefs, image
        self.styler, self.ctx = styler, context
        self.rtl = bool(context and context.direction == 'rtl')
        self.count, self.offset = 0, 0
        self.leaves: list = []
        self.anchors: dict = {}
        self.heading: Optional[str] = None
        self.first_image: Optional[str] = None
        self.heading_ids: set = set()
        self.dropped = 0         # navigation blocks left out of the text
        self._blockish: dict = {}
        self._boxed = 0          # inside a list, table or figure: no heading is made from a class name there
        self._pending: set = set()   # hints for the next block made (space after a spacer paragraph, a page break)

    # classification
    def _kind(self, el) -> str:
        if el.tag in _LEAF:
            return 'leaf'
        if el.tag in _CONTAINER:
            return 'container'
        if el.tag == 'hr':
            return 'hr'
        if el.tag in _UNWRAP_BLOCK:
            return 'unwrap'
        if el.st is not None and el.st.display in ('block', 'list-item', 'flex', 'grid', 'flow-root', 'table'):
            return 'unwrap'        # an inline element the book's CSS lays out as a block (a line of verse)
        return 'inline'

    def _has_block(self, el) -> bool:
        key = id(el)
        if key not in self._blockish:
            self._blockish[key] = any(not isinstance(k, str) and (self._kind(k) != 'inline' or self._has_block(k)) for k in el.kids)
        return self._blockish[key]

    def _anchor(self, el):
        name = el.attrs.get('id') or (el.attrs.get('name') if el.tag == 'a' else None)
        if name:
            name = _CONTROL.sub('', name)[:200]
            if name and name not in self.anchors:
                self.anchors[name] = self.count

    def link(self, href: str) -> Optional[dict]:
        href = (href or '').strip()
        if not href or _CONTROL.search(href) or len(href) > 2048:
            return None
        try:
            parts = urlsplit(href)
        except ValueError:
            return None
        scheme = parts.scheme.lower()
        if scheme in ('http', 'https'):
            if parts.netloc and not re.search(r'\s', href):
                return {'url': href}
            return None
        if scheme or parts.netloc:
            return None       # javascript:, data:, mailto:, file:, //host ... never kept
        target = self.href if not parts.path else _resolve(self.dir, parts.path)
        if target is None or target not in self.spine_hrefs:
            return None
        out = {'spine': target}
        fragment = _CONTROL.sub('', unquote(parts.fragment))[:200]
        if fragment:
            out['id'] = fragment
        return out

    # navigation the file repeats inside its text (CONTRACT 7.3: "Navigation in the text")
    def _target(self, href: str) -> Optional[tuple]:
        """(path, fragment) of a link inside this book, or None (external, unsafe, not a document of the book)."""
        href = (href or '').strip()
        if not href or _CONTROL.search(href) or len(href) > 2048:
            return None
        try:
            parts = urlsplit(href)
        except ValueError:
            return None
        if parts.scheme or parts.netloc:
            return None
        path = self.href if not parts.path else _resolve(self.dir, parts.path)
        if path is None or (path not in self.spine_hrefs and path not in self.ctx.contents):
            return None
        return path, _CONTROL.sub('', unquote(parts.fragment))[:200]

    def _only_links(self, el, links: list, depth: int = 0) -> bool:
        """True when `el` holds links and nothing else but whitespace and separators (|, ·, arrows, brackets)."""
        if depth > 8:
            return False
        for kid in el.kids:
            if isinstance(kid, str):
                if not _SEPARATORS.fullmatch(kid):
                    return False
            elif kid.tag == 'a' and kid.attrs.get('href'):
                links.append(kid)
            elif kid.tag == 'br' or (kid.tag in ('span', 'b', 'strong', 'em', 'i', 'small', 'big', 'sup', 'p', 'div', 'font')
                                     and self._only_links(kid, links, depth + 1)):
                continue
            else:
                return False
        return True

    def _navigation(self, el) -> bool:
        """A block that only repeats the book's navigation: a <nav>, or a list (or a line) made only of links inside the
        book, each pointing at a contents page, a document's start, an entry of the contents, or a heading of this
        chapter; or at least three links whose texts are bare numbers (a chapter-number menu). An external link, or
        any word outside the links, keeps the block."""
        if self.ctx is None or self.ctx.keep_nav:
            return False
        if el.tag == 'nav':
            self.dropped += 1
            return True
        if el.tag in ('ul', 'ol', 'menu'):
            items = [k for k in el.kids if not isinstance(k, str)]
            if not items or any(k.tag != 'li' for k in items) or any(isinstance(k, str) and not _SEPARATORS.fullmatch(k) for k in el.kids):
                return False
        elif el.tag in ('p', 'div') and not self._has_block(el):
            items = [el]
        else:
            return False
        links = []
        for item in items:
            found: list = []
            if not self._only_links(item, found) or not found:
                return False
            links.extend(found)
        targets = [self._target(a.attrs.get('href')) for a in links]
        if any(t is None for t in targets):
            return False
        def placed(target):
            path, fragment = target
            return (not fragment or path in self.ctx.contents or (path, fragment) in self.ctx.toc
                    or (path == self.href and fragment in self.heading_ids))
        numbers = len(links) >= 3 and all(_NUMERAL.fullmatch(_WS.sub('', _raw_text(a))) for a in links)
        if numbers or all(placed(t) for t in targets):
            self.dropped += 1
            return True
        return False

    def scan_heading_ids(self, root):
        """Ids that sit on a heading (an h1-h6, a heading named by role or class, a heading by its CSS), or on an
        element whose first child is one: the places an in-chapter menu points at."""
        stack = [root]
        while stack:
            el = stack.pop()
            for kid in el.kids:
                if isinstance(kid, str):
                    continue
                stack.append(kid)
                ident = kid.attrs.get('id')
                if not ident:
                    continue
                first = next((k for k in kid.kids if not isinstance(k, str)), None)
                if self._headingish(kid) or (first is not None and self._headingish(first)):
                    self.heading_ids.add(ident)

    def _headingish(self, el) -> bool:
        return el.tag in _HEADINGS or _heading_level(el.attrs) is not None or self._css_level(el) is not None

    def _css_level(self, el) -> Optional[int]:
        """A heading's level when the book's CSS sets this block clearly larger than the text and bold (or much
        larger), and does not float it (a floated label is a drop label)."""
        st = el.st
        if st is None or self.styler is None or st.float or st.up:
            return None
        rel = st.size / (self.styler.body_px or 16.0)
        if rel >= 1.15 and (st.bold or rel >= 1.3):
            return self.styler.heading_level(rel)
        return None

    def _take(self) -> set:
        out, self._pending = self._pending, set()
        if not self.count:
            out.discard('sb')       # no space above the first thing in a chapter
            out.discard('pb')
        return out

    def _box(self, node: dict, el) -> dict:
        """An element's own space before and after and its page breaks, from its CSS, onto the block it made."""
        st = el.st
        if st is None:
            return node
        tokens = set()
        inside = _first_leaf([node]) > 0          # not the chapter's first block
        if st.break_before and inside:
            tokens.add('pb')
        if st.top >= _SPACE_EM and inside:
            tokens.add('sb')
        if st.bottom >= _SPACE_EM:
            tokens.add('sa')
        if st.break_after:
            self._pending.add('pb')
        return _fx(node, tokens)

    # blocks
    def blocks(self, kids: list, owner=None, base: float = 0.0) -> list:
        """Blocks from raw children. `owner` is the element whose inline runs become paragraphs here (its CSS gives
        their hints); `base` the block indent (em) its unwrapped ancestors add."""
        out, run = [], []
        for kid in kids:
            if isinstance(kid, str):
                run.append(kid)
                continue
            kind = self._kind(kid)
            # A heading the book marks by role or class (a <p>, a <div> or a <span> standing as a block).
            level = self._promoted(kid, kind)
            if kind == 'inline' and not self._has_block(kid) and level is None:
                run.append(kid)
                continue
            self._flush(run, out, owner, base)
            run = []
            if self._navigation(kid):
                continue
            self._anchor(kid)
            start = len(out)
            if level is not None:
                leaf = self._make_leaf('h', kid.kids, {'l': level, **_common(kid.attrs, True)}, pre=False, owner=kid, base=base)
                if leaf:
                    out.append(leaf)
            elif kind == 'hr':
                self._take()
                out.append({'t': 'hr'})
            elif kind == 'leaf' and not self._has_block(kid):
                leaf = self._leaf(kid, base)
                if leaf:
                    out.append(leaf)
            elif kind == 'container':
                node = self._container(kid)
                if node:
                    out.append(node)
            elif kid.tag in ('aside', 'div', 'section') and (set(_roles(kid.attrs)) & _NOTE_TYPES or _note_role(kid.attrs)):
                pending = self._take()
                children = self.blocks(kid.kids)
                if children and _has_leaf(children):
                    extra = _note_role(kid.attrs)
                    common = _common(kid.attrs, True)
                    if extra:
                        common['role'] = ' '.join([*(common.get('role') or '').split(), extra][:4])
                    out.append(_fx({'t': 'note', **common, 'c': children}, pending))
            else:
                # The page's own margins (html, body) are not an indent of the text.
                inner = base + (kid.st.start if kid.st is not None and kid.tag not in ('html', 'body') else 0.0)
                made = self.blocks(kid.kids, kid, inner)
                if made and kid.st is not None:
                    st = kid.st
                    if st.break_before and _first_leaf(made) > 0:
                        _fx(made[0], {'pb'})
                    if st.top >= _SPACE_EM and _first_leaf(made) > 0:
                        _fx(made[0], {'sb'})
                    if st.bottom >= _SPACE_EM:
                        _fx(made[-1], {'sa'})
                if kid.st is not None and kid.st.break_after:
                    self._pending.add('pb')
                out.extend(made)
            if kind in ('leaf', 'container') or level is not None:
                for node in out[start:start + 1]:
                    self._box(node, kid)
        self._flush(run, out, owner, base)
        return out

    def _promoted(self, el, kind: str) -> Optional[int]:
        """The level of a heading that is not an h1-h6 element, when its markup or its CSS names it as one; else None."""
        if self._boxed or el.tag not in ('p', 'div', 'span', 'header', 'hgroup') or (kind == 'leaf' and el.tag != 'p'):
            return None
        if self._has_block(el):
            return None
        level = _heading_level(el.attrs)
        if level is None:
            level = self._css_level(el)
        if level is None:
            return None
        text = _WS.sub(' ', _raw_text(el)).strip()
        return level if text and len(text) <= _HEADING_CHARS else None

    def _flush(self, run: list, out: list, owner=None, base: float = 0.0):
        if not run:
            return
        if all(isinstance(k, str) and not k.strip(' \t\n\r\f') for k in run):
            return
        leaf = self._make_leaf('p', run, {}, pre=False, owner=owner, base=base, own=False)
        if leaf:
            out.append(leaf)

    def _leaf(self, el, base: float = 0.0) -> Optional[dict]:
        kind = _LEAF[el.tag]
        extra = {'l': _HEADINGS[el.tag]} if kind == 'h' else {}
        return self._make_leaf(kind, el.kids, {**extra, **_common(el.attrs, True)}, pre=kind == 'pre', owner=el, base=base)

    def _make_leaf(self, kind: str, kids: list, attrs: dict, pre: bool, owner=None, base: float = 0.0, own: bool = True) -> Optional[dict]:
        index = self.count
        inline = self.inlines(kids, pre, pst=owner.st if owner is not None else None)
        if pre:
            if inline and isinstance(inline[0], str) and inline[0].startswith('\n'):
                inline[0] = inline[0][1:]
                if not inline[0]:
                    inline.pop(0)
            _drop_empty(inline)
        else:
            inline = _collapse(inline)
        if not inline:
            if own and owner is not None and owner.tag in ('p', 'div') and _raw_text(owner):
                self._pending.add('sb')          # an empty paragraph the book uses as a gap
            return None
        text = _flat(inline)
        if not pre and not _BLANK.sub('', text) and not _has_object(inline):
            self._pending.add('sb')              # a paragraph of no-break spaces: a gap between paragraphs, not text
            return None
        if kind == 'h' and self.heading is None and text.strip():
            self.heading = _plain(text, 300)
        tokens = self._take() | self._leaf_fx(kind, owner, base, own, text, attrs)
        self.count += 1
        node = {'t': kind, **attrs, 'i': index, 'o': self.offset, 'c': inline}
        _fx(node, tokens)
        self.leaves.append((index, self.offset, text))
        self.offset += len(text) + 1
        return node

    def _leaf_fx(self, kind: str, owner, base: float, own: bool, text: str, attrs: dict) -> set:
        """A paragraph's hints from its CSS: indents, weight, italic, small capitals, smaller text, a drop cap or label."""
        st = owner.st if owner is not None else None
        if st is None or self.styler is None:
            return set()
        tokens = set()
        if 'align' not in attrs and st.align in ('center', 'right', 'end') and not (self.rtl and st.align == 'right'):
            attrs['align'] = st.align
        if st.drop_cap:
            tokens.add('dc')
        if st.line_caps:
            tokens.add('flsc')
        if kind == 'h':
            return tokens
        rel = st.size / (self.styler.body_px or 16.0)
        if st.bold:
            tokens.add('b')
        if st.italic:
            tokens.add('it')
        if st.caps:
            tokens.add('sc')
        if rel <= 0.86:
            tokens.add('sm')
        if own and st.float and len(text.strip()) <= _DROP_CHARS and (rel >= 1.15 or st.bold):
            tokens.add('drop')
        if kind == 'p' and not self._boxed:
            tokens |= self._indent_fx(st, base + (st.start if own else 0.0), attrs.get('align'))
        return tokens

    def _indent_fx(self, st, margin: float, align: Optional[str]) -> set:
        """First-line indent (fi), none (ni) or hanging (hang), and the block indent step (in1-in3). Only where the
        book's CSS sets indents (some rule sets a text-indent); else the reader's own paragraph convention applies."""
        out = set()
        ti = st.indent
        if ti is None and not self.styler.indents:
            level = _level(margin)
            return {f'in{level}'} if level else out
        ti = ti or 0.0
        first = margin
        if ti < -0.2:
            out.add('hang')
            first = max(0.0, margin + ti)
        elif ti > 0.2 and align not in ('center', 'right', 'end'):
            out.add('fi')
        else:
            out.add('ni')
        level = _level(first)
        if level:
            out.add(f'in{level}')
        if 'ni' in out and max(st.top, st.bottom) >= 0.45 and not level:
            out.add('gap')        # paragraphs set apart by space instead of an indent (block paragraphs)
        return out

    def _container(self, el) -> Optional[dict]:
        kind = _CONTAINER[el.tag]
        node = {'t': kind, **_common(el.attrs, True)}
        pending = self._take()
        if kind == 'list':
            node['ord'] = el.tag == 'ol'
            start = (el.attrs.get('start') or '').strip()
            if node['ord'] and re.fullmatch(r'-?\d{1,6}', start):
                node['start'] = int(start)
        if kind == 'td':
            if el.tag == 'th':
                node['hd'] = True
            for key, short in (('colspan', 'cs'), ('rowspan', 'rs')):
                value = (el.attrs.get(key) or '').strip()
                if value.isdigit() and 1 < int(value) <= 100:
                    node[short] = int(value)
        self._boxed += 1
        try:
            node['c'] = self.blocks(el.kids)
        finally:
            self._boxed -= 1
        return _fx(node, pending) if node['c'] else None

    # inlines
    def _inline_fx(self, kid, pst, out: list) -> tuple:
        """(hint tokens, bold) an inline element gets from its CSS relative to its parent's, else from its class."""
        tokens, bold = set(), False
        st = kid.st
        if st is not None and pst is not None:
            smaller = st.size <= pst.size * 0.9
            if st.up == 'up' and smaller:
                tokens.add('rs')
            elif st.size <= pst.size * 0.85 and st.up is None:
                tokens.add('sm')
            if st.caps and not pst.caps:
                tokens.add('sc')
            if st.italic and not pst.italic and kid.tag not in _MARKS:
                tokens.add('it')
            if st.bold and not pst.bold and kid.tag not in ('strong', 'b'):
                bold = True
            if st.float and (st.size >= pst.size * 1.15 or bold) and not _flat(out).strip():
                text = _WS.sub('', _raw_text(kid))
                if 0 < len(text) <= _DROP_CHARS:
                    tokens.add('drop')
                    bold = False            # a drop label is set large, not bold
        classes = _classes(kid.attrs)
        if classes & _NUMBER_CLASSES and 'sm' not in tokens and _NUMERAL.fullmatch(_BLANK.sub('', _raw_text(kid)) or 'x'):
            tokens.add('rs')
        if classes & _CAPS_CLASSES:
            tokens.add('sc')
        if 'rs' in tokens:
            tokens.discard('sm')
        if 'sc' in tokens:
            letters = [c for c in _raw_text(kid) if c.isalpha()]
            if len(letters) >= 2 and all(c.isupper() for c in letters):
                tokens.discard('sc')
                tokens.add('sca')     # an abbreviation in capitals (AD, RNLI): all small capitals
        return tokens, bold

    def inlines(self, kids: list, pre: bool, sup: bool = False, pst=None) -> list:
        out = []
        for kid in kids:
            if isinstance(kid, str):
                text = _CONTROL.sub('', kid.replace('\r\n', '\n').replace('\r', '\n'))
                if text:
                    out.append(text)
                continue
            self._anchor(kid)
            tag = kid.tag
            if tag == 'br':
                out.append({'t': 'br'})
            elif tag == 'img':
                node = self._img(kid)
                if node:
                    out.append(node)
            elif tag == 'a':
                out.extend(self._a(kid, pre, sup, pst))
            else:
                tokens, bold = self._inline_fx(kid, pst, out)
                children = self.inlines(kid.kids, pre, sup or tag == 'sup', kid.st if kid.st is not None else pst)
                if bold and children:
                    children = [{'t': 'strong', 'c': children}]
                if tag in _MARKS:
                    solid = [c for c in children if not (isinstance(c, str) and not c.strip())]
                    if tag == 'sup' and len(solid) == 1 and isinstance(solid[0], dict) and solid[0]['t'] == 'nref':
                        out.append(solid[0])        # <sup><a>1</a></sup>: the marker is drawn raised anyway
                    elif children:
                        out.append(_fx({'t': _MARKS[tag], **_common(kid.attrs, False), 'c': children}, tokens))
                else:
                    attrs = _common(kid.attrs, False)
                    if (attrs or tokens) and children:
                        out.append(_fx({'t': 'span', **attrs, 'c': children}, tokens))
                    else:
                        out.extend(children)      # an unknown element is unwrapped: its children are kept
        return out

    def _a(self, el, pre: bool, sup: bool = False, pst=None) -> list:
        target = self.link(el.attrs.get('href') or '')
        if target and 'spine' in target and _backlink(el.attrs):
            return []       # a note's way back to its marker ("↩"): not part of the note's text
        roles = set(_roles(el.attrs))
        raised = el.st is not None and el.st.up == 'up'
        if target and 'spine' in target and (roles & {'noteref', 'annoref'} or self._marker(el, sup or raised)):
            # A footnote reference. Its marker is an attribute, so it never counts as text (CONTRACT 7.3).
            return [{'t': 'nref', 'to': target, 'x': _plain(_flat(self.inlines(el.kids, pre)), 16)}]
        children = self.inlines(el.kids, pre, sup, el.st if el.st is not None else pst)
        if target and children:
            return [{'t': 'a', 'href': target, **_common(el.attrs, False), 'c': children}]
        return children

    def _marker(self, el, sup: bool) -> bool:
        """An internal link that is a footnote marker by its markup: a short marker (1, 12, a, iv, *, †, [3]) that is
        raised (inside <sup>, or holding one, or raised by the CSS) or whose class names it as a note reference."""
        text = _WS.sub('', _raw_text(el))
        if not text or not _MARKER.fullmatch(text):
            return False
        raised = sup or any(not isinstance(k, str) and k.tag == 'sup' for k in el.kids)
        return raised or bool(_NOTEREF_CLASSES & _classes(el.attrs))

    def _img(self, el) -> Optional[dict]:
        src = el.attrs.get('src') or el.attrs.get('xlink:href') or ''
        parts = urlsplit(src.strip()) if src and not _CONTROL.search(src) else None
        if not parts or parts.scheme or parts.netloc or not parts.path:
            return None
        path = _resolve(self.dir, parts.path)
        found = self.image(path) if path else None
        if not found:
            return None
        if self.first_image is None:
            self.first_image = path
        node = {'t': 'img', 'src': found['sha']}
        alt = _plain(el.attrs.get('alt') or '', 500)
        if alt:
            node['alt'] = alt
        if found.get('w') and found.get('h'):
            node['w'], node['h'] = found['w'], found['h']
        return node


def _has_object(items: list) -> bool:
    for node in items:
        if isinstance(node, dict):
            if node['t'] in ('img', 'nref') or ('c' in node and _has_object(node['c'])):
                return True
    return False


def _has_leaf(blocks: list) -> bool:
    for node in blocks:
        if isinstance(node, dict) and ('i' in node or _has_leaf(node.get('c', []) if node.get('t') not in ('a', 'em', 'strong', 'sup', 'sub', 'code', 'span') else [])):
            return True
    return False


def _first_leaf(blocks: list) -> int:
    """The index of the first leaf in `blocks` (or a large number when there is none)."""
    for node in blocks:
        if isinstance(node, dict):
            if 'i' in node:
                return node['i']
            if node.get('t') not in ('a', 'em', 'strong', 'sup', 'sub', 'code', 'span'):
                found = _first_leaf(node.get('c', []))
                if found < 1 << 30:
                    return found
    return 1 << 30


def _raw_text(el, depth: int = 0) -> str:
    """The characters inside a raw element, for deciding what it is (bounded)."""
    if depth > 24:
        return ''
    out = []
    for kid in el.kids:
        out.append(kid if isinstance(kid, str) else _raw_text(kid, depth + 1))
        if sum(len(x) for x in out) > 4000:
            break
    return ''.join(out)


def _drop_empty(items: list):
    keep = []
    for node in items:
        if isinstance(node, str):
            if node:
                keep.append(node)
        elif 'c' in node:
            _drop_empty(node['c'])
            if node['c']:
                keep.append(node)
        else:
            keep.append(node)
    items[:] = keep


def _parts(blocks: list, leaves: list, heads: Optional[list] = None, contents: bool = False) -> list:
    """Top-level blocks in delivery parts of at most about `partBytes` of JSON, split only between blocks. Each part
    also lists the headings it holds (`heads`: [block, level, label]); the first says whether the chapter is a
    contents page (`contents`)."""
    lengths = {index: len(text) for index, _, text in leaves}
    parts, current, size = [], [], 0

    def leaf_range(node):
        found = []
        stack = [node]
        while stack:
            item = stack.pop()
            if isinstance(item, dict):
                if 'i' in item:
                    found.append((item['i'], item['o']))
                elif item.get('t') not in ('a', 'em', 'strong', 'sup', 'sub', 'code', 'span'):
                    stack.extend(item.get('c', []))
        return found

    def close(first, end):
        found = [pair for node in blocks[first:end] for pair in leaf_range(node)]
        if found:
            low, high = min(found), max(found)
            start, finish = low[1], high[1] + lengths[high[0]]
            parts.append({'first': first, 'end': end, 'firstBlock': low[0], 'blocks': high[0] - low[0] + 1, 'start': start, 'chars': finish - start})
        else:
            parts.append({'first': first, 'end': end, 'firstBlock': None, 'blocks': 0, 'start': None, 'chars': 0})

    first = 0
    for position, node in enumerate(blocks):
        weight = len(json.dumps(node, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
        if current and size + weight > LIMITS['partBytes']:
            close(first, position)
            first, current, size = position, [], 0
        current.append(node)
        size += weight
    if current or not parts:
        close(first, len(blocks))
    for part in parts:
        if heads and part['firstBlock'] is not None:
            low, high = part['firstBlock'], part['firstBlock'] + part['blocks']
            inside = [[i, level, label] for i, level, label in heads if low <= i < high]
            if inside:
                part['heads'] = inside
    if contents:
        parts[0]['contents'] = True
    return parts


def _sheets_for(refs: list, href: str, context: BookContext) -> list:
    """The parsed sheets a chapter uses, in document order: its linked files (and what they import), its <style>s."""
    out = []
    folder = posixpath.dirname(href)
    for kind, value in refs:
        if kind == 'link':
            path = style.resolve(folder, value)
            if path:
                out.extend(context.cache.file(path))
        else:
            sheet = style.parse_sheet(value)
            for imported in sheet.imports:
                path = style.resolve(folder, imported)
                if path:
                    out.extend(context.cache.file(path))
            out.append(sheet)
    return out


def clean_chapter(text: str, href: str, spine_hrefs: set, image: Callable[[str], Optional[dict]], context: Optional[BookContext] = None) -> tuple:
    """(tree, leaves, cleaner, anchors, document title) for one chapter's decoded XHTML. With a `context`, the book's
    CSS is read for its meaning (epub_style.py) and navigation the chapter repeats is left out; a chapter that is
    only navigation (a contents page) keeps it and is marked `cleaner.contents`."""
    refs: list = []
    root, doc_title = _raw(text, refs)
    html = next((k for k in root.kids if not isinstance(k, str) and k.tag == 'html'), None)
    doc_lang = _lang(html.attrs.get('xml:lang') or html.attrs.get('lang')) if html is not None else None
    styler = None
    if context is not None and context.cache is not None and context.cache.spent < style.BOOK_SECONDS:
        sheets = _sheets_for(refs, href, context)
        if sheets or '<' in text and 'style=' in text:      # the elements' own style attributes count without a sheet
            direction = (html.attrs.get('dir') or '').lower() if html is not None else ''
            styler = style.Styler(sheets, direction if direction in ('ltr', 'rtl') else context.direction, doc_lang or context.lang)
            began = time.monotonic()
            styler.apply(root)
            context.cache.spent += time.monotonic() - began
            if styler.timed_out:
                styler = None
    keep = bool(context and context.keep_nav)
    for attempt in (0, 1):
        ctx = context if context is None or not keep else BookContext(**{**context.__dict__, 'keep_nav': True})
        cleaner = _Cleaner(href, spine_hrefs, image, styler, ctx)
        cleaner.doc_lang = doc_lang
        if ctx is not None:
            cleaner.scan_heading_ids(root)
        blocks = cleaner.blocks(root.kids)
        # Only navigation was left (a contents page): clean it again keeping its links, as its text.
        if attempt == 0 and cleaner.dropped and not keep and sum(len(t.strip()) for _, _, t in cleaner.leaves) < 40:
            keep = True
            continue
        break
    cleaner.contents = keep
    last = max(cleaner.count - 1, 0)
    anchors = {k: min(v, last) for k, v in cleaner.anchors.items()} if cleaner.count else {}
    return {'v': SANITIZER, 'blocks': blocks}, cleaner.leaves, cleaner, anchors, doc_title


def compress_tree(tree: dict) -> bytes:
    return zlib.compress(json.dumps(tree, ensure_ascii=False, separators=(',', ':')).encode('utf-8'), 6)


def expand_tree(data: bytes) -> dict:
    return json.loads(zlib.decompress(data).decode('utf-8'))


# --- images ----------------------------------------------------------------------------------------
_PIL_TYPES = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'GIF': 'image/gif', 'WEBP': 'image/webp'}


def _is_svg(data: bytes) -> bool:
    head = data[:4096].lstrip().lower()
    return head.startswith((b'<?xml', b'<svg', b'<!--', b'<!doctype svg')) and b'<svg' in head


def display_image(data: bytes) -> tuple:
    """(bytes, media type, width, height) for showing, or (None, warning code). Never decodes an image over
    the pixel cap: its size is read from the header first."""
    if len(data) > LIMITS['imageBytes']:
        return None, 'image_too_large'
    if _is_svg(data):
        if len(data) > LIMITS['svgBytes']:
            return None, 'image_too_large'
        return (data, 'image/svg+xml', None, None), None
    from PIL import Image
    try:
        with Image.open(io.BytesIO(data)) as im:
            width, height = im.size
            if width < 1 or height < 1 or width * height > LIMITS['imagePixels']:
                return None, 'image_too_large'
            fmt = im.format
            edge = LIMITS['displayEdge']
            if fmt in _PIL_TYPES and max(width, height) <= edge:
                im.verify()
                return (data, _PIL_TYPES[fmt], width, height), None
            return _reencode(im, edge), None
    except Exception:
        return None, 'image_unreadable'


def _reencode(im, edge: int) -> tuple:
    from PIL import Image
    if getattr(im, 'n_frames', 1) > 1:
        im.seek(0)
    im.load()
    alpha = im.mode in ('RGBA', 'LA', 'PA') or (im.mode == 'P' and 'transparency' in im.info)
    work = im.convert('RGBA' if alpha else 'RGB')
    work.thumbnail((edge, edge), Image.LANCZOS)
    out = io.BytesIO()
    if alpha:
        work.save(out, format='PNG', optimize=True)
        return out.getvalue(), 'image/png', work.size[0], work.size[1]
    work.save(out, format='JPEG', quality=85, optimize=True)
    return out.getvalue(), 'image/jpeg', work.size[0], work.size[1]


def thumbnail(data: bytes) -> Optional[tuple]:
    """A small cover copy, (bytes, media type, width, height), or None (SVG covers have none)."""
    if len(data) > LIMITS['imageBytes'] or _is_svg(data):
        return None
    from PIL import Image
    try:
        with Image.open(io.BytesIO(data)) as im:
            if im.size[0] * im.size[1] > LIMITS['imagePixels']:
                return None
            return _reencode(im, LIMITS['thumbEdge'])
    except Exception:
        return None


# --- the package ------------------------------------------------------------------------------------
@dataclass
class _Package:
    opf: str
    version: Optional[str]
    identifier: Optional[str]
    title: str
    authors: list
    language: Optional[str]
    direction: str
    manifest: dict          # id -> (path, media_type, properties)
    spine: list             # [(path or None, media_type, linear, idref)]
    toc_id: Optional[str]
    cover_id: Optional[str]
    fixed: bool
    progression: Optional[str] = None     # the spine's page-progression-direction, when it gives one


def _package(zip_: _Zip) -> _Package:
    try:
        container = _xml(zip_.read('META-INF/container.xml', LIMITS['packageBytes']))
        rootfiles = [el for el in container.iter() if isinstance(el.tag, str) and _local(el.tag) == 'rootfile']
        chosen = next((el for el in rootfiles if (_attr(el, 'media-type') or '') == 'application/oebps-package+xml'), rootfiles[0] if rootfiles else None)
        opf_path = _resolve('', _attr(chosen, 'full-path') or '') if chosen is not None else None
        if not opf_path:
            raise ValueError('no rootfile')
        root = _xml(zip_.read(opf_path, LIMITS['packageBytes']))
    except Exception:
        raise Refusal('bad_package')
    if _local(root.tag) != 'package':
        raise Refusal('bad_package')
    metadata = next(iter(_children(root, 'metadata')), None)
    manifest_el = next(iter(_children(root, 'manifest')), None)
    spine_el = next(iter(_children(root, 'spine')), None)
    if manifest_el is None or spine_el is None:
        raise Refusal('bad_package')
    base = posixpath.dirname(opf_path)

    meta = list(metadata.iter()) if metadata is not None else []
    named = lambda name: [el for el in meta if isinstance(el.tag, str) and _local(el.tag) == name]
    unique = root.attrib.get('unique-identifier')
    identifiers = named('identifier')
    identifier = next((el for el in identifiers if el.attrib.get('id') == unique), identifiers[0] if identifiers else None)
    metas = named('meta')
    refines, title_types = {}, {}
    fixed = False
    cover_id = None
    meta_titles, meta_creators, meta_languages = [], [], []
    for el in metas:
        prop, name, content = _attr(el, 'property'), _attr(el, 'name'), _attr(el, 'content')
        value = (_text(el) or content or '').strip()
        if prop == 'rendition:layout' or name == 'rendition:layout':
            fixed = fixed or (value or content or '').strip() == 'pre-paginated'
        if name == 'fixed-layout' and (content or '').strip().lower() == 'true':
            fixed = True
        if name == 'cover' and content:
            cover_id = content.strip()
        if prop == 'role' and _attr(el, 'refines'):
            refines[_attr(el, 'refines').lstrip('#')] = value
        if prop == 'title-type' and _attr(el, 'refines'):
            title_types[_attr(el, 'refines').lstrip('#')] = value.lower()
        # Titles, authors and the language given as meta elements (dcterms properties, or name/content pairs).
        key = (prop or name or '').strip().lower()
        if not _attr(el, 'refines') and value:
            if key in ('dcterms:title', 'dc:title', 'title'):
                meta_titles.append(_plain(value, 500))
            elif key in ('dcterms:creator', 'dc:creator', 'author', 'creator'):
                meta_creators.append(_plain(value, 300))
            elif key in ('dcterms:language', 'dc:language', 'language'):
                meta_languages.append(_plain(value, 40))
    # Several dc:title elements: the one refined as the main title, else the first that is not a subtitle.
    title_els = [el for el in named('title') if _plain(_text(el), 500)]
    kind = lambda el: title_types.get(el.attrib.get('id') or '', '')
    # (Element objects without children are falsy, so no `or` between them.)
    ranked = [el for el in title_els if kind(el) == 'main'] + [el for el in title_els if kind(el) not in ('main', 'subtitle', 'short', 'collection', 'edition', 'expanded')] + title_els
    chosen = ranked[0] if ranked else None
    titles = ([_plain(_text(chosen), 500)] if chosen is not None else []) + [t for t in meta_titles if t]
    creators = []
    for el in named('creator'):
        name = _plain(_text(el), 300)
        if name:
            role = _attr(el, 'role') or refines.get(el.attrib.get('id') or '', '')
            creators.append((name, (role or '').strip().lower()))
    authors = [n for n, r in creators if r == 'aut'] or [n for n, _ in creators] or [n for n in meta_creators if n]
    language = next((_lang(_plain(_text(el), 40)) for el in named('language') if _lang(_plain(_text(el), 40))), None) or next((_lang(v) for v in meta_languages if _lang(v)), None)

    manifest = {}
    for item in _children(manifest_el, 'item'):
        item_id, href = item.attrib.get('id'), item.attrib.get('href')
        path = _resolve(base, urlsplit(href).path) if href else None
        if item_id and path:
            manifest[item_id] = (path, (item.attrib.get('media-type') or '').strip().lower(), (item.attrib.get('properties') or '').split())
    if cover_id and cover_id not in manifest:
        by_path = {v[0]: k for k, v in manifest.items()}
        cover_id = by_path.get(_resolve(base, cover_id) or '', None)
    cover_id = next((k for k, v in manifest.items() if 'cover-image' in v[2]), cover_id)

    spine = []
    pre_paginated = []
    for ref in _children(spine_el, 'itemref'):
        idref = ref.attrib.get('idref')
        item = manifest.get(idref)
        linear = (ref.attrib.get('linear') or 'yes').strip().lower() != 'no'
        spine.append((item[0] if item else None, item[1] if item else '', linear, idref))
        pre_paginated.append('rendition:layout-pre-paginated' in (ref.attrib.get('properties') or '').split())
    if pre_paginated and all(pre_paginated):
        fixed = True
    progression = (spine_el.attrib.get('page-progression-direction') or '').strip().lower()
    primary = (language or '').split('-')[0].lower()
    direction = progression if progression in ('ltr', 'rtl') else ('rtl' if primary in _RTL else 'ltr')
    return _Package(opf_path, (root.attrib.get('version') or '').strip()[:10] or None,
                    _plain(_text(identifier), 300) if identifier is not None else None,
                    titles[0] if titles else '', authors[:20], language, direction, manifest, spine,
                    spine_el.attrib.get('toc'), cover_id, fixed, progression if progression in ('ltr', 'rtl') else None)


def _check_encryption(zip_: _Zip, package: Optional[_Package]):
    """Only the two font-obfuscation algorithms, and only on fonts, are acceptable."""
    name = zip_.name('META-INF/encryption.xml')
    if name is None:
        return
    try:
        root = _xml(zip_.read(name, LIMITS['packageBytes']))
    except Exception:
        raise Refusal('drm_encryption')
    types = {v[0]: v[1] for v in package.manifest.values()} if package else {}
    for data in root.iter():
        if not isinstance(data.tag, str) or _local(data.tag) != 'encrypteddata':
            continue
        methods = [m for m in data.iter() if isinstance(m.tag, str) and _local(m.tag) == 'encryptionmethod']
        algorithm = (_attr(methods[0], 'algorithm') if methods else '') or ''
        if algorithm.strip() not in FONT_OBFUSCATION:
            raise Refusal('drm_encryption')
        if package is None:
            continue
        for ref in (r for r in data.iter() if isinstance(r.tag, str) and _local(r.tag) == 'cipherreference'):
            target = _resolve('', urlsplit(_attr(ref, 'uri') or '').path)
            media = types.get(target or '', '')
            if not target or not (target.lower().endswith(_FONT_EXT) or _FONT_TYPES.match(media)):
                raise Refusal('drm_encryption')


def _check_container(zip_: _Zip):
    for key, code in _DRM_FILES.items():
        if zip_.lower.get(key):
            raise Refusal(code)
    has_container, has_mimetype = zip_.has('META-INF/container.xml'), 'mimetype' in zip_.infos
    if not has_container or not has_mimetype:
        if any(n.lower().endswith(('.kfx', '.azw', '.azw3', '.azw8', '.mobi', '.prc', '.kfx-zip')) for n in zip_.infos):
            raise Refusal('kindle_format')
        raise Refusal('not_epub')
    try:
        kind = zip_.read('mimetype', 256)
    except OverflowError:
        raise Refusal('not_epub')
    if (kind or b'').strip() != b'application/epub+zip':
        raise Refusal('not_epub')
    apple = zip_.name('META-INF/com.apple.ibooks.display-options.xml')
    if apple:
        try:
            options = _xml(zip_.read(apple, LIMITS['packageBytes']))
            for option in options.iter():
                if isinstance(option.tag, str) and _local(option.tag) == 'option' and option.attrib.get('name') == 'fixed-layout' and (option.text or '').strip().lower() == 'true':
                    raise Refusal('fixed_layout')
        except Refusal:
            raise
        except Exception:
            pass        # an unreadable display-options file is Apple's hint only; the OPF decides


_GENERIC_TITLES = {'contents', 'table of contents', 'toc', 'navigation', 'nav', 'index', 'untitled', 'unknown', 'cover', 'title page'}


@dataclass
class _TocRead:
    entries: list           # [(depth, label, path or None, fragment)]
    failed: bool
    titles: list
    nav_path: Optional[str]


def _toc_read(zip_: _Zip, package: _Package) -> _TocRead:
    """The contents as the book gives it (EPUB 3 nav, else the EPUB 2 NCX), before any chapter is cleaned: labels,
    depths and the document and fragment each entry points at."""
    entries = []

    def place(base: str, href: str):
        parts = urlsplit(href or '')
        path = _resolve(base, parts.path) if parts.path else None
        return path, _CONTROL.sub('', unquote(parts.fragment))[:200]

    nav_item = next((v for v in package.manifest.values() if 'nav' in v[2]), None)
    ncx_item = package.manifest.get(package.toc_id) if package.toc_id else None
    ncx_item = ncx_item or next((v for v in package.manifest.values() if v[1] == 'application/x-dtbncx+xml'), None)
    failed = False
    titles = []
    nav_path = nav_item[0] if nav_item else None
    if nav_item:
        try:
            data = zip_.read(nav_item[0], LIMITS['packageBytes'])
            if data is None:
                raise ValueError('missing')
            root, nav_title = _raw(_decode(data))
            titles.append(nav_title or '')
            navs, queue = [], [root]
            while queue:
                el = queue.pop(0)
                for kid in el.kids:
                    if isinstance(kid, str):
                        continue
                    if kid.tag == 'nav':
                        navs.append(kid)
                    queue.append(kid)
            nav = next((n for n in navs if 'toc' in _roles(n.attrs)), navs[0] if navs else None)
            base = posixpath.dirname(nav_item[0])

            def first(el, tags):
                queue = list(el.kids)
                while queue:
                    kid = queue.pop(0)
                    if not isinstance(kid, str):
                        if kid.tag in tags:
                            return kid
                        queue.extend(kid.kids)
                return None

            def walk(ol, depth):
                for li in (k for k in ol.kids if not isinstance(k, str) and k.tag == 'li'):
                    head = next((k for k in li.kids if not isinstance(k, str) and k.tag in ('a', 'span')), None) or first(li, {'a', 'span'})
                    if head is not None and len(entries) < LIMITS['tocEntries']:
                        label = _plain(_flat(_Cleaner('', set(), lambda p: None).inlines(head.kids, False)), 300)
                        path, fragment = place(base, head.attrs.get('href') or '') if head.tag == 'a' else (None, '')
                        if label:
                            entries.append((depth, label, path, fragment))
                    for kid in li.kids:
                        if not isinstance(kid, str) and kid.tag in ('ol', 'ul') and depth < 12:
                            walk(kid, depth + 1)

            top = first(nav, {'ol', 'ul'}) if nav is not None else None
            if top is not None:
                walk(top, 0)
        except Exception:
            failed, entries = True, []
    if ncx_item:
        nav_failed = failed
        try:
            root = _xml(zip_.read(ncx_item[0], LIMITS['packageBytes']))
            base = posixpath.dirname(ncx_item[0])
            doc_title = next((el for el in root.iter() if isinstance(el.tag, str) and _local(el.tag) == 'doctitle'), None)
            titles.insert(0, _plain(_text(doc_title), 500) if doc_title is not None else '')
            nav_map = next((el for el in root.iter() if isinstance(el.tag, str) and _local(el.tag) == 'navmap'), None)

            def walk_ncx(el, depth):
                for point in _children(el, 'navpoint'):
                    labels = _children(point, 'navlabel')
                    label = _plain(_text(labels[0]), 300) if labels else ''
                    content = _children(point, 'content')
                    path, fragment = place(base, _attr(content[0], 'src') or '') if content else (None, '')
                    if label and len(entries) < LIMITS['tocEntries']:
                        entries.append((depth, label, path, fragment))
                    if depth < 12:
                        walk_ncx(point, depth + 1)

            if nav_map is not None and not entries:
                walk_ncx(nav_map, 0)
            failed = False if entries else failed
        except Exception:
            if not entries:
                failed, entries = True, []
            else:
                failed = nav_failed
    return _TocRead(entries, failed, titles, nav_path)


def _toc(zip_: _Zip, package: _Package, chapters: list, read: Optional[_TocRead] = None) -> tuple:
    """([(depth, label, spine_idx, block_idx)], warning code or None, the book's title as the contents name it or
    None) from the EPUB 3 nav or the EPUB 2 NCX."""
    read = read or _toc_read(zip_, package)
    index = {}
    for chapter in chapters:
        index.setdefault(chapter.href, chapter.idx)
    entries = []
    for depth, label, path, fragment in read.entries:
        spine_idx = index.get(path) if path else None
        block = chapters[spine_idx].anchors.get(fragment) if spine_idx is not None and fragment else None
        entries.append((depth, label, spine_idx, block))
    failed = read.failed
    title = next((t for t in read.titles if t and t.lower() not in _GENERIC_TITLES), None)
    if entries:
        return entries, None, title
    # No contents list: the chapters that have something to read, by their own names.
    fallback = [(0, c.title or c.heading or c.doc_title or f'Section {c.idx + 1}', c.idx, None) for c in chapters if c.linear and c.tree is not None and c.blocks]
    return fallback, 'toc_unreadable' if failed else 'no_toc', title


# --- the contents as structure (CONTRACT 7.3: "The contents as structure") --------------------------------------
OPENER_CHARS = (1500, 6000)     # a top-level / second-level contents section at least this long starts a new page
_FRONT_MATTER = {'cover', 'title page', 'title', 'half title', 'half-title', 'copyright', 'copyright page', 'frontispiece',
                 'contents', 'table of contents', 'toc', 'imprint', 'colophon'}
_INLINE_TYPES = ('a', 'em', 'strong', 'sup', 'sub', 'code', 'span')


def _norm(text: str) -> str:
    return re.sub(r'[\W_]+', ' ', (text or '').casefold()).strip()


def _walk_leaves(blocks: list):
    """(leaf node, top-level position, first leaf of its top-level block?) in document order."""
    for top, node in enumerate(blocks):
        first = True
        stack = [node]
        while stack:
            item = stack.pop()
            if not isinstance(item, dict):
                continue
            if 'i' in item:
                yield item, top, first
                first = False
            elif item.get('t') not in _INLINE_TYPES:
                stack.extend(reversed(item.get('c', [])))


def _structure(chapters: list, toc: list):
    """Every contents target becomes a known place in the text. At each target: the heading there (or right after it)
    is used; else a short paragraph that says the same as the entry becomes the heading; else a heading is made from
    the entry's label (`hs`, not a leaf: it counts nothing in the text). A top-level entry whose section runs at least
    OPENER_CHARS[0] code points (a second-level one OPENER_CHARS[1], and not a bare number) starts a new page (`pb`)
    unless it opens its chapter; an entry that starts a page or its chapter (top or second level) is an opener (`op`).
    A page break the book's CSS asks for is kept only before a section of at least OPENER_CHARS[0]."""
    by_chapter: dict = {}
    for depth, label, spine_idx, block in toc:
        if spine_idx is not None:
            by_chapter.setdefault(spine_idx, []).append((depth, label, block))
    for chapter in chapters:
        if chapter.tree is None or not chapter.blocks:
            continue
        blocks = chapter.tree['blocks']
        found = {node['i']: (node, top, first) for node, top, first in _walk_leaves(blocks)}
        total = chapter.blocks[-1][1] + len(chapter.blocks[-1][2])
        inserts: dict = {}
        rows = [] if chapter.contents or not chapter.linear else by_chapter.get(chapter.idx, [])
        seen, placed, model = set(), [], {}
        for k, (depth, label, block) in enumerate(rows):
            i = block if isinstance(block, int) and block in found else 0
            if i in seen:
                continue
            seen.add(i)
            head = _head_at(found, i, chapter, label, depth)
            placed.append((k, depth, label, i, head))
            if head is not None:
                model.setdefault(depth, (head.get('l', 2), head.get('align')))
        for k, depth, label, i, head in placed:
            node, top, first = found[i]
            later = [b if isinstance(b, int) and b in found else 0 for d, _, b in rows[k + 1:] if d <= depth]
            section = (found[later[0]][0]['o'] if later else total) - node['o']
            if head is None and first and label and _norm(label) not in _FRONT_MATTER and section >= 40:
                # Made like the headings the book has at the same depth of its contents (level, alignment).
                level, align = model.get(depth, (min(3, depth + 1), None))
                head = {'t': 'hs', 'l': level, **({'align': align} if align else {}), 'x': _plain(label, 300)}
                inserts.setdefault(top, []).append(head)
            target = head or node
            bare = bool(_NUMERAL.fullmatch(label.strip()))
            starts = i == 0
            page = not starts and ((depth == 0 and section >= OPENER_CHARS[0]) or (depth == 1 and section >= OPENER_CHARS[1] and not bare))
            if page:
                _fx(target, {'pb'})
            if head is not None and depth <= 1 and (page or starts):
                _fx(head, {'op'})
        for top in sorted(inserts, reverse=True):
            blocks[top:top] = inserts[top]
        _css_breaks(blocks, total)
        chapter.heads = [(node['i'], node.get('l', 2), _plain(_flat(node['c']), 120)) for node, _, _ in _walk_leaves(blocks)
                         if node['t'] == 'h' and _flat(node['c']).strip()][:2000]


def _head_at(found: dict, i: int, chapter, label: str, depth: int) -> Optional[dict]:
    """The heading at a contents target: the leaf itself, the next leaf (past up to two pictures), or a short leaf that
    says what the entry says (made a heading: its text and offsets do not change)."""
    for k in range(i, i + 3):
        if k not in found:
            break
        node = found[k][0]
        if node['t'] == 'h':
            return node
        if _flat(node['c']).strip():
            break
    node = found[i][0]
    text = _flat(node['c']).strip()
    if node['t'] == 'p' and text and len(text) <= 120 and label:
        a, b = _norm(text), _norm(label)
        if a and b and (a == b or (len(a) >= 3 and (a in b or b in a))):
            node['t'], node['l'] = 'h', min(3, depth + 1)
            node.pop('fx', None)
            return node
    return None


def _css_breaks(blocks: list, total: int):
    """Page breaks from the book's CSS: kept before a section of at least OPENER_CHARS[0] code points (to the next
    break or the chapter's end), and a heading that starts a page is an opener."""
    marked = []
    for top, node in enumerate(blocks):
        if isinstance(node, dict) and 'pb' in (node.get('fx') or '').split():
            start = node['o'] if 'i' in node else next((n['o'] for n, t, _ in _walk_leaves(blocks[top:top + 2])), total)
            marked.append((node, start))
        elif isinstance(node, dict) and node.get('t') not in _INLINE_TYPES and 'i' not in node:
            for leaf, _, _ in _walk_leaves([node]):
                if 'pb' in (leaf.get('fx') or '').split():
                    marked.append((leaf, leaf['o']))
    for k, (node, start) in enumerate(marked):
        end = marked[k + 1][1] if k + 1 < len(marked) else total
        tokens = set((node.get('fx') or '').split())
        if end - start < OPENER_CHARS[0] and 'op' not in tokens:
            tokens.discard('pb')
        elif node.get('t') in ('h', 'hs'):
            tokens.add('op')
        if tokens:
            node['fx'] = ' '.join(sorted(tokens))
        else:
            node.pop('fx', None)


# --- the whole book ---------------------------------------------------------------------------------
def title_from_filename(name: Any) -> Optional[str]:
    """A readable title from an uploaded file's name ("The_Lantern_Keeper.epub" -> "The Lantern Keeper"), or None."""
    if not isinstance(name, str):
        return None
    stem = re.sub(r'\.(k?epub|zip)$', '', posixpath.basename(name.replace('\\', '/')).strip(), flags=re.IGNORECASE)
    if '_' in stem and ' ' not in stem:
        stem = stem.replace('_', ' ')
    stem = _plain(stem, 200)
    return stem if re.search(r'[^\W\d_]', stem) else None


def parse(path, put_blob: Callable[[bytes, str], str], filename: Optional[str] = None) -> Book:
    """Check and convert one EPUB file. `put_blob(data, media_type) -> sha256` stores image bytes as they
    are made (the store writes them atomically and removes them again if the import fails). `filename` is the
    name the file was uploaded under: the title when the book names none.
    Raises `Refusal` for a file that is refused; a missing or unreadable chapter is a warning."""
    if os.path.getsize(path) > LIMITS['fileBytes']:
        raise Refusal('file_too_large')
    with open(path, 'rb') as handle:
        code = sniff(handle.read(128))
    if code:
        raise Refusal(code)
    zip_ = _Zip(path)
    try:
        return _parse(zip_, put_blob, filename)
    finally:
        zip_.close()


def _parse(zip_: _Zip, put_blob, filename: Optional[str] = None) -> Book:
    _check_container(zip_)
    _check_encryption(zip_, None)              # an unknown algorithm is refused before the package is read
    package = _package(zip_)
    _check_encryption(zip_, package)           # and every obfuscated resource must be a font
    if package.fixed:
        raise Refusal('fixed_layout')
    warnings: list = []

    def warn(code: str, spine_idx: Optional[int] = None):
        row = {'code': code, 'message': WARNINGS[code], **({'spineIdx': spine_idx} if spine_idx is not None else {})}
        if row not in warnings and len(warnings) < 200:
            warnings.append(row)

    images: dict = {}            # zip path -> {'sha','w','h'} or None
    stored: dict = {}            # sha -> (media_type, size, role)
    current = {'idx': None}

    def image(path: Optional[str]) -> Optional[dict]:
        if not path:
            return None
        if path not in images:
            images[path] = None
            try:
                data = zip_.read(path, LIMITS['imageBytes'])
            except OverflowError:
                warn('image_too_large', current['idx'])
                return None
            if data is None:
                warn('image_missing', current['idx'])
                return None
            shown, problem = display_image(data)
            if problem:
                warn(problem, current['idx'])
                return None
            body, media, width, height = shown
            sha = put_blob(body, media)
            stored[sha] = (media, len(body), 'image')
            images[path] = {'sha': sha, 'w': width, 'h': height}
        return images[path]

    spine_hrefs = {p for p, _, _, _ in package.spine if p}
    read = _toc_read(zip_, package)
    cache = style.SheetCache(lambda path: zip_.read(path, style.SHEET_BYTES), _decode)
    context = BookContext(cache=cache, toc=frozenset((path, fragment) for _, _, path, fragment in read.entries if path),
                          contents=frozenset({read.nav_path} if read.nav_path else ()), direction=package.direction, lang=package.language)
    contents_page = BookContext(**{**context.__dict__, 'keep_nav': True})
    chapters = []
    for idx, (href, media, linear, _) in enumerate(package.spine):
        current['idx'] = idx
        chapter = Chapter(idx=idx, href=href or f'#missing-{idx}', linear=linear)
        chapters.append(chapter)
        if not href or not zip_.has(href):
            warn('chapter_missing', idx)
            continue
        if media and media not in ('application/xhtml+xml', 'text/html', 'application/xml', 'text/xml'):
            warn('chapter_unsupported', idx)
            continue
        try:
            data = zip_.read(href, LIMITS['chapterBytes'])
        except OverflowError:
            warn('chapter_too_large', idx)
            continue
        try:
            tree, leaves, cleaner, anchors, doc_title = clean_chapter(_decode(data), href, spine_hrefs, image,
                                                                     contents_page if href == read.nav_path else context)
        except Exception:
            warn('chapter_unreadable', idx)
            continue
        text = '\n'.join(t for _, _, t in leaves)
        chapter.tree, chapter.blocks, chapter.text, chapter.anchors = tree, leaves, text, anchors
        chapter.digest = hashlib.sha256(text.encode('utf-8')).hexdigest()
        chapter.heading, chapter.doc_title, chapter.first_image = cleaner.heading, doc_title, cleaner.first_image
        chapter.doc_lang, chapter.contents = cleaner.doc_lang, cleaner.contents
    if not any(c.tree is not None for c in chapters):
        raise Refusal('no_content')

    entries, toc_warning, toc_title = _toc(zip_, package, chapters, read)
    if toc_warning:
        warn(toc_warning)
    _structure(chapters, [] if toc_warning else entries)
    for chapter in chapters:
        if chapter.tree is not None:
            chapter.parts = _parts(chapter.tree['blocks'], chapter.blocks, chapter.heads, chapter.contents)
    for depth, label, spine_idx, block in entries:
        if spine_idx is not None and chapters[spine_idx].title is None:
            chapters[spine_idx].title = label
    for chapter in chapters:
        chapter.title = chapter.title or chapter.heading or chapter.doc_title
    toc = [(n, depth, label, spine_idx, block) for n, (depth, label, spine_idx, block) in enumerate(entries)]

    # The cover: the OPF's cover image, else the first image of the first chapter.
    current['idx'] = None
    cover_path = package.manifest[package.cover_id][0] if package.cover_id in package.manifest else None
    if not cover_path:
        cover_path = next((c.first_image for c in chapters if c.tree is not None), None)
    cover_sha = None
    if cover_path:
        try:
            original = zip_.read(cover_path, LIMITS['imageBytes'])
        except OverflowError:
            original = None
        small = thumbnail(original) if original else None
        if small:
            cover_sha = put_blob(small[0], small[1])
            stored[cover_sha] = (small[1], len(small[0]), 'thumb')
        elif original and image(cover_path):
            cover_sha = images[cover_path]['sha']

    offset = 0
    for chapter in chapters:
        chapter.start_char = offset
        offset += len(chapter.text)
    # The title: the package's, else the contents' own name for the book, else the file's name, else the first heading.
    named = [('package', package.title), ('toc', toc_title), ('file', title_from_filename(filename)),
             ('heading', next((c.heading for c in chapters if c.heading), None))]
    source, title = next(((k, v) for k, v in named if v), ('none', 'Untitled book'))
    # The language: the package's, else the one most of the chapters declare.
    language, direction = package.language, package.direction
    if not language:
        counts: dict = {}
        for chapter in chapters:
            if chapter.doc_lang:
                counts[chapter.doc_lang] = counts.get(chapter.doc_lang, 0) + 1
        language = max(counts, key=lambda k: counts[k]) if counts else None
        if language and not package.progression:
            direction = 'rtl' if language.split('-')[0].lower() in _RTL else 'ltr'
    return Book(identifier=package.identifier, title=title, authors=package.authors, language=language,
                direction=direction, epub_version=package.version, chapters=chapters, toc=toc,
                cover_sha=cover_sha, images=stored, warnings=warnings, text_chars=offset, title_source=source)
