"""A book's own stylesheets, read for what they MEAN, never used as styles (CONTRACT.md section 7.3).

The cleaner (epub.py) asks this module what the book's CSS says about each element of a chapter, and turns the
answer into a few semantic hints on its allowlisted block tree: hidden, small and raised, small capitals, a heading,
a first-line indent, a block indent, a hanging indent, a drop label, a new page, space before or after. The reader
maps those hints to its own classes in the theme's type. No colour, font family, absolute size, background or any
other declaration of the book ever reaches the page, and nothing here executes or fetches anything.

The reader is deliberately small and bounded (standard library only):
- Sheets: `<link rel=stylesheet>` files of the book, `<style>` blocks, and `@import` of a file inside the book (two
  levels). Remote `@import`, `@font-face`, `@page`, `@keyframes`, `@supports` and `@media` other than a plain
  `screen` / `all` are ignored, as is anything that does not parse. At most 512 KiB of CSS per sheet, 4,000 rules
  per sheet, 64 declarations per rule, 32 selectors per rule and 8 compound selectors in one selector.
- Selectors: type, `*`, `.class`, `#id`, attribute tests (`[a]`, `=`, `~=`, `|=`, `^=`, `$=`, `*=`; `epub|type` is
  `epub:type`), `:first-child`, `:link`/`:visited` (as links), `:root`, descendant, `>` and `+` combinators, and
  `::first-letter` / `::first-line` (only for drop caps and small-capital first lines). `dir` and `lang` tests on
  `html` / `body` are lenient: an element without the attribute takes the book's direction or language. A rule with
  any other pseudo-class (`:hover`, `:not()`, `:nth-child()`, ...) or the `~` combinator is left out, never guessed.
- The cascade: specificity, then source order; `!important`; the element's own `style` attribute above the sheets.
- Time: matching is bounded per element, and a chapter's styling stops after `CHAPTER_SECONDS` (the rest of that
  chapter is cleaned as if the book had no CSS).
"""
from __future__ import annotations

import posixpath
import re
import time
from typing import Callable, Optional
from urllib.parse import unquote, urlsplit

SHEET_BYTES = 512 * 1024        # one stylesheet (a <style> block or a file)
RULES = 4000                    # rules kept from one sheet
DECLS = 64                      # declarations read from one rule
SELECTORS = 32                  # selectors in one rule's list
COMPOUNDS = 8                   # compound selectors in one selector
SELECTOR_CHARS = 400
VALUE_CHARS = 200
IMPORT_DEPTH = 2
MATCH_STEPS = 400               # selector-matching steps for one element and one rule
CHAPTER_SECONDS = 2.0           # styling one chapter stops after this (that chapter reads as unstyled)
BOOK_SECONDS = 12.0             # styling stops for the rest of a book once its chapters took this long
HIDDEN_SHARE = 0.5              # a chapter whose CSS would hide more than half of its text is not hidden at all

# The declarations read; every other one is ignored.
_PROPS = {'display', 'visibility', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-variant-caps',
          'text-transform', 'text-align', 'text-indent', 'margin', 'margin-left', 'margin-right', 'margin-top',
          'margin-bottom', 'margin-inline-start', 'margin-block-start', 'margin-block-end', 'padding-left',
          'padding-right', 'padding-inline-start', 'vertical-align', 'float', 'page-break-before', 'page-break-after',
          'break-before', 'break-after', 'font'}
_INHERITED = ('size', 'bold', 'italic', 'caps', 'align', 'indent', 'hidden')
_SIZE_WORDS = {'xx-small': 0.6, 'x-small': 0.75, 'small': 0.89, 'medium': 1.0, 'large': 1.2, 'x-large': 1.5,
               'xx-large': 2.0, 'xxx-large': 3.0}
