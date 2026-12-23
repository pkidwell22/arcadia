// A line diff for History. Output is data ({op, text}); the view renders each line as text, so
// nothing in a Page can become markup by being compared.
const BUDGET = 4_000_000;
export function diffLines(before, after) {
  const a = String(before ?? '').replace(/\r\n?/g,'\n').split('\n'), b = String(after ?? '').replace(/\r\n?/g,'\n').split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const head = a.slice(0,start).map(text => ({op:'same', text})), tail = a.slice(endA).map(text => ({op:'same', text}));
  const x = a.slice(start,endA), y = b.slice(start,endB), n = x.length, m = y.length, middle = [];
  if (n * m > BUDGET) {
    // Too large to align line by line: say what went and what came, in order.
    middle.push(...x.map(text => ({op:'removed', text})),...y.map(text => ({op:'added', text})));
  } else {
    const width = m + 1, table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j],table[i * width + j + 1]);
    }
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { middle.push({op:'same', text:x[i]}); i++; j++ }
      else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) middle.push({op:'removed', text:x[i++]});
      else middle.push({op:'added', text:y[j++]});
    }
    while (i < n) middle.push({op:'removed', text:x[i++]});
    while (j < m) middle.push({op:'added', text:y[j++]});
  }
  return [...head,...middle,...tail];
}
export const diffSummary = rows => ({added:rows.filter(r => r.op === 'added').length, removed:rows.filter(r => r.op === 'removed').length});
