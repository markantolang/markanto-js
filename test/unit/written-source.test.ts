import assert from 'node:assert/strict';
import test from 'node:test';
import type { Document, Em, Inline, FootnoteDefinition, ResourceBudget } from '../../src/ast.ts';
import { format, parse, validate, InternalRangeError, DEFAULT_MAX_FRAMES, DEFAULT_MAX_PREFIX_UNITS, DEFAULT_MAX_TOTAL_MATRIX_SLOTS } from '../../src/index.ts';
import { LineCursor } from '../../src/source/lines.ts';
import { WrittenRun } from '../../src/formatter/run.ts';
import { sweepPieces } from '../../src/formatter/sweep.ts';
import { writeDocument, writerAt, type WritingRecord } from '../../src/formatter/write.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { checkShape } from '../../src/validator/shape.ts';
import { checkBracketSpelling } from '../helpers/bracket-spelling.ts';
import { staircase } from '../helpers/writer-families.ts';
import { doc, heading, paragraph, quoteBlock, quoteRegion, text } from '../helpers/ast-builders.ts';
import { paragraphText, withWritingFaults } from '../helpers/writer-seam.ts';

function rejected(document: Document, reason: RegExp, budget: ResourceBudget = {}): void {
  for (const result of [format(document, budget), validate(document, { resourceBudget: budget })]) {
    assert.equal(result.status, 'invalid');
    assert.ok(!('source' in result));
    const error = result.diagnostics.find(d => d.severity === 'error');
    assert.equal(error?.category, 'semantic');
    assert.equal(error.range, undefined);
    assert.match(error.message!, reason);
  }
}

test('a literal link opener leaves the next cell visible', () => {
  written(doc([{ type: 'table', alignments: ['default', 'default'], head: {
    type: 'tableRow', cells: ['[', '](u)'].map(value => ({ type: 'tableCell', children: [text(value)] })),
  }, body: [] }]), '| [ | ](u) |\n| --- | --- |\n');
});

test('malformed and complete destination spellings in later cells stay literal', () => {
  const source = '| [ | ](x | ](u) |\n| --- | --- | --- |\n';
  const read = parse(source);
  assert.equal(read.status, 'ok');
  written(read.document, source);
});

test('canonical backticks in separate destinations stay in their cells', () => {
  const source = '| [a](\\`) | [b](\\`) |\n| --- | --- |\n';
  const read = parse(source);
  assert.equal(read.status, 'ok');
  const canonical = source.replaceAll('\\`', '`');
  written(read.document, canonical);
});

test('scripts in later cells leave earlier Text brackets free', () => {
  for (const value of ['](u)', ']x']) {
    const source = '| [ | ^' + value + '^ |\n| --- | --- |\n';
    const tree = doc([{ type: 'table', alignments: ['default', 'default'], head: { type: 'tableRow', cells: [
      { type: 'tableCell', children: [text('[')] }, { type: 'tableCell', children: [{ type: 'sup', value }] },
    ] }, body: [] }]);
    written(tree, source);
  }
  for (const header of [
    '| [ | ^]x^ | [ | ^](u)^ |',
    '| [ | ^][x^ | [ | ^](u)^ |',
    '| ^a[b^ | [ | ] | ](u) |',
    '| [ | ^](<a^ | [ | ^>)](u)^ |',
    // A literal destination in the first cell still takes the local bracket escape.
    '| [^a\\](x) | ^](u)^ | x | y |',
  ]) {
    const source = header + '\n| --- | --- | --- | --- |\n';
    const read = parse(source);
    assert.equal(read.status, 'ok');
    assert.equal(read.document.children[0]?.type, 'table');
    checkBracketSpelling(source, read);
    written(read.document, source);
  }
});

test('the download wrapper protects a literal closer in its label', () => {
  written(doc([{ type: 'downloadBlock', href: 'f.zip', label: [text('the </m> tag')] }]),
    '<m download>[the &lt;/m> tag](f.zip)</m>\n');
});