_BREAKS = {'always', 'page', 'left', 'right', 'recto', 'verso'}
_PSEUDO_OK = {'first-child', 'link', 'visited', 'root'}
_WS = re.compile(r'\s+')
_COMMENT = re.compile(r'/\*.*?(\*/|\Z)', re.DOTALL)
_LENGTH = re.compile(r'^([+-]?(?:\d+\.?\d*|\.\d+))(em|rem|ex|ch|px|pt|pc|in|cm|mm|q|%|vw|vh|vmin|vmax)?$')
_IDENT = r'-?[A-Za-z_ -￿][\w -￿-]*'
_TOKEN = re.compile(r'\s*(>|\+|~|,)\s*|\s+|(\*|' + _IDENT + r'(?:\|' + _IDENT + r')?|\*\|' + _IDENT + r')|#(-?[\w -￿-]+)'
                    r'|\.(-?[\w -￿-]+)|\[([^\]]{1,200})\]|::?([A-Za-z-]+)(\([^)]{0,200}\))?')
_ATTR = re.compile(r'^\s*((?:[\w-]+|\*)?\|?[\w:-]+)\s*(?:([~|^$*]?=)\s*("[^"]*"|\'[^\']*\'|[^\s\]]+)\s*(?:\s[iIsS])?)?\s*$')


class _Unsupported(Exception):
    pass


# --- parsing --------------------------------------------------------------------------------------------------
class Compound:
    __slots__ = ('attrs', 'classes', 'first', 'id', 'tag')

    def __init__(self):
        self.tag, self.id, self.classes, self.attrs, self.first = None, None, (), (), False


class Rule:
    __slots__ = ('decls', 'key', 'order', 'parts', 'pseudo', 'spec')

    def __init__(self, parts, spec, order, decls, pseudo):
        self.parts, self.spec, self.order, self.decls, self.pseudo = parts, spec, order, decls, pseudo
        last = parts[-1][1]
        self.key = ('#', last.id) if last.id else ('.', last.classes[0]) if last.classes else ('t', last.tag) if last.tag else ('*', None)


class Sheet:
    """The rules of one stylesheet (in source order) and the in-book files it imports."""

    def __init__(self):
        self.rules: list = []
        self.imports: list = []
        self.indents = False        # some rule sets a text-indent: the book decides its own paragraph indents


def _strip(text: str) -> str:
    return _COMMENT.sub(' ', text)


def _block_end(text: str, start: int) -> int:
    """The index just after the `}` closing the block whose `{` is at `start - 1` (strings and nesting respected)."""
    depth, i, n = 1, start, len(text)
    while i < n:
        c = text[i]
        if c in '"\'':
            close = text.find(c, i + 1)
            i = n if close < 0 else close + 1
            continue
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return n


def _until(text: str, start: int, stops: str) -> int:
    i, n = start, len(text)
    while i < n:
        c = text[i]
        if c in '"\'':
            close = text.find(c, i + 1)
            i = n if close < 0 else close + 1
            continue
        if c in stops:
            return i
        i += 1
    return n


def _plain_media(query: str) -> bool:
    words = [w for w in re.split(r'[\s,]+', query.strip().lower()) if w and w != 'only']
    return not words or all(w in ('screen', 'all') for w in words)


def parse_sheet(text: str, sheet: Optional[Sheet] = None, order: Optional[list] = None) -> Sheet:
    """A sheet from CSS text. Never raises: whatever does not parse is left out."""
    sheet = sheet or Sheet()
    order = order if order is not None else [0]
    text = _strip(text[:SHEET_BYTES])
    i, n = 0, len(text)
    while i < n and len(sheet.rules) < RULES:
        while i < n and text[i] in ' \t\r\n\f;}':
            i += 1
        if i >= n:
            break
        if text[i] == '@':
            stop = _until(text, i, ';{')
            prelude = text[i:stop]
            name = re.match(r'@([\w-]*)', prelude).group(1).lower()
            if stop >= n or text[stop] == ';':
                if name == 'import':
                    found = re.match(r'@import\s+(?:url\(\s*)?["\']?([^"\')\s;]+)', prelude, re.IGNORECASE)
                    rest = prelude[found.end():] if found else ''
                    media = re.sub(r'^["\')\s]+', '', rest)
                    if found and _plain_media(media) and resolve('', found.group(1)):
                        sheet.imports.append(found.group(1))      # in-book files only: never a remote or javascript: URL
                i = stop + 1
                continue
            end = _block_end(text, stop + 1)
            if name == 'media' and _plain_media(prelude[6:]):
                parse_sheet(text[stop + 1:end - 1], sheet, order)
            i = end
            continue
        stop = _until(text, i, '{')
        if stop >= n:
            break
        end = _block_end(text, stop + 1)
        _rule(sheet, text[i:stop], text[stop + 1:end - 1], order)
        i = end
    return sheet


