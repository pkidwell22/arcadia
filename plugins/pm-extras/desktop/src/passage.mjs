/**
 * A highlighted passage as light Markdown: the bold, code, list and line
 * structure it had on screen, so a quote reads like what was quoted (and the
 * model sees the same). Read from the live page, not a copy of it: only there
 * can it be told what is really shown and selectable.
 */

const SKIP = new Set(['BUTTON', 'INPUT', 'SCRIPT', 'STYLE', 'SVG', 'TEXTAREA'])
const PARAGRAPH = new Set(['BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'OL', 'P', 'PRE', 'TABLE', 'UL'])
const LINE = new Set(['DD', 'DIV', 'DT', 'SECTION', 'TR'])
const LIST_NUMBER = /^\s*\d+\. /gm

/** Letters and digits only: the same words, whatever the marks and spacing between them. */
const words = (text) => text.replace(LIST_NUMBER, '').replace(/[^\p{L}\p{N}]+/gu, '')

/** `**text**` with the spaces left outside, or nothing round nothing. */
function wrap(text, mark) {
  const inner = text.trim()

  if (!inner || inner.includes('\n')) {
    return text
  }

  const at = text.indexOf(inner)

  return `${text.slice(0, at)}${mark}${inner}${mark}${text.slice(at + inner.length)}`
}

function shown(element) {
  if (SKIP.has(element.tagName.toUpperCase()) || element.getAttribute('aria-hidden') === 'true') {
    return false
  }

  const style = getComputedStyle(element)

  return style.display !== 'none' && style.visibility !== 'hidden' && style.userSelect !== 'none'
}

function listMark(item) {
  const list = item.parentElement

  if (list?.tagName !== 'OL') {
    return '- '
  }

  const place = Array.from(list.children)
    .filter(child => child.tagName === 'LI')
    .indexOf(item)

  return `${(Number(list.getAttribute('start')) || 1) + place}. `
}

export function passageMarkdown(range) {
  const common = range.commonAncestorContainer
  const root = common instanceof Element ? common : common.parentElement

  if (!root) {
    return ''
  }

  // One item is quoted as its words; only several are quoted as a list.
  const items = Array.from(root.querySelectorAll('li')).filter(item => {
    // A triple click ends at the very start of the next item, which holds none of the words.
    if (!range.intersectsNode(item)) return false
    const part = document.createRange()
    part.selectNodeContents(item)
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset)
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset)
    return part.toString().trim() !== ''
  }).length

  const children = (node, pre) =>
    Array.from(node.childNodes)
      .map(child => read(child, pre))
      .join('')

  const element = (node, pre) => {
    const tag = node.tagName

    // Drawn mathematics is two copies of itself; its source is the readable one.
    if (node.classList.contains('katex')) {
      const source = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim()

      return source ? `$${source}$` : ''
    }

    if (tag === 'BR') {
      return '\n'
    }

    if (tag === 'PRE') {
      const code = children(node, true).replace(/^\n+|\s+$/g, '')

      return code ? `\n\n\`\`\`\n${code}\n\`\`\`\n\n` : ''
    }

    const text = children(node, pre)

    if (pre) {
      return LINE.has(tag) && !text.endsWith('\n') ? `${text}\n` : text
    }

    if (tag === 'LI') {
      const body = text.trim().replace(/\n+/g, '\n')

      return body ? `\n${items > 1 ? listMark(node) : ''}${items > 1 ? body.replace(/\n/g, '\n  ') : body}` : ''
    }

    if (tag === 'TD' || tag === 'TH') {
      return `${text.trim()}${node.nextElementSibling ? ' | ' : ''}`
    }

    const marked =
      tag === 'CODE' ? wrap(text, '`') : /^(?:STRONG|B|H[1-6])$/.test(tag) || node.dataset?.streamdown === 'strong' ? wrap(text, '**') : text

    return PARAGRAPH.has(tag) ? `\n\n${marked}\n\n` : LINE.has(tag) ? `\n${marked}\n` : marked
  }

  const read = (node, pre) => {
    if (!range.intersectsNode(node)) {
      return ''
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.data
      const from = node === range.startContainer ? range.startOffset : 0
      const to = node === range.endContainer ? range.endOffset : text.length

      return pre ? text.slice(from, to) : text.slice(from, to).replace(/\s+/g, ' ')
    }

    return node instanceof Element && shown(node) ? element(node, pre) : ''
  }

  const inCode = Boolean(root.closest('pre'))

  return common === root ? children(root, inCode) : read(common, inCode)
}

/** The selection as light Markdown, or as the browser's own plain text when the two do not hold the same words. */
export function readPassage(selection) {
  const plain = selection.toString()

  try {
    const marked = passageMarkdown(selection.getRangeAt(0))
      .replace(/^[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^ (?=\S)/gm, '')
      .trim()

    return words(marked) === words(plain) ? marked : plain
  } catch {
    return plain
  }
}