test('a literal tag whose quoted attribute was escaped needs no tag-balancing reference', () => {
  written(doc([paragraph([{ type: 'metadataSpan', attrs: { lang: 'en' }, children: [text('<m data-x="*a">')] }])]),
    '<m lang=en>\\<m data-x="\\*a"></m>\n');
});

test('a raw wrapper closer in an atomic resource label has no canonical spelling', () => {
  rejected(doc([{ type: 'audioBlock', src: 'u', label: [{ type: 'inlineMath', value: '</m>' }] }]), /invalid resource label/u);
  rejected(doc([{ type: 'embedBlock', target: 'u', label: [{ type: 'sup', value: '</m>' }] }]), /invalid resource label/u);
});

/** The writer asks the reader what begins at each position: these trees have a spelling that reads back. */
function written(document: Document, source: string): void {
  assert.deepEqual(format(document), { status: 'ok', source, diagnostics: [] });
  assert.equal(validate(document).status, 'ok');
  for (const strict of [false, true]) {
    const read = parse(source, { strict });
    assert.equal(read.status, 'ok', source);
    assert.deepEqual(read.document, document);
  }
}

test('a literal opener before a strong span is escaped, whatever stands between them', () => {
  written(doc([paragraph([text('__'), { type: 'inlineCode', value: 'c' }, { type: 'strong', children: [text('d')] }])]),
    '\\__`c`**d**\n');
});

test('an escape before a triple hyphen stays where the reader would close an obsolete span', () => {
  const source = 'p\n\\*\\--`|`>>1.\n\\|---\n\\--`|`---[x\n';
  const read = parse('p\n*--`|`>>1.\n\\|---\n\\--`|`---[x\n');
  assert.equal(read.status, 'ok');
  written(read.document, source);
});

test('an underscore after the underscores of a strong emphasis needs no escape', () => {
  written(doc([paragraph([{ type: 'em', children: [{ type: 'strong', children: [text('_b')] }] }])]), '*___b__*\n');
});

test('a star in a caption is escaped where the written text lets it close', () => {
  written(doc([{ type: 'imageBlock', src: 'u', alt: [], caption: [
    { type: 'em', children: [{ type: 'mark', children: [text('t*_')] }] },
  ] }]), '![](u)\\\n**==t\\*\\_==**\n');
});

test('escaping one heading suffix exposes an earlier suffix', () => {
  written(doc([heading(1, [text('a {#b {#c}')])]), '# a \\{#b \\{#c}\n');
  written(doc([heading(1, [text('{#c}')], { id: 'real' })]), '# {#c} {#real}\n');
});

test('the final brace of a heading is a reference where a suffix opener before it cannot be escaped', () => {
  // ` {#` in code or in a link title is no Text, and no escape hides it. With a plain `}` at its end, the line
  // would end in an ID suffix (§5.1).
  const code: Inline = { type: 'inlineCode', value: 'a {#b' };
  written(doc([heading(1, [code, text('}')])]), '# `a {#b`&rcub;\n');
  written(doc([heading(1, [{ type: 'link', href: 'u', title: 'a {#b', children: [text('x')] }, text('}')])]),
    '# [x](u "a {#b")&rcub;\n');
  written(doc([heading(1, [text('a {#x '), code, text(' }')])]), '# a {#x `a {#b` &rcub;\n');
  // A brace that ends no suffix, a suffix opener of Text and a real ID keep their spelling.
  written(doc([heading(1, [text('a}')])]), '# a}\n');
  written(doc([heading(1, [code, text('}x')])]), '# `a {#b`}x\n');
  written(doc([heading(1, [text('a {#b}')])]), '# a \\{#b}\n');
  written(doc([heading(1, [code, text('}')], { id: 'real' })]), '# `a {#b`} {#real}\n');
});

