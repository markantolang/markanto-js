// Look backwards at each pipe. No tokenisation of the row or cell can affect its cut.
export function cutRow(source) {
  const row = source.replace(/[ \t]+$/u, '').replace(/^ {1,3}\|/u, '|');
  const fields = [];
  let start = 0;
  let found = false;
  for (let i = 0; i < row.length; i++) {
    if (row[i] !== '|') continue;
    let before = i;
    while (before > 0 && row[before - 1] === '\\') before--;
    if ((i - before) % 2) continue;
    if (i !== 0) fields.push(row.slice(start, i).trim());
    start = i + 1;
    found = true;
  }
  if (found && start < row.length) fields.push(row.slice(start).trim());
  return fields;
}

const text = value => ({ type: 'text', value });
export function textCells(fields) {
  return fields.map(field => {
    const value = field.replace(/\\([\\|])/gu, (_, punctuation) => punctuation);
    return value ? [text(value)] : [];
  });
}

// Literal carriers preserve preceding backslashes. The others halve the paired run.
const carriers = [
  ['text', '', '', text],
  ['label', '[', '](u)', v => ({ type: 'link', href: 'u', children: [text(v)] })],
  ['destination', '[x](', ')', v => ({ type: 'link', href: v, children: [text('x')] })],
  ['title', '[x](u "', '")', v => ({ type: 'link', href: 'u', title: v, children: [text('x')] })],
  ['attribute', '<m data-x="', '">x</m>', v => ({ type: 'metadataSpan', attrs: { dataAttrs: { x: v } }, children: [text('x')] })],
  ['committed literal', '`', '`', v => ({ type: 'inlineCode', value: v })],
  ['committed literal', '$`', '`$', v => ({ type: 'inlineMath', value: v })],
  ['literal', '^', '^', v => ({ type: 'sup', value: v })],
  ['literal', '~', '~', v => ({ type: 'sub', value: v })],
  ['literal', '<https://x.org/', '>', v => ({ type: 'autolink', kind: 'url', value: 'https://x.org/' + v })],
];

export function* carrierCases() {
  for (const [kind, open, close, node] of carriers) {
    for (const [left, right] of [['', 'b'], ['a', 'b'], ['a', '']]) {
      for (let run = 0; run <= 5; run++) {
        const payload = left + '\\'.repeat(run) + '|' + right;
        const row = '| ' + open + payload + close + ' |';
        const value = left + '\\'.repeat(Math.floor(run / 2)) + '|' + right;
        const literal = kind === 'literal' || kind === 'committed literal';
        const cells = run % 2 === 1 && (!literal || run === 1) ? [[node(value)]] : null;
        yield { row, width: 1, cells, pipeEscape: '\\'.repeat(run) + '|' };
        // At the matching split width an unfinished code, math, destination,
        // title or attribute is an inline error independently of the cell count.
        if (['text', 'committed literal', 'destination', 'title', 'attribute'].includes(kind)) {
          yield { row, width: 2, cells: kind === 'text' && !(run % 2) ? textCells(cutRow(row)) : null };
        }
      }
    }
  }
  // The cut precedes entity decoding and each cell starts with empty bracket state.
  for (const [entity, value] of [['&#124;', '|'], ['&#92;', '\\']]) {
    const row = '| [a' + entity + ' | b](u) |';
    yield { row, width: 2, cells: [[text('[a' + value)], [text('b](u)')]] };
  }
  for (const mark of ['^', '~']) {
    yield { row: '| x' + mark + 'a|b' + mark + ' |', width: 2, cells: [[text('x' + mark + 'a')], [text('b' + mark)]] };
  }
  const url = { type: 'autolink', kind: 'url', value: 'https://x.org/a' };
  yield { row: '| <https://x.org/a|b> |', width: 2, cells: [[text('<'), url], [text('b>')]] };
}

// Vary one row at a time so an opening failure cannot hide a body-row cut.
export function* edgeCases() {
  for (const indent of ['', ' ', '  ', '   ', '    ', '\t']) {
    for (const trailing of ['', ' ', '\t', ' \t']) {
      for (const position of ['head', 'separator', 'body']) {
        const shapes = position === 'separator' ? [[], [''], [':--:'], [':--:', ':--:']] : [[], [''], ['a'], ['a', 'b']];
        for (const fields of shapes) {
          const line = indent + '|' + fields.map(value => value + '|').join('') + trailing;
          const cut = cutRow(line);
          const width = Math.max(1, cut.length);
          const header = '|h'.repeat(width) + '|';
          const separator = '|-'.repeat(width) + '|';
          if (position === 'separator') {
            const confirms = cut.length > 0 && cut.every(field => field === ':--:');
            yield { lines: [header, line], blocks: [confirms ? 'table' : 'paragraph'],
              ...(confirms && { alignments: cut.map(() => 'center') }) };
          } else if (position === 'head') {
            yield { lines: [line, separator], blocks: [cut.length ? 'table' : 'paragraph'], head: textCells(cut) };
          } else {
            yield { lines: [header, separator, line], blocks: cut.length ? ['table'] : ['table', 'paragraph'],
              body: cut.length ? [textCells(cut)] : [] };
          }
        }
      }
    }
  }
}