def _rule(sheet: Sheet, selectors: str, body: str, order: list):
    decls = declarations(body)
    if not decls:
        return
    if any(p == 'text-indent' for p, _, _ in decls):
        sheet.indents = True
    for raw in selectors.split(',')[:SELECTORS]:
        try:
            parts, spec, pseudo = parse_selector(raw)
        except _Unsupported:
            continue
        order[0] += 1
        sheet.rules.append(Rule(parts, spec, order[0], decls, pseudo))


def declarations(body: str) -> list:
    """[(property, value, important)] for the properties this module reads, in order."""
    out = []
    for item in body.split(';')[:DECLS * 2]:
        if ':' not in item:
            continue
        prop, _, value = item.partition(':')
        prop = prop.strip().lower()
        if prop not in _PROPS:
            continue
        value = _WS.sub(' ', value).strip()[:VALUE_CHARS]
        important = False
        if value.lower().endswith('!important'):
            value, important = value[:-10].strip(), True
        if value:
            out.append((prop, value.lower(), important))
        if len(out) >= DECLS:
            break
    return out


def parse_selector(raw: str) -> tuple:
    """([(combinator, Compound)], specificity, pseudo-element or None). Raises _Unsupported."""
    text = raw.strip()
    if not text or len(text) > SELECTOR_CHARS:
        raise _Unsupported()
    parts, comb, current, pseudo = [], None, None, None
    ids = classes = types = 0
    pos = 0
    while pos < len(text):
        m = _TOKEN.match(text, pos)
        if not m or m.end() == pos:
            raise _Unsupported()
        pos = m.end()
        if pseudo:
            raise _Unsupported()          # nothing may follow a pseudo-element
        if m.group(1) or (not m.group(0).strip()):
            sign = (m.group(1) or ' ').strip() or ' '
            if sign in ('~', ','):
                raise _Unsupported()
            if current is not None:
                parts.append((comb, current))
                current, comb = None, sign
            elif sign != ' ':
                comb = sign if parts else None
                if not parts:
                    raise _Unsupported()
            continue
        if current is None:
            current = Compound()
        if m.group(2):
            name = m.group(2).lower()
            name = name.split('|', 1)[1] if '|' in name else name
            if name != '*':
                current.tag = name
                types += 1
        elif m.group(3):
            if current.id:
                raise _Unsupported()
            current.id = m.group(3)
            ids += 1
        elif m.group(4):
            current.classes = (*current.classes, m.group(4).lower())
            classes += 1
        elif m.group(5) is not None:
            found = _ATTR.match(m.group(5))
            if not found:
                raise _Unsupported()
            name = found.group(1).lower().replace('|', ':')
            name = name.split(':', 1)[1] if name.startswith('*:') else name
            value = found.group(3)
            if value and value[0] in '"\'':
                value = value[1:-1]
            current.attrs = (*current.attrs, (name, found.group(2), value))
            classes += 1
        else:
            name, element = m.group(6).lower(), m.group(0).startswith('::')
            if name in ('first-letter', 'first-line') and not m.group(7):
                pseudo = name
                types += 1
            elif element or name not in _PSEUDO_OK or m.group(7):
                raise _Unsupported()
            elif name == 'first-child':
                current.first = True
                classes += 1
            elif name == 'root':
                current.tag = 'html'
                classes += 1
            else:
                current.attrs = (*current.attrs, ('href', None, None))
                classes += 1
    if current is None:
        raise _Unsupported()
    parts.append((comb, current))
    if len(parts) > COMPOUNDS:
        raise _Unsupported()
    return parts, (ids, classes, types), pseudo


def inline_declarations(style: str) -> list:
    return declarations(_strip(style or '')[:4000])


