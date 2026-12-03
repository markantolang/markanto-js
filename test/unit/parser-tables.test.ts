import assert from 'node:assert/strict';
import test from 'node:test';
import { LineFacts } from '../../src/parser/line-facts.ts';
import { bracketRows, pipeRows } from '../helpers/bracket-rows.ts';
import { checkBracketSpelling } from '../helpers/bracket-spelling.ts';
import { workFor } from '../helpers/measure-work.ts';
import { format, parse, semanticDocumentEquals, validate, type Document } from '../../src/index.ts';
import { rowAlignments, rowCells } from '../../src/parser/tables.ts';
import { LineReader } from '../../src/source/index.ts';

function cells(source: string): string[] {
  const line = new LineReader(`${source}\n`).current!;
  return rowCells(new LineFacts(source, line.start, line.contentEnd, workFor(source)))!.spans.map((span) => source.slice(span.start, span.end));
}

test('the row tokenizer honours edge pipes and backslash pairs before a pipe', () => {
  assert.deepEqual(cells('| a | b |'), ['a', 'b']);
  assert.deepEqual(cells('a | b'), ['a', 'b']);
  assert.deepEqual(cells('| x\\|y | z |'), ['x\\|y', 'z']);
  assert.deepEqual(cells('| `a|b` | c |'), ['`a', 'b`', 'c']);
  assert.deepEqual(cells('| [t](http://x/a|b) | c |'), ['[t](http://x/a', 'b)', 'c']);
  for (const n of [1, 2, 3, 4]) {
    const value = 'x' + '\\'.repeat(n) + '|y';
    assert.deepEqual(cells('| ' + value + ' | z |'), n % 2 ? [value, 'z'] : [...value.split('|'), 'z']);
  }
  assert.deepEqual(cells('|  | x |'), ['', 'x']);
});

test('separator rows classify alignment and reject non-separator cells', () => {
  const parse2 = (row: string): (string | null)[] => {
    const line = new LineReader(`${row}\n`).current!;
    return [rowAlignments(row, line.start, line.contentEnd, workFor(row))].map((r) => (r === null ? null : r.join(',')));
  };
  assert.deepEqual(parse2('| --- | :--- | ---: | :---: |'), ['default,left,right,center']);
  assert.deepEqual(parse2('| -- | not |'), [null]);
});

test('a table needs a confirming separator; without one it is a paragraph', () => {
  const table = parse('| A | B |\n| --- | --- |\n| 1 | 2 |\n');
  assert.equal(table.status, 'ok');
  if (table.status === 'ok') assert.equal(table.document.children[0]?.type, 'table');

  const notTable = parse('| A | B |\n| 1 | 2 |\n');
  assert.equal(notTable.status, 'ok');
  if (notTable.status === 'ok') assert.equal(notTable.document.children[0]?.type, 'paragraph');
});

test('a body row with the wrong cell count is a syntax error', () => {
  for (const source of ['| A | B |\n| --- | --- |\n| 1 |\n', '| A | B |\n| --- | --- |\n| 1 | 2 | 3 |\n']) {
    const result = parse(source);
    assert.equal(result.status, 'invalid');
    if (result.status === 'invalid') assert.equal(result.diagnostics[0]?.category, 'syntax');
  }
});

test('`^` and `<` in a cell are ordinary literal content, never span geometry', () => {
  const result = parse('| A | B |\n| --- | --- |\n| ^ | < |\n');
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  const table = result.document.children[0]!;
  assert.equal(table.type, 'table');
  if (table.type !== 'table') return;
  assert.deepEqual(table.body[0]!.cells.map((cell) => cell.children), [
    [{ type: 'text', value: '^' }],
    [{ type: 'text', value: '<' }],
  ]);
});

test('an unmatched cell delimiter becomes literal text without losing the cell', () => {
  for (const source of [
    '| *oops | x |\n| --- | --- |\n',           // header cell
    '| a | b |\n| --- | --- |\n| c | *oops |\n', // body cell
  ]) {
    const result = parse(source);
    assert.equal(result.status, 'ok', source);
    if (result.status !== 'ok') continue;
    const formatted = format(result.document);
    assert.equal(formatted.status, 'ok');
    if (formatted.status === 'ok') assert.equal(parse(formatted.source, { strict: true }).status, 'ok');
    assert.equal(parse(source, { strict: true }).status, 'invalid');
  }
});

