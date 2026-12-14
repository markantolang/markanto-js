import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse } from '../../src/index.ts';
import { importCommonMark, type ImportDiagnosticCategory, type ImportOptions } from '../../src/commonmark/index.ts';
import { documentFromMdast } from '../../src/commonmark/from-mdast.ts';
import { DiagnosticCollector } from '../../src/commonmark/diagnostics.ts';
import { runCompatibility } from '../compat/harness.ts';

interface ImportCase {
  readonly name: string;
  readonly source: string;
  readonly options?: ImportOptions;
  readonly expected?: string;
  readonly categories?: readonly string[];
}

const cases: readonly ImportCase[] = [
  { name: 'resolved reference', source: '[text][key]\n\n[key]: https://example.test "Title"\n', expected: '[text](https://example.test "Title")\n', categories: ['resolved'] },
  { name: 'unresolved reference', source: '[text][missing]\n', categories: [] },
  { name: 'nested lazy quote', source: '> outer\nlazy\n> > inner\n', expected: '> outer\n> lazy\n> > inner\n' },
  { name: 'an unstable quoted paragraph recovers as readable source text', source: '> x&#32;\n', expected: '> x\\&#32;\n', categories: ['unrepresentable'] },
  { name: 'Setext heading', source: 'Heading\n=======\n', expected: '# Heading\n', categories: ['normalised'] },
  { name: 'indented code', source: '    literal\n', expected: '```\nliteral\n```\n' },
  { name: 'fenced code keeps mdast meta', source: '~~~js title="a&amp;b" {#x}\nx\n~~~\n', expected: '```js title="a&b" {#x}\nx\n```\n', categories: [] },
  { name: 'meta with trailing spaces', source: '```js   x  \nx\n```\n', expected: '```js x\nx\n```\n', categories: [] },
  { name: 'meta with interior and trailing tabs', source: '```js\tx\ty\t\nx\n```\n', expected: '```js x\ty\nx\n```\n', categories: [] },
  { name: 'decoded edge blanks around nonbreaking space', source: '```js &#9;&#160;&#32;\nx\n```\n', expected: '```js \u00a0\nx\n```\n', categories: [] },
  { name: 'blank-only decoded meta', source: '```js &#32;&#9;\nx\n```\n', expected: '```js\nx\n```\n', categories: [] },
  { name: 'blank-only math meta', source: '```math &#9;\nx\n```\n', expected: '```math\nx\n```\n', categories: [] },
  { name: 'unrepresentable fence language keeps the literal source', source: '~~~a`b c\nx\n~~~\n', expected: '```\n~~~a`b c\nx\n~~~\n```\n', categories: ['unrepresentable'] },
  { name: 'backtick in tilde fence meta', source: '~~~js a`b\nx\n~~~\n', expected: '```js\nx\n```\n', categories: ['content-dropped'] },
  { name: 'line break in decoded meta', source: '```js x&#10;y\nx\n```\n', expected: '```js\nx\n```\n', categories: ['content-dropped'] },
  { name: 'carriage return at the edge of decoded meta', source: '```js x&#13; \nx\n```\n', expected: '```js\nx\n```\n', categories: ['content-dropped'] },
  { name: 'math fence drops meta', source: '```math title\nx\n```\n', expected: '```math\nx\n```\n', categories: ['content-dropped'] },
  { name: 'underscore thematic break', source: '_ _ _\n', expected: '---\n' },
  { name: 'padded thematic break', source: '*  *  *\n', expected: '---\n' },
  { name: 'trailing-space break', source: 'one  \ntwo\n', expected: 'one\\\ntwo\n' },
  { name: 'unordered marker normalization', source: '* one\n+ two\n', expected: '- one\n- two\n' },
  { name: 'ordered marker and visible deviation', source: '1) one\n3) three\n', expected: '1. one\n3. three\n' },
  { name: 'tight and loose list', source: '- one\n\n- two\n', expected: '- one\n- two\n' },
  { name: 'GFM table', source: '| a | b |\n| :- | -: |\n| c | d |\n' },
  { name: 'GFM task list', source: '- [ ] open\n- [x] done\n', expected: '- [ ] open\n- [x] done\n' },
  { name: 'strikethrough', source: '~~gone~~\n', expected: '~~gone~~\n' },
  { name: 'inline footnote', source: 'note[^n]\n\n[^n]: inline\n' },
  { name: 'numeric footnote identifier', source: 'note[^1]\n\n[^1]: numeric\n', expected: 'note[^1]\n\n[^1]: numeric\n' },
  { name: 'flattened footnote blocks', source: 'note[^n]\n\n[^n]: first\n\n    second\n', categories: ['source-structure-loss'] },
  ...['==', '++', '--'].map(d => ({
    name: `literal CommonMark ${d} across a soft break`, source: `${d}a\nb${d}\n`, expected: `\\${d}a\nb${d}\n`, categories: [],
  })),
  { name: 'literal empty brackets between soft breaks', source: 'a\n[]\nb\n', expected: 'a\n[]\nb\n', categories: [] },
  { name: 'raw inline HTML removed', source: '<span>x</span>\n', expected: 'x\n', categories: ['semantic-degradation', 'semantic-degradation'] },
  { name: 'raw HTML escaped', source: '<div>\nx\n</div>\n', options: { rawHtml: 'escape' }, categories: ['semantic-degradation'] },
  { name: 'CRLF and BOM', source: '\uFEFFHeading\r\n-------\r\n', expected: '## Heading\n' },
  { name: 'GFM literal autolink', source: 'https://example.test\n', expected: '<https://example.test>\n' },
];

