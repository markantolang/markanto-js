import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, parse, validate } from '../../src/index.ts';
import { LineCursor } from '../../src/source/index.ts';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import { readRun, parseInline } from '../../src/parser/inline/scanner.ts';
import { LineFacts } from '../../src/parser/line-facts.ts';
import { rowCells } from '../../src/parser/tables.ts';
import { workFor } from '../helpers/measure-work.ts';
import { assertFragmentClosure } from '../helpers/block-closure.ts';
import { blockFragments, boundaryFragments, typedLabelFragments } from '../helpers/block-fragments.ts';
import { blockFamilies, linedFenceFamilies } from '../helpers/block-lookahead-families.ts';
import { closerFamilies, itemFamilies, earlierFamilies, lineFamilies, readerFamilies, secondReviewFamilies } from '../helpers/line-families.ts';
import { assertParseGrowth, measuredParse } from '../helpers/inline-scaling.ts';

/** Range table sets and individual cell closer sweeps covering each source position. */
function sweptBy(source: string, errorRecovery = false, strict = false) {
  const sets = new Set<InlineTables>();
  const cellSweeps: { tables: InlineTables; start: number; end: number; metadata: boolean }[] = [];
  const prototype = InlineTables.prototype;
  const { sweep, closerSweep } = prototype;
  prototype.sweep = function (this: InlineTables, ...args: Parameters<typeof sweep>) {
    sets.add(this);
    return sweep.apply(this, args);
  } as typeof sweep;
  prototype.closerSweep = function (this: InlineTables, ...args: Parameters<typeof closerSweep>) {
    const [, , , start = this.start, end = this.end] = args;
    sets.add(this); // The shared marker index covers the full range, even for a cell lookup.
    if (start !== this.start || end !== this.end) {
      cellSweeps.push({ tables: this, start, end, metadata: args[0][0] === '<' });
    }
    return closerSweep.apply(this, args);
  } as typeof closerSweep;
  try {
    parse(source, { strict, errorRecovery });
  } finally {
    prototype.sweep = sweep;
    prototype.closerSweep = closerSweep;
  }
  const count = new Array<number>(source.length).fill(0);
  // A projected paragraph uses offsets in its prefix-free string. Translate those
  // offsets back before adding its visits to the visits made on physical lines.
  const offsets: number[] = [];
  let logical = '';
  let physical = 0;
  for (const content of source.split('\n')) {
    const line = physical + content.length < source.length ? content + '\n' : content;
    const prefix = line.startsWith('> ') || line.startsWith('- ') || line.startsWith('  ') ? 2 : 0;
    logical += line.slice(prefix);
    for (let p = prefix; p < line.length; p += 1) offsets.push(physical + p);
    physical += line.length;
  }
  const labels = new Array<number>(source.length).fill(0);
  const metadata = new Array<number>(source.length).fill(0);
  function record(tables: InlineTables, start: number, end: number, counts: number[]): void {
    const projected = tables.text !== source;
    const from = projected ? logical.indexOf(tables.text) : 0;
    assert.ok(from >= 0, 'projected paragraph must occur in the logical input');
    if (projected) assert.equal(logical.indexOf(tables.text, from + 1), -1, 'fixture must locate the projection uniquely');
    for (let p = start; p < end; p += 1) {
      const at = projected ? offsets[from + p]! : p;
      counts[at] = counts[at]! + 1;
    }
  }
  for (const tables of sets) record(tables, tables.start, tables.end, count);
  for (const sweep of cellSweeps) record(sweep.tables, sweep.start, sweep.end, sweep.metadata ? metadata : labels);
  return { ranges: count, labels, metadata };
}

function documentOf(source: string) {
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok', source);
  return parsed.document;
}