test('a record names the node that wrote each line, with its line ending', () => {
  // The definition moves to the end. The sublist makes the writer replace the line of `a |`, which that paragraph
  // still wrote. Marker lines and the lines between blocks belong to the node that holds them.
  const source = ['p[^n]', '', '[^n]: x', '{#d}', '', '- a \\|', '  - |', '', '> a', '>', '> b', '',
    'note T', '___', '', 'c', '___', '', ':::', 'e', '--', 'f', '', 'g', ':::', ''].join('\n');
  const read = parse(source);
  assert.equal(read.status, 'ok');
  const record: WritingRecord = { chunks: [], writers: [] };
  const candidate = writeDocument(read.document, new InlineWork(Infinity), undefined, record);
  assert.equal(candidate.status, 'ok');
  let offset = 0;
  const lines = candidate.source.split('\n').map(line => {
    const writer = writerAt(record, offset);
    assert.equal(writerAt(record, offset + line.length), writer, 'the line ending of ' + line);
    offset += line.length + 1;
    if (writer === undefined) return 'end of output';
    const name = 'type' in writer && writer.type === 'paragraph' ? paragraphText(writer as Document['children'][number]) : undefined;
    return `${name ?? (writer as { type: string }).type}: ${line}`;
  });
  assert.deepEqual(lines, [
    'paragraph: p[^n]', 'document: ',
    'a |: - a \\|', '|:   - |', 'document: ',
    'a: > a', 'quoteRegion: >', 'b: > b', 'document: ',
    'container: note T', 'container: ___', 'container: ', 'c: c', 'container: ___', 'document: ',
    'container: :::', 'e: e', 'container: --', 'f: f', 'container: ', 'g: g', 'container: :::', 'document: ',
    'footnoteDefinition: [^n]: x', 'footnoteDefinition: {#d}',
    'end of output',
  ]);
});

test('the writer counts each open quote level, including inside another block', () => {
  const document = staircase(DEFAULT_MAX_FRAMES + 1);
  assert.equal(checkShape(document).status, 'resource');
  assert.equal(checkShape(staircase(DEFAULT_MAX_FRAMES)).status, 'ok');
  for (const result of [format(document), validate(document)]) {
    assert.equal(result.status, 'resource');
    assert.equal(result.diagnostics[0]?.category, 'resource');
  }
  const mixed = parse('- x\n\n  > a\n  > > b\n');
  assert.equal(mixed.status, 'ok');
  assert.equal(format(mixed.document, { maxFrames: 3 }).status, 'ok');
  assert.equal(format(mixed.document, { maxFrames: 2 }).status, 'resource');
});

test('the writer charges quote prefixes before returning the source', () => {
  // Reuse one prefix on many blank lines. Charging only its construction
  // would miss nearly all the units consumed by this literal.
  const steps = staircase(128).children[0]!;
  assert.equal(steps.type, 'quoteRegion');
  const document = doc([quoteRegion([...steps.children, quoteBlock(128, {
    type: 'codeBlock', value: '\n'.repeat(1024),
  })])]);
  const unlimited = writeDocument(document, new InlineWork(Infinity));
  assert.equal(unlimited.status, 'ok');
  const limited = writeDocument(document, new InlineWork(unlimited.source.length - 1));
  assert.equal(limited.status, 'resource');
  for (const result of [format(staircase(16_000)), validate(staircase(16_000))]) {
    assert.equal(result.status, 'resource');
  }
});

test('a dense 2 MiB document shares the default node policy on both sides', { timeout: 120_000 }, () => {
  const line = '# ' + '12345678901234567890123456789012345' + '\n\n';
  const source = line.repeat(Math.ceil(2 ** 21 / line.length)).trimEnd() + '\n';
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok');
  assert.ok(parsed.document.children.length * 2 > 100_000);
  assert.equal(validate(parsed.document).status, 'ok');
  const formatted = format(parsed.document);
  assert.equal(formatted.status, 'ok');
  assert.equal(formatted.source, source);
});