# --- values ---------------------------------------------------------------------------------------------------
def length(value: str, font_px: float, root_px: float = 16.0, percent_of: Optional[float] = None) -> Optional[float]:
    """A length in px, or None (`auto`, viewport units, garbage)."""
    value = value.strip()
    if value in ('0', '0.0', '-0'):
        return 0.0
    m = _LENGTH.match(value)
    if not m:
        return None
    number, unit = float(m.group(1)), m.group(2) or ''
    if unit == '' or unit in ('vw', 'vh', 'vmin', 'vmax'):
        return None
    if unit == '%':
        return None if percent_of is None else number * percent_of / 100
    factor = {'em': font_px, 'rem': root_px, 'ex': font_px / 2, 'ch': font_px / 2, 'px': 1.0, 'pt': 4 / 3, 'pc': 16.0,
              'in': 96.0, 'cm': 96 / 2.54, 'mm': 96 / 25.4, 'q': 96 / 101.6}[unit]
    return number * factor


def font_size(value: str, parent_px: float, root_px: float) -> Optional[float]:
    value = value.strip()
    if value in _SIZE_WORDS:
        return 16.0 * _SIZE_WORDS[value]
    if value == 'smaller':
        return parent_px / 1.2
    if value == 'larger':
        return parent_px * 1.2
    if value in ('inherit', 'unset'):
        return parent_px
    if value == 'initial':
        return 16.0
    px = length(value, parent_px, root_px, parent_px)
    return px if px is not None and 0 < px < 2000 else None


def _font_shorthand(value: str) -> list:
    """`font: italic small-caps bold 1.2em/1.4 serif` as the longhands this module reads."""
    out = []
    words = value.split(',')[0].split()
    for k, word in enumerate(words):
        size = word.split('/')[0]
        if size in _SIZE_WORDS or _LENGTH.match(size):
            out.append(('font-size', size))
            for before in words[:k]:
                if before in ('italic', 'oblique'):
                    out.append(('font-style', 'italic'))
                elif before == 'small-caps':
                    out.append(('font-variant', 'small-caps'))
                elif before in ('bold', 'bolder') or (before.isdigit() and int(before) >= 600):
                    out.append(('font-weight', 'bold'))
            out.extend([('font-style', 'normal')] if not any(p == 'font-style' for p, _ in out) else [])
            break
    return out


# --- the computed style of one element --------------------------------------------------------------------------
class Style:
    """What the book's CSS says about one element, reduced to what the cleaner can use."""
    __slots__ = ('align', 'bold', 'bottom', 'break_after', 'break_before', 'caps', 'display', 'drop_cap', 'float', 'hidden', 'indent',
                 'italic', 'line_caps', 'rel', 'size', 'start', 'top', 'up')

    def __init__(self, parent: Optional[Style] = None):
        if parent is None:
            self.size, self.bold, self.italic, self.caps, self.align, self.indent, self.hidden = 16.0, False, False, False, None, None, False
        else:
            for name in _INHERITED:
                setattr(self, name, getattr(parent, name))
        self.display, self.start, self.top, self.bottom, self.float, self.up = None, 0.0, 0.0, 0.0, None, None
        self.break_before = self.break_after = self.drop_cap = self.line_caps = False
        self.rel = 1.0