test('the tables of a text range are built once, whatever block recognition asks of its lines', () => {
  for (const [name, make, prefix] of blockFamilies) {
    for (const n of [64, 128]) {
      const source = make(n);
      const visits = sweptBy(source, true);
      let offset = 0;
      for (const line of source.split('\n')) {
        const behindPrefix = prefix === 'quote' && line.startsWith('> ') ||
          prefix === 'list' && (line.startsWith('- ') || line.startsWith('  '));
        const limit = behindPrefix ? 2 : 1;
        for (const cells of [visits.labels, visits.metadata]) {
          assert.ok(cells.slice(offset, offset + line.length + 1).every(count => count <= 1), name);
        }
        assert.ok(visits.ranges.slice(offset, offset + line.length + 1).every(count => count <= limit), `${name} at ${n}: ${line.slice(0, 60)}`);
        offset += line.length + 1;
      }
    }
    const samples = [64, 128, 256].map(n => {
      const source = make(n);
      return { length: source.length, units: measuredParse(source, { errorRecovery: true }).units };
    });
    assertParseGrowth(samples, name);
  }
});

test('successive Grid cells share one set of tables over their text range', () => {
  const source = ':::\na [b](u) `x\n--\ny`\n--\nc [d](v)\n==\ne `f`\n--\ng [h](w)\n:::\n';
  assert.equal(parse(source).status, 'ok');
  for (const recovery of [false, true]) assert.equal(Math.max(...sweptBy(source, recovery).ranges), 1);
});

test('a cell reads in its row exactly as it reads alone', () => {
  const annotations = { set() {} };
  for (const left of ['<m data-x=""', '<m download', '<m data-x=', '<m data-x="x\\', '<m lang=en>`<m data-x="`</m>',
    '[a `[b` ](<u', '[x ![a](u)](v)', '[a](u "t")', '<b>a</b>']) {
    for (const right of ['x', '">', 'v>)', '</m>', '<m lang=en>x</m>']) for (const gap of ['', ' ', '\t']) {
      const row = '| ' + left + gap + '|' + right + ' |';
      const source = row + '\n<m lang=en>x</m>\n';
      const work = workFor(source);
      const facts = new LineFacts(source, 0, row.length, work, new InlineTables(source, 0, source.length, work));
      const cells = rowCells(facts);
      assert.ok(cells, row);
      for (const { start, end } of cells.spans) {
        const cell = source.slice(start, end);
        assert.deepEqual(readRun(facts.tables, start, end, annotations, { tableCell: true }),
          parseInline(cell, 0, cell.length, annotations, { tableCell: true }, workFor(cell)), row);
      }
    }
  }
});

test('the row sweep and the cell closer sweep both cover a link inside a cell', () => {
  const source = '| <m lang=en>[a](u)</m> | x |\n| --- | --- |\n';
  const visits = sweptBy(source);
  assert.equal(visits.ranges[source.indexOf('[a]') + 1], 1);
  assert.equal(visits.labels[source.indexOf('[a]') + 1], 1);
  assert.equal(visits.metadata[source.indexOf('[a]') + 1], 1);
  assert.equal(visits.labels[source.indexOf('|')], 0);
});

test('a line that a structural block start claims is not asked about its inline content', () => {
  const heading = '# [x](<u> (t)) <m lang=en>x</m> `x` | a';
  const source = 'p\n' + heading + '\n| --- | --- |\n';
  assert.deepEqual(documentOf(source).children.map(node => node.type), ['paragraph', 'heading', 'paragraph']);
  assert.equal(Math.max(...sweptBy(source).ranges), 1);
});

test('a one-line paragraph is read with the tables of the line block recognition asked about', () => {
  for (const source of ['![a](u) [b](v) tail\n', '| h |\n| - |\n`a|b` [c](d)\n', '<m lang=en>![a](u) x</m>\n']) {
    assert.equal(documentOf(source).children.at(-1)?.type, 'paragraph');
    assert.equal(Math.max(...sweptBy(source).ranges), 1, source);
  }
});