test('source byte and node limits apply to the candidate reading', () => {
  const tree = doc([paragraph([text('é')])]);
  assert.equal(format(tree, { maxNodes: 2, maxSourceBytes: 3 }).status, 'ok');
  for (const budget of [{ maxNodes: 1 }, { maxSourceBytes: 2 }]) {
    const written = format(tree, budget);
    assert.equal(written.status, 'resource');
    assert.deepEqual(validate(tree, { resourceBudget: budget }), written);
    assert.equal(written.diagnostics[0]?.range, undefined);
  }
});

test('a document can contain equal subtrees, each with its own nodes', () => {
  const span: Em = { type: 'em', children: [text('x')] };
  const tree = doc([paragraph([span, text(' '), structuredClone(span)])]);
  assert.equal(validate(tree).status, 'ok');
  assert.equal(format(tree).status, 'ok');
  span.children.push(span);
  rejected(tree, /a node appears twice in the document/u);
});

test('the shape walk rejects a shared subtree within a linear node budget', () => {
  const depth = 64;
  let node: Inline = text('x');
  for (let i = 0; i < depth; i++) node = { type: 'em', children: [node, node] };
  const tree = doc([paragraph([node])]);
  // One paragraph, the path to the leaf and the first repeated leaf.
  rejected(tree, /a node appears twice in the document/u, { maxNodes: depth + 3 });
  rejected(tree, /a node appears twice in the document/u);
});

test('the shape walk counts shared arrays, quote entries and attribute records as repeated objects', () => {
  const reason = /a node appears twice in the document/u;
  const empty: [] = [];
  rejected(doc(empty, empty), /document.footnotes repeats an array/u);
  const entry = quoteBlock(1, paragraph([text('x')]));
  rejected(doc([quoteRegion([entry, entry])]), reason);
  const attrs = { lang: 'en', dataAttrs: { key: 'v' } };
  const shared = { lang: 'en' };
  rejected(doc([{ type: 'imageBlock', src: 'a', alt: [], attrs: shared },
    { type: 'imageBlock', src: 'b', alt: [], attrs: shared }]), /imageBlock.attrs repeats an attribute record/u);
  rejected(doc([{ type: 'imageBlock', src: 'a', alt: [], attrs },
    { type: 'imageBlock', src: 'b', alt: [], attrs: { ...attrs } }]), /imageBlock.attrs.dataAttrs repeats/u);
});

test('the shape walk takes only plain records and arrays, so no later walk reads a field it did not check', () => {
  // A quote entry whose prototype spells a link: its own fields are a valid entry.
  const entry = Object.assign(Object.create({ type: 'link', href: '#phantom' }), quoteBlock(1, paragraph([text('x')])));
  rejected(doc([quoteRegion([entry])]), /quote block must be a plain object/u);
  class Node { type = 'text'; value = 'x'; }
  rejected(doc([paragraph([new Node() as Inline])]), /paragraph.children entries must be plain/u);
  // No field of a child is read before the child is known to be plain: an inherited getter never runs.
  const trap = Object.create({ get type(): string { throw new Error('read before the check'); } }) as Inline;
  rejected(doc([paragraph([trap])]), /paragraph.children entries must be plain/u);
  rejected(doc([quoteRegion([quoteBlock(1, trap as never)])]), /quote block entries must be plain/u);
  const table = parse('| a |\n| - |\n');
  assert.equal(table.status, 'ok');
  if (table.status !== 'ok') return;
  class Alignments extends Array<unknown> {}
  const tree = structuredClone(table.document) as unknown as { children: [{ alignments: unknown[] }] };
  tree.children[0].alignments = Alignments.from(tree.children[0].alignments);
  rejected(tree as unknown as Document, /table.alignments must be a plain array/u);
  class Blocks extends Array<unknown> {}
  rejected(doc(Blocks.from([paragraph([text('x')])]) as Document['children']), /document.children must be a plain array/u);
  rejected(doc([{ type: 'imageBlock', src: 'a', alt: [], attrs: Object.create({ lang: 'en' }) }]),
    /imageBlock.attrs must be a plain object/u);
  rejected(doc([{ type: 'imageBlock', src: 'a', alt: [], attrs: { dataAttrs: Object.create({ key: 'v' }) } }]),
    /imageBlock.attrs.dataAttrs must be a plain object/u);
  // A record without any prototype is plain data too.
  assert.equal(validate(doc([Object.assign(Object.create(null), paragraph([text('x')]))])).status, 'ok');
});