def _apply(style: Style, parent: Style, decls: list, root_px: float, rtl: bool):
    """Declarations (already in cascade order, the winning one last) onto `style`."""
    width = 30 * 16.0        # a reading column, for percentages of the width
    margins = {}
    expanded = []
    for prop, value in decls:
        if prop == 'font':
            expanded.extend(_font_shorthand(value))
        else:
            expanded.append((prop, value))
    for prop, value in expanded:
        if prop == 'font-size':
            px = font_size(value, parent.size, root_px)
            if px is not None:
                style.size = px
    for prop, value in expanded:
        if prop == 'display':
            style.display = value.split()[0]
        elif prop == 'visibility':
            style.hidden = value in ('hidden', 'collapse') if value != 'inherit' else parent.hidden
        elif prop == 'font-weight':
            if value in ('bold', 'bolder') or (value.isdigit() and int(value) >= 600):
                style.bold = True
            elif value in ('normal', 'lighter') or value.isdigit():
                style.bold = False
        elif prop == 'font-style':
            style.italic = value.startswith(('italic', 'oblique')) if value not in ('inherit', 'unset') else parent.italic
        elif prop in ('font-variant', 'font-variant-caps'):
            style.caps = 'small-caps' in value or 'all-small-caps' in value if value not in ('inherit', 'unset') else parent.caps
        elif prop == 'text-transform':
            if value == 'uppercase':
                style.caps = True
        elif prop == 'text-align':
            style.align = value if value in ('left', 'right', 'center', 'justify', 'start', 'end') else style.align
        elif prop == 'text-indent':
            px = length(value.split()[0], style.size, root_px, width)
            if px is not None:
                style.indent = px / style.size
        elif prop == 'vertical-align':
            style.up = 'up' if value in ('super', 'top', 'text-top') or (value.endswith(('em', '%', 'px')) and not value.startswith('-') and value not in ('0', '0em')) else 'down' if value in ('sub', 'bottom', 'text-bottom') else None
        elif prop == 'float':
            style.float = value if value in ('left', 'right', 'inline-start', 'inline-end') else None
        elif prop in ('page-break-before', 'break-before'):
            style.break_before = value in _BREAKS
        elif prop in ('page-break-after', 'break-after'):
            style.break_after = value in _BREAKS
        elif prop == 'margin':
            sides = value.split()
            if 1 <= len(sides) <= 4:
                top, right, bottom, left = (sides * 4)[:4] if len(sides) == 1 else (sides[0], sides[1], sides[0], sides[1]) if len(sides) == 2 \
                    else (sides[0], sides[1], sides[2], sides[1]) if len(sides) == 3 else tuple(sides)
                margins.update(top=top, bottom=bottom, left=left, right=right)
        elif prop in ('margin-left', 'margin-right', 'margin-top', 'margin-bottom'):
            margins[prop[7:]] = value
        elif prop == 'margin-inline-start':
            margins['right' if rtl else 'left'] = value
        elif prop == 'margin-block-start':
            margins['top'] = value
        elif prop == 'margin-block-end':
            margins['bottom'] = value
        elif prop in ('padding-left', 'padding-right'):
            margins['pad-' + prop[8:]] = value
        elif prop == 'padding-inline-start':
            margins['pad-right' if rtl else 'pad-left'] = value
    side = 'right' if rtl else 'left'
    start = 0.0
    for key in (side, 'pad-' + side):
        # A side margin in % of the page is the page's margin, not an indent of the text.
        px = length(margins[key], style.size, root_px) if key in margins else None
        start += px or 0.0
    style.start = start / 16.0
    for key in ('top', 'bottom'):
        px = length(margins[key], style.size, root_px, width) if key in margins else None
        setattr(style, key, (px or 0.0) / 16.0)
    style.rel = style.size / parent.size if parent.size else 1.0


