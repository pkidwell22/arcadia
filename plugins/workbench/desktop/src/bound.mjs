// Bound a document to a UTF-8 budget before it is sent to a model. The cut never lands inside a
// code point, a surrogate pair, or a base character and the marks that combine with it.
export const ASK_LIMIT = 16 * 1024;
const encoder = new TextEncoder();
export const utf8Length = text => encoder.encode(text).length;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;

export function boundText(value, limit = ASK_LIMIT) {
  const text = String(value ?? '').replace(/\r\n?/g,'\n');
  const totalBytes = utf8Length(text);
  if (totalBytes <= limit) return {text, bytes:totalBytes, totalBytes, truncated:false};
  let bytes = 0, end = 0;
  const pieces = segmenter ? segmenter.segment(text) : Array.from(text).map(segment => ({segment}));
  for (const {segment} of pieces) {
    const size = utf8Length(segment);
    if (bytes + size > limit) break;
    bytes += size; end += segment.length;
  }
  return {text:text.slice(0,end), bytes, totalBytes, truncated:true};
}
// The same bound kept from the other end: the last characters that fit, for text that comes before a
// selection (what is nearest the selection is what matters).
export function boundTail(value, limit = ASK_LIMIT) {
  const text = String(value ?? '').replace(/\r\n?/g,'\n');
  const totalBytes = utf8Length(text);
  if (totalBytes <= limit) return {text, bytes:totalBytes, totalBytes, truncated:false};
  const pieces = segmenter ? [...segmenter.segment(text)] : Array.from(text).map(segment => ({segment}));
  let bytes = 0, start = text.length;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const size = utf8Length(pieces[i].segment);
    if (bytes + size > limit) break;
    bytes += size; start -= pieces[i].segment.length;
  }
  return {text:text.slice(start), bytes, totalBytes, truncated:true};
}
export const kib = bytes => (bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KiB`);