test('both sides count the prefixes of written lines at the exact limit', () => {
  for (const [source, units] of [
    ['>a\n># b\n', 5], // The canonical blank line between the blocks carries ">".
    ['> a\n>>b\n', 6],
    ['+ [X] p\n  q\n', 8],
    ['- top\n    - nested\n', 6],
    ['- top\n\n  > ```\n  > x\n  >\n  > ```\n', 17],
    ['> <!--a\n>\n> b-->\n', 5],
    ['> a\n\n> b\n', 4],
  ] as const) {
    const read = parse(source);
    assert.equal(read.status, 'ok', source);
    for (const [maxPrefixUnits, expected] of [[units, 'ok'], [units - 1, 'resource']] as const) {
      const budget = { maxPrefixUnits };
      for (const result of [parse(source, { resourceBudget: budget }), validate(read.document, { resourceBudget: budget }),
        format(read.document, budget)]) assert.equal(result.status, expected, JSON.stringify(source));
    }
  }
});

test('prefix measurement stops a document one unit over before the writer starts', () => {
  const block = quoteRegion([quoteBlock(1, paragraph([text('x')]))]);
  const tree = doc([heading(1, [text('')]), block]);
  assert.equal(format(tree, { maxPrefixUnits: 2 }).status, 'invalid');
  const limited = format(tree, { maxPrefixUnits: 1 });
  assert.equal(limited.status, 'resource');
  assert.match(limited.diagnostics[0]!.message!, /prefix/u);
});

test('default prefix budget includes empty literal lines on a deep quote level', () => {
  const quote = staircase(1000).children[0]!;
  assert.equal(quote.type, 'quoteRegion');
  const tree = doc([quoteRegion([...quote.children, quoteBlock(1000, { type: 'codeBlock', value: '\n'.repeat(600) })])]);
  // A missing staircase is a semantic fault. Its small tree still needs work
  // for every literal prefix to reach the reading that diagnoses the level.
  rejected(doc([quoteRegion([quoteBlock(1000, { type: 'codeBlock', value: '\n'.repeat(128) })])]), /invalid quote region/u);
  const raised = { maxPrefixUnits: DEFAULT_MAX_PREFIX_UNITS * 1.5 };
  const written = format(tree, raised);
  assert.equal(written.status, 'ok');
  assert.equal(parse(written.source, { resourceBudget: raised }).status, 'ok');
  for (const result of [parse(written.source), validate(tree), format(tree)]) {
    assert.equal(result.status, 'resource');
    assert.match(result.diagnostics[0]!.message!, /prefix/u);
  }
});

test('Grids share the document slot limit across ordinary blocks and containers', () => {
  const grid = ':::\nx\n--\n<\n==\n^\n--\n^\n:::\n';
  const source = grid + '\n___\n\n' + grid + '___\n';
  const read = parse(source);
  assert.equal(read.status, 'ok');
  for (const [maxTotalMatrixSlots, expected] of [[8, 'ok'], [7, 'resource']] as const) {
    const budget = { maxMatrixSlots: 4, maxTotalMatrixSlots };
    for (const result of [parse(source, { resourceBudget: budget }), format(read.document, budget),
      validate(read.document, { resourceBudget: budget })]) assert.equal(result.status, expected);
  }
});