# --- applying sheets to a chapter's raw tree -------------------------------------------------------------------
class Styler:
    """Computes a `Style` for every element of a raw chapter tree (epub._El) and removes what the CSS hides.

    `sheets` are in document order. `direction` / `lang` are the book's, for the lenient `dir` / `lang` tests."""

    def __init__(self, sheets: list, direction: str = 'ltr', lang: Optional[str] = None, seconds: float = CHAPTER_SECONDS,
                 clock: Callable[[], float] = time.monotonic):
        self.rules, self.index = [], {}
        self.indents = any(s.indents for s in sheets)
        for sheet in sheets:
            self.rules.extend(sheet.rules)
        for n, rule in enumerate(self.rules):
            self.index.setdefault(rule.key, []).append(n)
        self.rtl, self.lang = direction == 'rtl', (lang or '').lower()
        self.seconds, self.clock = seconds, clock
        self.prev: dict = {}
        self.first: dict = {}
        self.memo: dict = {}
        self.steps = 0
        self.visited = 0
        self.started = 0.0
        self.timed_out = False
        self.hidden_removed = 0
        self.body_px = 16.0
        sizes = set()
        for rule in self.rules:
            # A drop cap, a floated label or a raised number is large without being a heading: not ranked.
            if rule.pseudo or any(p in ('float', 'vertical-align') and v not in ('none', 'baseline') for p, v, _ in rule.decls):
                continue
            for prop, value, _ in rule.decls:
                if prop == 'font-size':
                    px = font_size(value, 16.0, 16.0)
                    if px and px >= 16.0 * 1.15:
                        sizes.add(round(px / 16.0, 2))
        self.sizes = sorted(sizes, reverse=True)

    def heading_level(self, rel: float) -> int:
        """A heading's level by where its size ranks among the larger sizes this book's CSS uses (1 the largest)."""
        for n, size in enumerate(self.sizes):
            if rel >= size - 0.03:
                return min(4, n + 1)
        return min(4, len(self.sizes) + 1) if self.sizes else 2

    # matching
    def _compound(self, comp: Compound, el, depth: int) -> bool:
        if comp.tag and el.tag != comp.tag:
            return False
        attrs = el.attrs
        if comp.id and attrs.get('id') != comp.id:
            return False
        if comp.classes:
            have = (attrs.get('class') or '').lower().split()
            if any(c not in have for c in comp.classes):
                return False
        if comp.first and not self.first.get(id(el), False):
            return False
        for name, op, value in comp.attrs:
            got = attrs.get(name)
            if got is None and name in ('dir', 'lang', 'xml:lang') and el.tag in ('html', 'body'):
                got = ('rtl' if self.rtl else 'ltr') if name == 'dir' else self.lang or None     # lenient: the book's own
            if got is None:
                return False
            if op is None:
                continue
            a, b = (got.lower(), value.lower()) if name in ('dir', 'lang', 'xml:lang', 'class') else (got, value)
            ok = (a == b if op == '=' else b in a.split() if op == '~=' else (a == b or a.startswith(b + '-')) if op == '|=' else
                  (bool(b) and a.startswith(b)) if op == '^=' else (bool(b) and a.endswith(b)) if op == '$=' else (bool(b) and b in a))
            if not ok:
                return False
        return True

    def _match(self, parts, n: int, el, depth: int, path: list) -> bool:
        self.steps += 1
        if self.steps > MATCH_STEPS:
            return False
        comb, comp = parts[n]
        if not self._compound(comp, el, depth):
            return False
        if n == 0:
            return True
        if comb == ' ':
            for d in range(depth - 1, -1, -1):
                if self._match(parts, n - 1, path[d], d, path):
                    return True
                if self.steps > MATCH_STEPS:
                    return False
            return False
        if comb == '>':
            return depth > 0 and self._match(parts, n - 1, path[depth - 1], depth - 1, path)
        if comb == '+':
            before = self.prev.get(id(el))
            return before is not None and self._match(parts, n - 1, before, depth, path)
        return False

    def _matched(self, el, depth: int, path: list) -> list:
        keys = [('*', None), ('t', el.tag)]
        if el.attrs.get('id'):
            keys.append(('#', el.attrs['id']))
        for c in (el.attrs.get('class') or '').lower().split()[:12]:
            keys.append(('.', c))
        found = set()
        for key in keys:
            for k, n in enumerate(self.index.get(key, ())):
                if (k & 63) == 63 and self.clock() - self.started > self.seconds:
                    self.timed_out = True
                    return []
                if n in found:
                    continue
                self.steps = 0
                if self._match(self.rules[n].parts, len(self.rules[n].parts) - 1, el, depth, path):
                    found.add(n)
        return sorted(found)

    def _style(self, el, parent: Style, matched: list) -> Style:
        inline = el.attrs.get('style') or ''
        key = (id(parent), tuple(matched), inline)
        hit = self.memo.get(key)
        if hit is not None:
            return hit[0]
        ranked = []
        for n in matched:
            rule = self.rules[n]
            if rule.pseudo:
                continue
            for prop, value, important in rule.decls:
                ranked.append(((2 if important else 0, rule.spec, rule.order), prop, value))
        for k, (prop, value, important) in enumerate(inline_declarations(inline)):
            ranked.append(((3 if important else 1, (1, 0, 0), k), prop, value))
        ranked.sort(key=lambda row: row[0])
        style = Style(parent)
        _apply(style, parent, [(prop, value) for _, prop, value in ranked], 16.0, self.rtl)
        for n in matched:
            rule = self.rules[n]
            if rule.pseudo == 'first-letter':
                probe = Style(style)
                _apply(probe, style, [(p, v) for p, v, _ in rule.decls], 16.0, self.rtl)
                if probe.float or probe.size >= style.size * 1.6:
                    style.drop_cap = True
            elif rule.pseudo == 'first-line':
                probe = Style(style)
                _apply(probe, style, [(p, v) for p, v, _ in rule.decls], 16.0, self.rtl)
                if probe.caps and not style.caps:
                    style.line_caps = True
        self.memo[key] = (style, parent)        # the parent is kept so its id is never reused while this lives
        return style

    def apply(self, root) -> None:
        """Sets `el.st` on every element under `root` (None once the time budget is spent) and removes the elements
        the CSS hides (display:none, visibility:hidden), unless that would remove more than half of the text."""
        started = self.started = self.clock()
        base = Style()
        hidden = []
        path: list = []

        def visit(el, parent: Style, depth: int):
            if self.timed_out:
                return
            self.visited += 1
            if (self.visited & 255) == 0 and self.clock() - started > self.seconds:
                self.timed_out = True
                return
            matched = self._matched(el, depth, path) if self.rules or el.attrs.get('style') else []
            style = self._style(el, parent, matched)
            if el.tag == 'body':
                self.body_px = style.size
            el.st = style
            if style.display == 'none' or (style.hidden and not parent.hidden):
                hidden.append(el)
            path.append(el)
            before = None
            first = True
            for kid in el.kids:
                if isinstance(kid, str):
                    continue
                self.prev[id(kid)] = before
                self.first[id(kid)] = first
                before, first = kid, False
                visit(kid, style, depth + 1)
                if self.timed_out:
                    break
            path.pop()

        before = None
        for kid in root.kids:
            if isinstance(kid, str):
                continue
            self.prev[id(kid)] = before
            self.first[id(kid)] = before is None
            before = kid
            visit(kid, base, 0)
        if self.timed_out:
            _clear(root)
            return
        if hidden:
            total = _text_len(root)
            gone = sum(_text_len(el) for el in hidden)
            if total and gone > total * HIDDEN_SHARE:
                return
            dropping = {id(el) for el in hidden}
            self.hidden_removed = _remove(root, dropping)