test('the closer of a wrapper at the start of a line is the one its tables give', () => {
  for (const line of ['<m lang=en>\\![a</m> <m lang=de>b](u</m>', '<m lang=en>![a</m> <m lang=de>b](u</m>',
    '<m lang=en>\\![a</m> text `](bad` <m lang=de>b</m>', '<m lang=en>![a</m> text `](bad` <m lang=de>b</m>']) {
    for (const source of [line + '\n', 'p\n' + line + '\n']) {
      const document = documentOf(source);
      assert.deepEqual(document.children.map(node => node.type), ['paragraph']);
      assert.equal(validate(document).status, 'ok', source);
      const formatted = format(document);
      assert.equal(formatted.status, 'ok', source);
      if (formatted.status === 'ok') assert.equal(parse(formatted.source, { strict: true }).status, 'ok', formatted.source);
    }
  }
});

test('a paragraph that parse returns holds no line the validator reads as a block resource', () => {
  for (const source of ['![a\nb](u)\n', 'p\n![a\nb](u)\n', '<m lang=en>![a\nb](u)</m>\n', 'a\n ![]()\n', 'p\n  ![a](u)\nq\n',
    '*a\n ![a](u)\nb*\n', '![a](u)\u00a0\n']) {
    const parsed = parse(source);
    assert.equal(parsed.status, 'invalid', source);
    assert.deepEqual(parsed.diagnostics.filter(d => d.severity === 'error').map(d => d.category), ['semantic'], source);
  }
});

test('an image before a hard break is inline content on every line of a paragraph', () => {
  for (const source of ['![a](u)\\\nx\n', 'p\n![a](u)\\\nx\n', 'p\n<m lang=en>![a](u)</m>\\\nx\n']) {
    const document = documentOf(source);
    assert.deepEqual(document.children.map(node => node.type), ['paragraph'], source);
    assert.equal(validate(document).status, 'ok', source);
    assert.deepEqual(format(document), { status: 'ok', source, diagnostics: [] });
  }
});

test('a caption is asked for only after the primary that fills its line', () => {
  const paragraph = documentOf('![a](u) x\\\n*a* b\n').children[0];
  assert.deepEqual(paragraph?.type === 'paragraph' && paragraph.children.map(node => node.type),
    ['inlineImage', 'text', 'hardBreak', 'em', 'text']);
  assert.equal(parse('![a](u)\\\n*a* b\n').diagnostics[0]?.message, 'resource caption is single-line');
});

test('a block-only wrapper claims the line it starts, at the start of a block and inside a paragraph', () => {
  for (const [source, blocks] of [
    ['<m video>[a](u)</m> x\n', ['errorBlock']],
    ['p\n<m video>[a](u)\nq\n', ['paragraph', 'errorBlock', 'paragraph']],
    ['p\n<m embed>[a](u)</m>\nq\n', ['paragraph', 'embedBlock', 'paragraph']],
  ] as const) {
    assert.deepEqual(parse(source, { errorRecovery: true }).recovery?.children.map(node => node.type) ??
      documentOf(source).children.map(node => node.type), blocks, source);
  }
});

test('a download is a block when its link fills the line, and inline content on every other line', () => {
  assert.deepEqual(documentOf('p\n<m download>[W](p.pdf)</m>\nq\n').children.map(node => node.type), ['paragraph', 'downloadBlock', 'paragraph']);
  // The tree rule the validator applies decides the rest, on the first line of a paragraph as on a later one.
  for (const source of ['<m download>[W](p.pdf)</m> is the paper.\n', 'p\n<m download>[W](p.pdf)</m> is the paper.\n']) {
    const parsed = parse(source, { errorRecovery: true });
    assert.equal(parsed.diagnostics.at(-1)?.message, 'a paragraph line starts with a block download', source);
    assert.deepEqual(parsed.recovery?.children.map(node => node.type), ['errorBlock'], source);
  }
  assert.equal(parse('p `a\n<m download>[b` c\n').status, 'ok');
});