test('an explicit per-Grid allowance raises the default total and an explicit total wins', { timeout: 120_000 }, () => {
  const columns = 400;
  const rows = Math.floor(DEFAULT_MAX_TOTAL_MATRIX_SLOTS / columns) + 1;
  const raised = { maxMatrixSlots: columns * rows };
  const row = 'x\n' + '--\n<\n'.repeat(columns - 1);
  const large = ':::\n' + Array<string>(rows).fill(row).join('==\n') + ':::\n';
  const read = parse(large, { resourceBudget: raised });
  assert.equal(read.status, 'ok');
  assert.equal(format(read.document, raised).status, 'ok');
  assert.equal(validate(read.document, { resourceBudget: raised }).status, 'ok');

  const source = ':::\nx\n--\n<\n:::\n';
  const small = parse(source);
  assert.equal(small.status, 'ok');
  for (const [budget, field] of [
    [{ ...raised, maxTotalMatrixSlots: 1 }, 'maxTotalMatrixSlots'],
    [{ maxMatrixSlots: 1, maxTotalMatrixSlots: 2 }, 'maxMatrixSlots'],
  ] as const) {
    for (const result of [parse(source, { resourceBudget: budget }), format(small.document, budget),
      validate(small.document, { resourceBudget: budget })]) {
      assert.equal(result.status, 'resource');
      assert.ok(result.diagnostics[0]?.message?.includes(field));
    }
  }
});

test('the byte budget stops output before a later unspellable block or definition', () => {
  const bad = heading(1, [text('')]);
  const tree = doc([paragraph([text('😀')]), bad]);
  const note = (identifier: string): FootnoteDefinition => ({ type: 'footnoteDefinition' as const, identifier, children: [text('é')] });
  const notes = doc([], [note('a'), { ...note('b'), children: [text('')] }]);
  for (const document of [tree, notes]) {
    const budget = { maxSourceBytes: 3 };
    assert.equal(format(document).status, 'invalid');
    for (const result of [format(document, budget), validate(document, { resourceBudget: budget })]) {
      assert.equal(result.status, 'resource');
      assert.match(result.diagnostics[0]!.message!, /source byte/u);
    }
  }
});

test('emitted line separators and footnote carriers debit the writer work counter', () => {
  const steps = (tree: Document) => {
    const work = new InlineWork(Infinity);
    const result = writeDocument(tree, work);
    assert.equal(result.status, 'ok');
    return work.steps;
  };
  assert.equal(steps(doc([{ type: 'horizontalRule' }, { type: 'horizontalRule' }])), '---\n\n---\n'.length);
  const notes = (identifier: string) => doc([], [{ type: 'footnoteDefinition', identifier, children: [text('x')] }]);
  assert.equal(steps(notes('abcdef')) - steps(notes('a')), 5);
});

test('implementation range assertions escape the reader and writer resource handlers', () => {
  const peek = LineCursor.prototype.peek;
  try {
    LineCursor.prototype.peek = function () { return peek.call(this, -1); };
    assert.throws(() => parse('hello'), InternalRangeError);
  } finally {
    LineCursor.prototype.peek = peek;
  }
  const run = new WrittenRun(0);
  assert.throws(() => run.replace(0, 0, 'x', 0), { name: 'InternalRangeError' });
  const prepend = WrittenRun.prototype.prepend;
  try {
    WrittenRun.prototype.prepend = function (value, owner, open) {
      this.rewind(0);
      prepend.call(this, value, owner, open);
    };
    // Ordinary Text needs no growing run. A literal opener still needs the sweep.
    assert.deepEqual(format(doc([paragraph([text('x')])])), { status: 'ok', source: 'x\n', diagnostics: [] });
    assert.throws(() => format(doc([paragraph([text('*x')])])), InternalRangeError);
  } finally {
    WrittenRun.prototype.prepend = prepend;
  }
});