def _clear(root):
    stack = [root]
    while stack:
        el = stack.pop()
        for kid in el.kids:
            if not isinstance(kid, str):
                kid.st = None
                stack.append(kid)


def _text_len(el) -> int:
    total, stack = 0, [el]
    while stack:
        node = stack.pop()
        for kid in node.kids:
            if isinstance(kid, str):
                total += len(kid.strip())
            else:
                stack.append(kid)
    return total


def _remove(root, dropping: set) -> int:
    removed, stack = 0, [root]
    while stack:
        node = stack.pop()
        keep = []
        for kid in node.kids:
            if not isinstance(kid, str) and id(kid) in dropping:
                removed += 1
                continue
            keep.append(kid)
            if not isinstance(kid, str):
                stack.append(kid)
        node.kids = keep
    return removed


# --- loading a chapter's sheets -----------------------------------------------------------------------------------
class SheetCache:
    """Sheets of one book by their path in the zip, parsed once (most chapters link the same file)."""

    def __init__(self, read: Callable[[str], Optional[bytes]], decode: Callable[[bytes], str]):
        self.read, self.decode, self.files = read, decode, {}
        self.spent = 0.0            # seconds the book's chapters spent being styled (BOOK_SECONDS bounds it)

    def file(self, path: str, depth: int = 0, seen: Optional[set] = None) -> list:
        """The sheet at `path` and the in-book sheets it imports (those first), or []."""
        seen = seen if seen is not None else set()
        if path in seen or depth > IMPORT_DEPTH:
            return []
        seen.add(path)
        if path not in self.files:
            try:
                data = self.read(path)
            except Exception:
                data = None
            self.files[path] = parse_sheet(self.decode(data)) if data else None
        sheet = self.files[path]
        if sheet is None:
            return []
        out = []
        for href in sheet.imports:
            target = resolve(posixpath.dirname(path), href)
            if target:
                out.extend(self.file(target, depth + 1, seen))
        return out + [sheet]


def resolve(base_dir: str, href: str) -> Optional[str]:
    """An in-book path for a stylesheet reference, or None (remote, data:, outside the book)."""
    href = (href or '').strip()
    if not href or len(href) > 1024:
        return None
    try:
        parts = urlsplit(href)
    except ValueError:
        return None
    if parts.scheme or parts.netloc or not parts.path:
        return None
    path = posixpath.normpath(posixpath.join(base_dir, unquote(parts.path)))
    if not path or path in ('.', '..') or path.startswith(('../', '/')):
        return None
    return path