for (const item of cases) {
  test(item.name, () => {
    const imported = importCommonMark(item.source, item.options);
    if (item.expected !== undefined) assert.equal(imported.markanto, item.expected);
    if (item.categories !== undefined) assert.deepEqual(imported.diagnostics.map((diagnostic) => diagnostic.category), item.categories);
    assertStable(imported.markanto);
  });
}

test('GFM pads short rows and reports the input location of each discarded cell', () => {
  const imported = importCommonMark('| a | b |\n| - | - |\n| c |\n| d | e | f | g |\n');
  assert.equal(imported.markanto, '| a | b |\n| --- | --- |\n| c |  |\n| d | e |\n');
  assert.deepEqual(imported.diagnostics.map(({ category, location }) => [category, location]), [
    ['content-dropped', { line: 4, column: 9, offset: 34 }],
    ['content-dropped', { line: 4, column: 13, offset: 38 }],
  ]);
  assertStable(imported.markanto);
});

for (const [type, spelling] of [['heading', '# Heading'], ['thematic break', '***']] as const) {
  test(`a ${type} in a list item keeps its source and position`, () => {
    const imported = importCommonMark(`- intro\n  ${spelling}\n  more\n`);
    const parsed = parse(imported.markanto, { strict: true });
    assert.equal(parsed.status, 'ok', imported.markanto);
    const list = parsed.document.children[0];
    assert.equal(list?.type, 'list');
    assert.deepEqual(list.items[0].children, ['intro', spelling, 'more'].map(value => ({
      type: 'paragraph', children: [{ type: 'text', value }],
    })));
    assert.deepEqual(imported.diagnostics.map(({ category, location }) => [category, location]),
      [['unrepresentable', { line: 2, column: 3, offset: 10 }]]);
    assert.match(imported.diagnostics[0]!.message, new RegExp(`${type}.*list item`, 'u'));
    assertStable(imported.markanto);
  });
}

test('a block in the introductory paragraph position keeps only its own source', () => {
  const imported = importCommonMark('- > quoted\n\n  more\n');
  assert.equal(imported.markanto, '- \\> quoted\n\n  more\n');
  assert.deepEqual(imported.diagnostics.map(({ category, location }) => [category, location]),
    [['unrepresentable', { line: 1, column: 3, offset: 2 }]]);
  assert.match(imported.diagnostics[0]!.message, /blockquote.*list item/u);
  assertStable(imported.markanto);
});

test('a misplaced Setext heading with unstable whitespace fits in one code span', () => {
  const imported = importCommonMark('- intro\n\n  title  \n  line\n  =====  \n');
  assert.equal(imported.markanto, '- intro\n\n  `title     line   =====  `\n');
  assert.deepEqual(imported.diagnostics.map(({ category }) => category), ['unrepresentable']);
  assertStable(imported.markanto);
});