test('host refusals surface as resource diagnostics', () => {
  const peek = LineCursor.prototype.peek;
  try {
    LineCursor.prototype.peek = () => { throw new RangeError('allocation refused'); };
    for (const strict of [false, true]) {
      const reading = parse('hello', { strict });
      assert.equal(reading.status, 'resource');
      assert.deepEqual(reading.diagnostics, [{ category: 'resource', severity: 'error', message: 'allocation refused' }]);
    }
  } finally {
    LineCursor.prototype.peek = peek;
  }
  const huge = 2 ** 32;
  const tree = doc([quoteRegion([quoteBlock(huge, paragraph([text('x')]))])]);
  const budget = { maxPrefixUnits: 2 * huge, maxFrames: huge };
  for (const result of [format(tree, budget), validate(tree, { resourceBudget: budget })]) {
    assert.equal(result.status, 'resource');
    assert.equal(result.diagnostics[0]!.category, 'resource');
  }
});

test('a failed reading keeps the advisory, identity error and reason for rejection', () => {
  const tree = doc([heading(1, [text('title')])], [
    { type: 'footnoteDefinition', identifier: 'n', children: [text('y')], id: 'note' },
  ]);
  // The seam stands for a writer that spells the heading as a line the reader refuses.
  const result = withWritingFaults(block => block.type === 'heading' ? { written: '#' } : undefined,
    () => validate(tree, { identity: 'required' }));
  assert.equal(result.status, 'invalid');
  assert.deepEqual(result.diagnostics.map(d => [d.severity, d.message, d.range]), [
    ['warning', 'footnote definition [^n] is never referenced', undefined],
    ['error', 'block id required at document scope for heading', undefined],
    ['error', 'the written source fails to parse: empty heading', undefined],
  ]);
  assert.equal(validate(tree).status, 'ok');
});

test('a reference required by a closing delimiter can expose a bare URL of Text', () => {
  const tree = doc([paragraph([{ type: 'obsolete', children: [text('x')] }, text('éhttp://x')])]);
  const source = '--x--&eacute;http\\://x\n';
  assert.deepEqual(format(tree), { status: 'ok', source, diagnostics: [] });
  assert.deepEqual(parse(source, { strict: true }).document, tree);
});

for (const delimiter of ['*', '**', '_', '==', '++', '~~', '--']) {
  test('a character reference exposes the paired delimiter ' + delimiter + ' in following Text', () => {
    for (const type of ['obsolete', 'mark', 'insert', 'deletion'] as const) {
      for (const word of ['é', 'y']) {
        const tree = doc([paragraph([{ type, children: [text('x')] }, text(word + delimiter + 'a' + delimiter)])]);
        const written = format(tree);
        assert.equal(written.status, 'ok');
        assert.equal(validate(tree).status, 'ok');
        const read = parse(written.source, { strict: true });
        assert.deepEqual(read.document, tree);
        assert.deepEqual(format(read.document!), written);
      }
    }
  });
}

test('the reference before an obsolete opener ends the preceding hyphen run', () => {
  for (const prefix of ['', '&amp;']) {
    const tree = doc([paragraph([text(prefix + '---'), { type: 'obsolete', children: [text('x')] }])]);
    const source = (prefix && '\\&amp;') + '\\--&#45;--x--\n';
    assert.deepEqual(format(tree), { status: 'ok', source, diagnostics: [] });
    assert.deepEqual(parse(source, { strict: true }).document, tree);
  }
});

test('ordinary Text beside a marker costs the same per added unit on either side', () => {
  function steps(size: number, before: boolean): number {
    const plain = 'a'.repeat(size);
    const value = before ? plain + ' *' : '* ' + plain;
    const work = new InlineWork(Infinity);
    assert.equal(sweepPieces([{ kind: 'text', value }], false, work), value);
    return work.steps;
  }
  assert.equal(steps(100, false) - steps(10, false), steps(100, true) - steps(10, true));
});