test('a separator confirms a header before inline tokens are read', () => {
  for (const separator of ['|---|', '|---|---|']) {
    const cut = parse('x `a|b`\n' + separator + '\n');
    assert.equal(cut.status, 'invalid');
    assert.match(cut.diagnostics[0]!.message!, /unclosed inline code.*\\\|/u);
  }

  // `<a|b@c.de>` is not an email autolink (`|` outside the alphabet), so the
  // pipe is a real delimiter — matching the inline scanner (M1).
  const emailish = parse('<a|b@c.de>\n|---|---|\n');
  assert.equal(emailish.status, 'ok');
  if (emailish.status === 'ok') {
    assert.equal(emailish.document.children[0]?.type, 'table');
    if (emailish.document.children[0]?.type === 'table') assert.equal(emailish.document.children[0].alignments.length, 2);
  }

  for (const source of [
    '| [t](/x?a\\|b) | y |\n| --- | --- |\n',
    '| `a\\|b` | y |\n| --- | --- |\n',
    '| <m data-x="</m>\\|x">z</m> | y |\n| --- | --- |\n',
    '| see <https://ex.com/a\\|b> | y |\n| --- | --- |\n',
  ]) {
    const result = parse(source);
    assert.equal(result.status, 'ok', source);
    if (result.status !== 'ok') continue;
    const table = result.document.children[0]!;
    assert.equal(table.type, 'table', source);
    if (table.type === 'table') assert.equal(table.alignments.length, 2, source);
    const formatted = format(result.document);
    assert.equal(formatted.status, 'ok');
    if (formatted.status === 'ok') {
      assert.equal(parse(formatted.source, { strict: true }).status, 'ok', `round-trip ${source}`);
    }
  }
});

test('a delimiter cutting a committed token reports how to keep its pipe', () => {
  for (const [content, diagnostic] of [
    ['`a|b`', 'unclosed inline code'],
    ['$`a|b`$', 'unclosed inline math'],
    ['<i>a|b</i>', 'unclosed inline wrapper'],
    ['<b>a|b</b>', 'unclosed inline wrapper'],
    ['<m lang=en>a|b</m>', 'unclosed metadata wrapper'],
    ['<m lang=en><i><m data-x=a\\|b>x</m></i>p|q</m>', 'unclosed metadata wrapper'],
    ['<m data-x=|>c</m>', 'unclosed resource opener'],
    ['<m data-x=a|b>c</m>', 'unclosed resource opener'],
    ['<m data-x="a|b">c</m>', 'unclosed resource opener'],
    ['[x]((a|b))', 'unclosed link destination'],
    ['[x](a|b)', 'unclosed link destination'],
    ['[x](a "t|u")', 'unclosed link destination'],
  ] as const) {
    const row = '| ' + content + ' |\n';
    for (const source of [row + '| --- |\n', '| a | b |\n| --- | --- |\n' + row]) {
      const read = parse(source);
      assert.equal(read.status, 'invalid', source);
      const error = read.diagnostics[0]!;
      assert.deepEqual([error.category, error.severity], ['syntax', 'error'], source);
      assert.ok(error.message?.includes(diagnostic), error.message);
      assert.ok(error.message?.includes('\\|'), error.message);
    }
  }
});

test('literal values containing a backslash before a pipe have no table spelling', () => {
  for (const [type, start, end] of [
    ['sup', '^', '^'], ['sub', '~', '~'], ['inlineCode', '`', '`'], ['inlineMath', '$`', '`$'], ['autolink', '<', '>'],
  ] as const) {
    const value = 'https://x.org/a';
    const table = (suffix: string): Document => {
      const literal = type === 'autolink' ? { type, kind: 'url' as const, value: value + suffix } : { type, value: value + suffix };
      return { type: 'document', footnotes: [], children: [{
        type: 'table', alignments: ['default'], body: [],
        head: { type: 'tableRow', cells: [{ type: 'tableCell', children: [{ type: 'em', children: [literal] }] }] },
      }] };
    };
    const good = table('|b');
    const bad = table('\\|b');
    const source = '| *' + start + value + '\\|b' + end + '* |\n| --- |\n';
    const written = format(good);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, source);
    for (const result of [format(bad), validate(bad), parse(source.replace('\\|', '\\\\\\|'))]) {
      assert.equal(result.status, 'invalid');
      assert.match(result.diagnostics[0]!.message!, /backslash directly before a pipe/u);
    }
  }
});

test('an error independent of a column delimiter keeps its own advice', () => {
  for (const row of ['a | `unclosed', '| a | `unclosed |', '| `unclosed | x |',
    '| [a](two words) | x |', '| $`a|b` |', '| https://x.org/`a | b` |']) {
    const read = parse(row + '\n| --- | --- |\n');
    assert.equal(read.status, 'invalid', row);
    assert.doesNotMatch(read.diagnostics[0]!.message!, /keep a pipe/u, row);
  }
});

test('a table interrupts a paragraph and normalises padding on a strict round-trip', () => {
  const parsed = parse('para\n| Name  | Value |\n|-------|------:|\n| Width | 100   |\n');
  assert.equal(parsed.status, 'ok');
  if (parsed.status !== 'ok') return;
  assert.deepEqual(parsed.document.children.map((child) => child.type), ['paragraph', 'table']);
  const formatted = format(parsed.document);
  assert.equal(formatted.status, 'ok');
  if (formatted.status !== 'ok') return;
  assert.equal(formatted.source, 'para\n\n| Name | Value |\n| --- | ---: |\n| Width | 100 |\n');
  const roundtrip = parse(formatted.source, { strict: true });
  assert.equal(roundtrip.status, 'ok');
  if (roundtrip.status === 'ok') {
    assert.deepEqual(semanticDocumentEquals(roundtrip.document, parsed.document), { status: 'ok', equal: true });
  }
});