test('a primary that commits to a malformed destination claims its line, with and without a wrapper', () => {
  for (const line of ['![a](unclosed', '<m lang=en>![a](unclosed</m>', '<m lang=en>![a](unclosed</m> tail']) {
    const parsed = parse('p\n' + line + '\nq\n', { errorRecovery: true });
    assert.deepEqual(parsed.recovery?.children.map(node => node.type), ['paragraph', 'errorBlock', 'paragraph'], line);
    assert.match(parsed.diagnostics[0]!.message!, /invalid link destination/);
  }
});

test('a row token is atomic exactly when the inline reader completes it', () => {
  const table = documentOf('| h |\n| --- |\n| [a|b](u "") |\n').children[0];
  assert.deepEqual(table?.type === 'table' && table.body[0]?.cells.map(cell => cell.children), [[
    { type: 'link', href: 'u', title: '', children: [{ type: 'text', value: 'a|b' }] },
  ]]);
  // A group the reader rejects protects no pipe: its label is split, as with every other malformed destination.
  const split = documentOf('| h | i |\n| --- | --- |\n| [a | b](u "t\u0001") |\n').children[0];
  assert.equal(split?.type === 'table' && split.body[0]?.cells.length, 2);
});

test('a paragraph that ends inside its text range reads as one that ends with it', () => {
  // Without the blank line the paragraph is a scope of tables that go on over the block after it.
  for (const open of ['[a', '![a', '`a', '``a`', '<i>a', '<m lang=en>a', '[a](b', '[a](<b', '[a](b "t', '[a]( b', '$`a', '<http://a', '*a', '<tag a']) {
    for (const next of ['![x](u)', 'c | d\n--- | ---', '<m video>[x](u)</m>']) {
      const [inside, alone] = ['\n', '\n\n'].map(gap => parse('p ' + open + gap + next + '\nb](u) c` d</i> e</m> "f) `$ > g\n', { errorRecovery: true }));
      assert.equal(inside!.status, alone!.status, open);
      assert.deepEqual(inside!.diagnostics.map(d => [d.category, d.message]), alone!.diagnostics.map(d => [d.category, d.message]), open);
      const first = (result: typeof inside) => (result!.document ?? result!.recovery)?.children[0];
      assert.deepEqual(first(inside), first(alone), open);
      assert.ok(Math.max(...sweptBy('p ' + open + '\n' + next + '\n').ranges) <= 1, open);
    }
  }
});