test('a misplaced block with a blank source line fits in one literal paragraph', () => {
  const source = '- ```\n  a\n\n  b\n  ```\n';
  const imported = importCommonMark(source);
  const parsed = parse(imported.markanto, { strict: true });
  assert.equal(parsed.status, 'ok');
  const list = parsed.document.children[0];
  assert.equal(list?.type, 'list');
  assert.deepEqual(list.items[0].children, [
    { type: 'paragraph', children: [{ type: 'inlineCode', value: '```   a    b   ```' }] },
  ]);
  assert.deepEqual(imported.diagnostics.map(({ category, location }) => [category, location]),
    [['unrepresentable', { line: 1, column: 3, offset: 2 }]]);
  assertStable(imported.markanto);
});

test('a quote keeps a nested container as a literal paragraph at its own level', () => {
  // GFM has no container node. Supply the positioned block at the mdast boundary.
  const source = '> outer\n> > ::: note\n> > inner\n> > :::\n';
  const position = { start: { line: 2, column: 5, offset: 12 }, end: { offset: source.length - 1 } };
  const root = { type: 'root', children: [{ type: 'blockquote', children: [
    { type: 'paragraph', children: [{ type: 'text', value: 'outer' }] },
    { type: 'blockquote', children: [{
      type: 'container', form: 'fenced', containerType: 'note', title: null, position,
      children: [{ type: 'paragraph', children: [{ type: 'text', value: 'inner' }] }],
    }] },
  ] }] };
  const diagnostics = new DiagnosticCollector();
  const document = documentFromMdast(root, source, { rawHtml: 'drop' }, diagnostics);
  const formatted = format(document);
  assert.equal(formatted.status, 'ok');
  const parsed = parse(formatted.source, { strict: true });
  assert.equal(parsed.status, 'ok');
  const quote = parsed.document.children[0];
  assert.equal(quote?.type, 'quoteRegion');
  assert.deepEqual(quote.children, [
    { level: 1, block: { type: 'paragraph', children: [{ type: 'text', value: 'outer' }] } },
    { level: 2, block: { type: 'paragraph', children: [
      { type: 'text', value: '::: note' }, { type: 'softBreak' },
      { type: 'text', value: '> > inner' }, { type: 'softBreak' }, { type: 'text', value: '> > :::' },
    ] } },
  ]);
  assert.deepEqual(diagnostics.ordered().map(({ category, location }) => [category, location]),
    [['unrepresentable', position.start]]);
  assert.match(diagnostics.ordered()[0]!.message, /container.*quote/u);
});

test('a GFM footnote definition inside a quote is literal at its input position', () => {
  const imported = importCommonMark('> [^n]: example\n');
  assert.equal(imported.markanto, '> [^n\\]: example\n');
  assert.deepEqual(imported.diagnostics.map(({ category, location }) => [category, location]),
    [['unrepresentable', { line: 1, column: 3, offset: 2 }]]);
  assert.match(imported.diagnostics[0]!.message, /footnoteDefinition.*quote/u);
  assertStable(imported.markanto);
});

test('a quoted definition reports its own location only when unused', () => {
  const imported = importCommonMark('[link][used]\n\n> kept\n>\n> [unused]: /a\n> [used]: /b\n');
  assert.equal(imported.markanto, '[link](/b)\n\n> kept\n');
  assert.deepEqual(imported.diagnostics.map(({ category, location }) => [category, location]), [
    ['resolved', { line: 1, column: 1, offset: 0 }],
    ['source-structure-loss', { line: 5, column: 3, offset: 25 }],
  ]);
  assert.match(imported.diagnostics[1]!.message, /unused link definition \[unused\]/u);
  assertStable(imported.markanto);
});

test('an unresolved reference remains literal and never becomes a link', () => {
  const imported = importCommonMark('[text][missing]\n');
  const result = parse(imported.markanto, { strict: true });
  assert.equal(result.status, 'ok');
  if (result.status === 'ok') {
    const paragraph = result.document.children[0];
    assert.equal(paragraph?.type, 'paragraph');
    assert.equal(paragraph?.type === 'paragraph' && paragraph.children.some((child) => child.type === 'link'), false);
  }
});