test('row lookahead preserves label and quoted-tag boundaries in individual cells', () => {
  const result = parse('| [![x](u "")](v) | a |\n| --- | --- |');
  const table = result.document?.children[0];
  assert.equal(table?.type, 'table');
  assert.deepEqual(table.head.cells[0]?.children, [{
    type: 'link', href: 'v', children: [{ type: 'inlineImage', src: 'u', title: '', alt: [{ type: 'text', value: 'x' }] }],
  }]);

  // The cell cuts the quoted attribute before its closing quote in the following cell.
  const cut = parse('| <m lang=en> x <m data-x=" </m> | x"> |\n| --- | --- |');
  assert.equal(cut.status, 'invalid');
  assert.equal(cut.diagnostics[0]?.message, 'unclosed resource opener at the column delimiter — write `\\|` to keep a pipe in the cell');
});

test('a pipe cuts a footnote-shaped link before its destination is read', () => {
  for (const group of ['[^n](a|b)', '[^n](a "t|u")']) {
    assert.deepEqual(cells('| ' + group + ' | c |'), [...group.split('|'), 'c']);
    const table = parse('| ' + group.replace('|', '\\|') + ' | c |\n| --- | --- |').document?.children[0];
    assert.equal(table?.type, 'table');
    assert.equal(table.head.cells[0]?.children[0]?.type, 'link');
  }
  assert.deepEqual(cells('| [^n] (a | b) | c |'), ['[^n] (a', 'b)', 'c']);
});

test('each caret or tilde label keeps its link in headings and cells', () => {
  const links = ' [x^2](a),[x^3](b)';
  const heading = parse('#' + links).document?.children[0];
  const table = parse('|' + links + ' | c |\n|---|---|\n|[~a](u)|[~b](v)|').document?.children[0];
  assert.equal(heading?.type, 'heading');
  assert.equal(table?.type, 'table');
  for (const nodes of [heading.children, table.head.cells[0]!.children]) {
    assert.deepEqual(nodes.map(node => node.type === 'link' ? node.href : node.type), ['a', 'text', 'b']);
  }
  const compact = parse('|[~a](u)|[~b](v)|\n|---|---|').document?.children[0];
  assert.equal(compact?.type, 'table');
  assert.deepEqual(compact.head, table.body[0]);
  assert.deepEqual(compact.head.cells.map(cell => cell.children[0]), [
    { type: 'link', href: 'u', children: [{ type: 'text', value: '~a' }] },
    { type: 'link', href: 'v', children: [{ type: 'text', value: '~b' }] },
  ]);
});

function checkRowClosure(source: string, width: number): void {
  const read = parse(source);
  assert.equal(read.status, 'ok', source);
  const table = read.document.children[0];
  assert.equal(table?.type, 'table', source);
  assert.equal(table.head.cells.length, width, source);
  assert.equal(validate(read.document).status, 'ok', source);
  const written = format(read.document);
  assert.equal(written.status, 'ok', source);
  const strict = parse(written.source, { strict: true });
  assert.equal(strict.status, 'ok', written.source);
  assert.deepEqual(strict.document, read.document, written.source);
  checkBracketSpelling(written.source, strict);
  assert.deepEqual(format(strict.document), written);
}

test('rows of Text brackets, links and unpaired scripts close in every cell order', { timeout: 120_000 }, () => {
  for (const width of [2, 3]) for (const source of bracketRows(width)) checkRowClosure(source, width);
});

test('a pipe beside punctuation closes in Text, code, destinations, titles and attributes', { timeout: 120_000 }, () => {
  for (const { source, valid } of pipeRows()) {
    if (valid) checkRowClosure(source, 2);
    else assert.equal(parse(source).status, 'invalid', source);
  }
});

test('raw metadata openers use the cell attribute grammar in all wrapper lookups', () => {
  for (const [input, canonical] of [
    ['<m lang=en><i><m data-x=a\\|b>x</m></i></m>', '<m lang=en>*<m data-x=a\\|b>x</m>*</m>'],
    ['<m lang=en>`<m data-x=\\|>`\\</m></m>', '<m lang=en>`<m data-x=\\|>`</m></m>'],
    ['<m lang=en>&lt;m data-x=\\|></m>', '<m lang=en>&lt;m data-x=\\|></m>'],
  ] as const) {
    const row = (cell: string) => '| ' + cell + ' |\n| --- |\n';
    const read = parse(row(input));
    assert.equal(read.status, 'ok', input);
    const written = format(read.document);
    assert.equal(written.status, 'ok');
    assert.equal(written.source, row(canonical));
    assert.deepEqual(parse(row(canonical), { strict: true }).document, read.document);
  }
});

test('a bare URL decodes its escaped cell pipe before it takes angle brackets', () => {
  const read = parse('| https://x.org/a\\|b |\n| --- |\n');
  assert.equal(read.status, 'ok');
  const table = read.document.children[0];
  assert.equal(table?.type, 'table');
  assert.deepEqual(table.head.cells[0]?.children, [{ type: 'autolink', kind: 'url', value: 'https://x.org/a|b' }]);
});