test('block lookahead and formatter guards use the line classifiers', () => {
  const root = join(import.meta.dirname, '../../src');
  const parser = join(root, 'parser');
  for (const file of readdirSync(parser, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.ts')) assert.doesNotMatch(readFileSync(join(parser, file), 'utf8'), /\.endsWith\(\s*['"]<\/m>['"]/u, file);
  }
  const guards = readFileSync(join(root, 'formatter/lines.ts'), 'utf8');
  const blocks = readFileSync(join(parser, 'blocks.ts'), 'utf8');
  assert.match(guards, /tableHeader\(/u);
  assert.match(guards, /resourceLine\(/u);
  assert.match(blocks, /tableHeader\(/u);
  assert.match(blocks, /resourceLine\(/u);
});

test('resource claims, paragraph edges and table priority in both modes and recovery settings', () => {
  for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
    const options = { strict, errorRecovery };
    for (const [source, category, message, blocks] of [
      ['p `a\n<m video>[b` c\n', 'syntax', /unclosed inline code/u, ['errorBlock', 'errorBlock']],
      ['![a\nb](u)\n', 'semantic', /paragraph line consists of a block image/u, ['errorBlock']],
      [' ![a](u)\n', 'semantic', /occupy its logical line/u, ['errorBlock']],
      ['![a](u)\u00a0\n', 'semantic', /occupy its logical line/u, ['errorBlock']],
      [' ![a](u)\\\n**\n', 'semantic', /occupy its logical line/u, ['errorBlock']],
      ['p\n\u00a0\nq\n', 'syntax', /paragraph line contains only Unicode whitespace/u, ['errorBlock']],
      ['<m download>[W](p.pdf)</m> is it.\n', 'semantic', /paragraph line starts with a block download/u, ['errorBlock']],
      ['p\n![a](unclosed\n', 'syntax', /invalid link destination/u, ['paragraph', 'errorBlock']],
      ['![a](u)\\\n*x* y\n', 'syntax', /resource caption is single-line/u, ['errorBlock']],
      ['| a |\n| - |\n# x | y\n', 'syntax', /table row cell count differs/u, ['errorBlock']],
    ] as const) {
      const result = parse(source, options);
      assert.equal(result.status, 'invalid', source);
      const diagnostic = result.diagnostics.find(d => d.severity === 'error');
      assert.equal(diagnostic?.category, category, source);
      assert.match(diagnostic?.message ?? '', message);
      assert.deepEqual(result.recovery?.children.map(node => node.type), errorRecovery ? blocks : undefined);
    }
    for (const [source, canonical] of [['# \u00a0x\n', '# x\n'], ['| \u00a0x |\n| --- |\n', '| x |\n| --- |\n'],
      ['# &nbsp;x&Tab;\n', '# x\n'], ['| &nbsp;x&Tab; |\n| --- |\n', '| x |\n| --- |\n']]) {
      const result = parse(source!, options);
      if (strict) {
        assert.equal(result.status, 'invalid');
        assert.equal(result.diagnostics[0]?.category, 'noncanonical');
      } else {
        assert.equal(result.status, 'ok');
        assert.equal(validate(result.document).status, 'ok');
        assert.deepEqual(format(result.document), { status: 'ok', diagnostics: [], source: canonical });
        assert.deepEqual(parse(canonical!, { strict: true, errorRecovery }).document, result.document);
      }
    }
    const split = parse('| h | i |\n| --- | --- |\n| [a | b](u "t\u0001") |\n', options);
    assert.equal(split.status, 'ok');
    const table = split.document.children[0];
    assert.deepEqual(table?.type === 'table' && table.body[0]?.cells.map(cell => cell.children),
      [[{ type: 'text', value: '[a' }], [{ type: 'text', value: 'b](u "t\u0001")' }]]);
    const body = parse('a\n| --- |\n', options);
    assert.equal(body.status, 'ok');
    assert.deepEqual(body.document.children.map(node => node.type), ['paragraph']);
    const caption = parse('<m group=g>![a](u)\\\n*a </m> b*</m>\n', options);
    assert.equal(caption.status, 'ok');
    const image = caption.document.children[0];
    assert.deepEqual(image?.type === 'imageBlock' && image.caption, [{ type: 'text', value: 'a </m> b' }]);
  }
});

for (const strict of [false, true]) {
  test(`accepted block fragments validate and round-trip in ${strict ? 'strict' : 'normal'} mode`,
    { timeout: 180_000 }, () => {
      for (const seed of [20261129, 3, 7]) assertFragmentClosure(blockFragments(120_000, seed), strict);
    });
  test(`accepted cell and line boundary fragments round-trip in ${strict ? 'strict' : 'normal'} mode`,
    () => assertFragmentClosure(boundaryFragments(), strict));
  test(`accepted typed label fragments validate and round-trip in ${strict ? 'strict' : 'normal'} mode`,
    () => assertFragmentClosure(typedLabelFragments(), strict));
}

for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
  const options = { strict, errorRecovery };
  const mode = `${strict ? 'strict' : 'normal'}, recovery ${errorRecovery ? 'on' : 'off'}`;

  test(`an anonymous lined opener bounds lookahead in ${mode}`, () => {
    const cut = '![a](u)\n <m lang=en>x\n___\n![b](v) z</m>\n';
    // The open wrapper fails before canonical checking, so all sweeps here belong to the parser.
    assert.equal(Math.max(...sweptBy(cut, errorRecovery, strict).ranges), 1);
    assert.equal(parse(cut, options).diagnostics[0]?.message, 'unclosed metadata wrapper');
    for (const [name, make] of linedFenceFamilies) {
      const samples = [32, 64, 128].map(n => {
        const source = make(n);
        const sample = measuredParse(source, options);
        assert.equal(sample.result.status, strict ? 'invalid' : 'ok');
        return { length: source.length, units: sample.units };
      });
      assertParseGrowth(samples, name);
    }
  });

  test(`a thematic break after a table only looks ahead one line in ${mode}`, () => {
    const peek = LineCursor.prototype.peek;
    let farthest = 0;
    LineCursor.prototype.peek = function (ahead = 1) {
      if (this.current?.number === 3) farthest = Math.max(farthest, ahead);
      return peek.call(this, ahead);
    };
    try {
      const result = parse('| h |\n| --- |\n---\na\nb\nc\n', options);
      assert.ok(farthest <= 1, `lookahead from the thematic break reached ${farthest} lines ahead`);
      // Without intervening blank lines the table and thematic break are canonical only after formatting.
      if (strict) assert.equal(result.diagnostics[0]?.category, 'noncanonical');
      else {
        assert.equal(result.status, 'ok');
        assert.deepEqual(result.document.children.map(node => node.type), ['table', 'horizontalRule', 'paragraph']);
      }
    } finally {
      LineCursor.prototype.peek = peek;
    }
  });

  test(`padding outside a table cell cannot change its metadata diagnostic in ${mode}`, () => {
    const cell = '<m data-x=""';
    const alone = parse(cell, options);
    assert.equal(alone.status, 'invalid');
    assert.equal(alone.diagnostics[0]?.message, 'invalid resource attribute separator');
    for (const gap of ['', ' ', '\t', '\u00a0']) {
      const row = parse('| ' + cell + gap + '| x |\n| - | - |\n', options);
      assert.equal(row.status, 'invalid');
      const { message, category, severity } = row.diagnostics[0]!;
      assert.deepEqual([message, category, severity], [alone.diagnostics[0]?.message, 'syntax', 'error']);
    }
    const padded = parse('![a](u)\\\n*c*&nbsp;\n', options);
    assert.equal(padded.status, 'invalid');
    assert.equal(padded.diagnostics[0]?.message, 'resource caption line ends in padding');
  });

  test(`cell closers stop at the delimiting pipe in ${mode}`, () => {
    const table = (left: string, right: string) => `| ${left} | ${right} |\n| --- | --- |\n`;
    const metadata = '<m lang=en>`<m data-x="`</m>';
    const canonical = table(metadata, '">');
    const parsed = parse(canonical, options);
    assert.equal(parsed.status, 'ok');
    const encoded = parse(table(metadata, '&#34;>'), options);
    // Only normal parsing accepts the entity spelling of the second cell.
    if (strict) assert.equal(encoded.diagnostics[0]?.category, 'noncanonical');
    else {
      assert.equal(encoded.status, 'ok');
      assert.deepEqual(encoded.document, parsed.document);
    }
    assert.deepEqual(format(parsed.document), { status: 'ok', source: canonical, diagnostics: [] });
    for (const right of ['v>)', 'x']) {
      const cut = parse(table('[a `[b` ](<u', right), options);
      assert.equal(cut.status, 'invalid');
      assert.match(cut.diagnostics[0]!.message!, /destination opened with `<` has no `>`/u);
    }
  });

  test(`decoded whitespace at paragraph and break edges in ${mode}`, () => {
    for (const ws of ['&nbsp;', '&Tab;', '&#160;']) {
      for (const [source, category, message] of [
        [`p\n${ws}\nq`, 'syntax', 'paragraph line contains only Unicode whitespace'],
        [`${ws}![a](u)`, 'semantic', 'a block resource must occupy its logical line'],
        [`![a](u)${ws}`, 'semantic', 'a block resource must occupy its logical line'],
        [`[${ws}\nb](u)`, 'syntax', 'link label begins with a soft break'],
        [`[a\n${ws}](u)`, 'syntax', 'link label ends with a soft break'],
        [`*${ws}\nb*`, 'syntax', 'emphasis begins with a soft break'],
      ] as const) {
        const result = parse(source + '\n', options);
        assert.equal(result.status, 'invalid', source);
        assert.equal(result.diagnostics[0]?.message, message, source);
        assert.equal(result.diagnostics[0]?.severity, 'error', source);
        assert.equal(result.diagnostics[0]?.category, category, source);
      }
      for (const [source, canonical] of [
        [`a${ws}\nb`, 'a\nb'], [`a\n${ws}b`, 'a\nb'], [`a${ws}`, 'a'],
        [`a${ws}\\\nb`, 'a\\\nb'], [`a\\\n${ws}b`, 'a\\\nb'],
      ] as const) {
        const result = parse(source + '\n', options);
        if (strict) {
          assert.equal(result.status, 'invalid', source);
          assert.equal(result.diagnostics[0]?.category, 'noncanonical', source);
        } else {
          assert.equal(result.status, 'ok', source);
          assert.equal(validate(result.document).status, 'ok', source);
          assert.deepEqual(format(result.document), { status: 'ok', source: canonical + '\n', diagnostics: [] });
        }
      }
    }
    for (const source of ['&constructor;![a](u)', '![a](u)\\&nbsp;']) {
      const parsed = parse(source + '\n', options);
      assert.equal(parsed.status, 'ok', source);
      assert.deepEqual(format(parsed.document), { status: 'ok', source: source + '\n', diagnostics: [] });
    }
    for (const source of ['&nbsp; \u00a0 &Tab;![a](u)', '![a](u)&#xA0; &Tab;']) {
      const parsed = parse(source + '\n', options);
      assert.equal(parsed.status, 'invalid', source);
      assert.equal(parsed.diagnostics[0]?.message, 'a block resource must occupy its logical line', source);
    }
  });

  test(`the writer protects a confirmed header at its separator, and a leading pipe as the release line does, in ${mode}`, () => {
    for (const [source, canonical] of [
      ['a \\| b\n--|--\n', 'a | b\n--\\|--\n'],
      ['^a|b^\n--\\|--\n', '^a|b^\n--\\|--\n'],
      // The release line escapes a pipe that leads a line above a separator, and its canonical form stays.
      ['\\| a \\|\n| --- |\n', '\\| a |\n\\| --- |\n'],
      ['p\n\\|\n|:-:|\n', 'p\n\\|\n|:-:|\n'],
    ] as const) {
      const parsed = parse(source, options);
      const expected = parse(canonical, { ...options, strict: true });
      assert.equal(expected.status, 'ok', canonical);
      if (strict && source !== canonical) assert.equal(parsed.diagnostics[0]?.category, 'noncanonical', source);
      else {
        assert.equal(parsed.status, 'ok', source);
        assert.deepEqual(parsed.document, expected.document);
        assert.equal(validate(parsed.document).status, 'ok');
        assert.deepEqual(format(parsed.document), { status: 'ok', source: canonical, diagnostics: [] });
      }
    }
  });
}

test('block classification stays within the absolute and marginal parse bounds', { timeout: 120_000 }, () => {
  for (const [families, sizes] of [
    [earlierFamilies, [128, 256, 512]], [blockFamilies, [512, 1024, 2048]],
    [secondReviewFamilies, [2048, 4096, 8192]], [lineFamilies, [2048, 4096, 8192]], [readerFamilies, [2048, 4096, 8192]],
    [closerFamilies, [2048, 4096, 8192]], [itemFamilies, [2048, 4096, 8192]],
  ] as const) {
    for (const [name, make] of families) for (const errorRecovery of [false, true]) {
      let source = '';
      try {
        const samples = sizes.map(size => {
          source = make(size);
          return { length: source.length, units: measuredParse(source, { errorRecovery }).units };
        });
        assertParseGrowth(samples, name);
      } catch (cause) {
        throw new Error(name + ', recovery=' + errorRecovery + ', input ' + JSON.stringify(source), { cause });
      }
    }
  }
});
