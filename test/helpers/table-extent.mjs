// A labelled line already has an owner, block kind, and (where applicable) cell count.
// Recognise the separator from its source. Use the labels to decide which block takes each line.
function markerCount(source) {
  if (!source.includes('|')) return 0;
  const cells = source.replace(/[ \t]+$/u, '').replace(/^ {1,3}\|/u, '|').split('|');
  if (cells[0] === '') cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells.every(cell => /^[ \t]*:?-+:?[ \t]*$/u.test(cell)) ? cells.length : 0;
}

export function extent(owner, header, separator, body = []) {
  const width = separator.owner === header.owner ? markerCount(separator.source) : 0;
  if (header.early || !header.width || !width) {
    const first = header.early ?? header.fallback ?? 'paragraph';
    const second = separator.fallback ?? 'paragraph';
    return separator.owner !== owner || first === second ? [first] : [first, second];
  }
  if (header.width !== width) return 'syntax';
  const rows = [header.width];
  let id = '';
  const siblings = [];
  for (const [index, line] of body.entries()) {
    if (line.owner !== owner || line.blank) break;
    if (line.postfix) {
      if (!['document', 'lined', 'fenced'].includes(owner)) return 'semantic';
      id = '#t';
      break;
    }
    if (line.block || !line.width) {
      if (line.block === 'heading' && owner === 'item') return 'semantic';
      siblings.push(line.block ?? 'paragraph');
      break;
    }
    const next = body[index + 1];
    const marker = next?.owner === owner && markerCount(next.source);
    if (marker) {
      if (marker !== line.width) return 'syntax';
      siblings.push('table(' + marker + ')');
      break;
    }
    if (line.width !== header.width) return 'syntax';
    rows.push(line.width);
  }
  return ['table(' + rows.join(',') + ')' + id, ...siblings];
}

const widths = [1, 2, 3];
const row = (width, field) => '|' + Array(width).fill(field).join('|') + '|';
const separator = (owner, width) => ({ owner, width, source: row(width, '-') });

export function* extentCases(owner) {
  for (const width of widths) {
    const header = { owner, width, source: row(width, 'H') };
    const candidates = [header];
    if (width === 1) candidates.push({ owner, width: 0, source: 'H' }, { owner, width: 0, source: '|' },
      { owner, width: 2, source: '![x|y](u)', fallback: 'imageBlock' });
    if (width === 1 && owner === 'document') candidates.push(
      { owner, early: 'heading', source: '# x|y' }, { owner, early: 'list', source: '- x|y' },
      { owner, early: 'quoteRegion', source: '> x|y' }, { owner, early: 'commentBlock', source: '<!-- x|y -->' });
    const successors = [...widths.map(n => separator(owner, n)), { owner, source: '- | -', fallback: 'list' }, ...[
      '|-: :|', ' | :--: |', '|-||-|', '|-:|:-|', '|\t-\t|', '|:|', ' |-x|', '|',
    ].map(source => ({ owner, source }))];
    for (const start of candidates) {
      for (const end of successors) {
        yield { source: [start.source, end.source], expected: extent(owner, start, end) };
      }
    }

    const end = separator(owner, width);
    const tails = [
      { blank: true, source: '' }, { postfix: true, source: '{#t}' },
      { source: 'ordinary' }, { source: 'only\\|literal' }, { source: '|' },
      ...widths.map(n => ({ width: n, source: row(n, 'b') })),
      ...['x', 'x|y', 'x|y|z'].flatMap(text => [
        { block: 'heading', source: '# ' + text },
        { block: 'imageBlock', source: '![' + text + '](u)' },
        { block: 'commentBlock', source: '<!-- ' + text + ' -->' },
        { block: 'codeBlock', source: '~~~ ' + text + '\nz\n~~~' },
      ]),
    ];
    if (owner === 'document') {
      tails.push({ block: 'footnoteDefinition', source: '[^n]: x|y' });
      for (const text of ['x', 'x|y', 'x|y|z']) tails.push(
        { block: 'list', source: '- ' + text }, { block: 'quoteRegion', source: '> ' + text },
        { block: 'container', source: '::: Box ' + text + '\nx\n:::' },
        { block: 'container', source: 'Box ' + text + '\n___\n\nx\n___' });
    }
    for (const n of widths) tails.push(separator(owner, n), [{ width: n, source: row(n, 'H') }, separator(owner, n)]);
    for (const tail of tails) {
      // Inspect a declined line both immediately and after a full-width data row.
      for (const prefix of [[], [{ owner, width, source: row(width, 'a') }]]) {
        const lines = Array.isArray(tail) ? tail : [tail];
        const body = [...prefix, ...lines.map(line => ({ owner, ...line }))];
        yield { source: [header.source, end.source, ...body.map(line => line.source)],
          expected: extent(owner, header, end, body) };
      }
    }
  }
}