test('every live import-only compatibility case imports to stable strict Markanto', () => {
  const importedCases = runCompatibility().filter((result) => result.status === 'import-only');
  assert.ok(importedCases.length > 0);
  for (const item of importedCases) {
    assert.doesNotThrow(() => assertStable(importCommonMark(item.case.markdown).markanto), `${item.case.example ?? item.case.id}: ${item.case.section}`);
  }
});

test('the importer has no failure variant across the complete vendored baseline', () => {
  let documentFallbacks = 0;
  for (const item of runCompatibility()) {
    const imported = importCommonMark(item.case.markdown);
    if (imported.diagnostics.some((diagnostic) => diagnostic.message.includes('combination with no canonical Markanto form'))) documentFallbacks += 1;
    assert.doesNotThrow(() => assertStable(imported.markanto), `${item.case.example ?? item.case.id}: ${item.case.section}`);
  }
  assert.equal(documentFallbacks, 0);
});

test('wide inline content imports without exceeding the argument limit of Node', { timeout: 120_000 }, () => {
  // 139,999 inline nodes, moved as a whole where a footnote is flattened or a multiline wrapper is removed.
  const wide = Array.from({ length: 70_000 }, () => '`c`').join(' ');
  for (const markdown of [`x[^n]\n\n[^n]: ${wide}\n`, `*${wide}\\\nz*\n`]) {
    assert.doesNotThrow(() => importCommonMark(markdown), markdown.slice(0, 12));
  }
});

test('unrepresentable wrappers and leading committed tokens recover locally', () => {
  const wrapper = importCommonMark('before *(*inside*)* after\n');
  assert.match(wrapper.markanto, /before/u);
  assert.match(wrapper.markanto, /inside/u);
  assert.match(wrapper.markanto, /after/u);
  assert.ok(wrapper.diagnostics.some((diagnostic) => diagnostic.category === 'semantic-degradation'));

  // A leading list-marker-shaped token in a paragraph now round-trips as an
  // escaped paragraph (Core formatter guards it); no code-fence recovery.
  const marker = importCommonMark('kept\n\n1234567890. literal\n\nkept too\n');
  assert.match(marker.markanto, /kept/u);
  assert.match(marker.markanto, /1234567890\\\. literal/u);
  assert.match(marker.markanto, /kept too/u);
  assert.equal(marker.markanto.includes('```'), false);
  assertStable(marker.markanto);

  // A construct with no canonical Markanto surface still recovers locally as
  // fenced code, leaving the surrounding blocks intact.
  const fenced = importCommonMark('kept\n\n> > > deep\nlazy\n\nkept too\n');
  assert.match(fenced.markanto, /kept/u);
  assert.match(fenced.markanto, /kept too/u);
  assert.ok(fenced.diagnostics.some((diagnostic) => diagnostic.category === 'unrepresentable'));
  assertStable(fenced.markanto);
});

test('the import diagnostic categories each have a live trigger', () => {
  const triggers: Readonly<Record<ImportDiagnosticCategory, readonly [string, ImportOptions?]>> = {
    normalised: ['Heading\n=======\n'],
    resolved: ['[text][key]\n\n[key]: https://example.test\n'],
    'source-structure-loss': ['[unused]: /target\n'],
    'semantic-degradation': ['<div>literal</div>\n', { rawHtml: 'escape' }],
    'content-dropped': ['<script>discarded()</script>\n'],
    unrepresentable: ['kept\n\n> > > deep\nlazy\n\nkept too\n'],
  };
  for (const [category, [source, options]] of Object.entries(triggers)) {
    const imported = importCommonMark(source, options);
    assert.ok(imported.diagnostics.some((diagnostic) => diagnostic.category === category), category);
    assertStable(imported.markanto);
  }
});

function assertStable(source: string): void {
  const parsed = parse(source, { strict: true });
  assert.equal(parsed.status, 'ok', JSON.stringify(parsed.diagnostics));
  if (parsed.status !== 'ok') return;
  const formatted = format(parsed.document);
  assert.equal(formatted.status, 'ok');
  if (formatted.status === 'ok') assert.equal(formatted.source, source);
}
