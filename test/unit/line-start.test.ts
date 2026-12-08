import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { format, parse, validate } from '../../src/index.ts';
import { createSourceAnnotationBuilder, type ParseResult } from '../../src/parser-contract.ts';
import { recognizeBlock, type ContainerContext } from '../../src/parser/blocks.ts';
import { lineStart, type LineScope } from '../../src/parser/line-start.ts';
import { workFor } from '../helpers/measure-work.ts';
import { LineReader, openSource } from '../../src/source/index.ts';
import { blockFragments, boundaryFragments, typedLabelFragments } from '../helpers/block-fragments.ts';
import { startFragments, edgeFragments, readerFragments, tableFragments } from '../helpers/line-fragments.ts';

/** The classification of the first line of `source`, with its second line as the line after it. */
function startOf(source: string, context: ContainerContext, position: 'first' | 'continuation',
  scope: Omit<LineScope, 'context'> = {}): string {
  const lines = new LineReader(source + '\n');
  return lineStart(source, lines.current!, lines.peek(1), { context, ...scope }, position).kind;
}

test('a line has one classification, in the order of spec 15.1', () => {
  for (const [source, kind] of [
    ['', 'blank'], [' \t', 'blank'], ['{#id}', 'suffix'], ['{#bad id}', 'suffix'], ['[^n]: note', 'footnote'],
    ['___', 'lined'], ['____  ', 'lined'], ['Box\n___', 'lined'], ['Box title\n____', 'lined'],
    [':::', 'fenced'], [':::: Box', 'fenced'], ['<!-- c -->', 'comment'], ['```js', 'fence'], ['~~~', 'fence'],
    ['# h', 'heading'], ['#', 'heading'], ['---', 'thematicBreak'], ['* * *', 'thematicBreak'], ['\t---', 'thematicBreak'],
    ['- i', 'list'], ['1. i', 'list'], [': d', 'list'], ['-x', 'list'], [':::x', 'fenced'], ['\t- i', 'list'], ['> q', 'quote'],
    // Near misses stay text for the inline questions of steps 10 to 12.
    ['p', 'text'], [' ___', 'text'], ['__', 'text'], ['#h', 'text'], ['``` a`b', 'text'], ['--', 'text'], ['2.5', 'text'],
    [' > q', 'text'], ['===', 'text'], ['# h\n___', 'heading'], ['- i\n___', 'list'], [' Box\n___', 'text'],
    ['| a |\n| - |', 'text'], ['![a](u)', 'text'], ['<m video>[a](u)</m>', 'text'],
  ] as const) {
    assert.equal(startOf(source, 'document', 'first'), kind, JSON.stringify(source));
  }
});

test('dispatch rejects a line owned by the enclosing sequence', () => {
  const source = openSource(' \n');
  const state = { text: source.text, annotations: createSourceAnnotationBuilder(source), inlineWork: workFor(source.text),
    matrixLimit: 1, remainingSlots: 1, remainingPrefixes: 1, frameLimit: 1, onAdvisory() {} };
  const scope = { context: 'document' } as const;
  const blank = lineStart(source.text, source.lines.current!, null, scope, 'first');
  assert.throws(() => recognizeBlock(source.lines, state, scope, blank, undefined), /block dispatch was given a blank line/u);
});

test('the paragraph and dispatch reuse a measured start on the same baseline', () => {
  for (const source of ['```' + 'x'.repeat(128), '9'.repeat(128) + '. x', ' '.repeat(128), '-'.repeat(128)]) {
    const lines = new LineReader(source);
    const work = workFor(source);
    const scope: LineScope = { context: 'document', starts: new WeakMap(), work };
    const first = lineStart(source, lines.current!, null, scope, 'first');
    const steps = work.steps;
    assert.ok(steps >= 128, source);
    const continued = lineStart(source, lines.current!, null, scope, 'continuation');
    if (first.kind === 'thematicBreak') assert.equal(continued.kind, 'setext');
    else assert.equal(continued, first);
    assert.equal(work.steps, steps);
  }
});

test('only a line after a paragraph line is a Setext underline', () => {
  for (const source of ['===', '=', '---', '  ---  ']) {
    assert.equal(startOf(source, 'document', 'continuation'), 'setext', source);
  }
  assert.equal(startOf('---', 'document', 'first'), 'thematicBreak');
  assert.equal(startOf('- - -', 'document', 'continuation'), 'thematicBreak');
  assert.equal(startOf('--', 'document', 'continuation'), 'text');
});

test('the context of a line decides what a fence and a footnote line are', () => {
  // A footnote definition exists at document level only (§11).
  for (const context of ['lined-body', 'fenced-body', 'grid-cell', 'quote', 'list-item'] as const) {
    assert.equal(startOf('[^n]: note', context, 'first'), 'text', context);
  }
  // In a lined body a fence is the closer, which the sequence names, or text (§2.7.3); a nested typed header is an error.
  assert.equal(startOf('___', 'lined-body', 'first'), 'text');
  assert.equal(startOf('___', 'lined-body', 'first', { closer: { kind: 'lined', run: 3 } }), 'boundary');
  assert.equal(startOf('Box\n___', 'lined-body', 'continuation'), 'text');
  assert.equal(startOf('Box\n___', 'lined-body', 'continuation', { nestedLined: () => true }), 'lined');
  // Everywhere else a container start is a start, legal or not (§2.7.6).
  for (const context of ['fenced-body', 'grid-cell', 'quote', 'list-item'] as const) {
    assert.equal(startOf('___', context, 'continuation'), 'lined', context);
    assert.equal(startOf('Box\n___', context, 'continuation'), 'lined', context);
    assert.equal(startOf(':::x', context, 'continuation'), 'fenced', context);
  }
  assert.equal(startOf(':::', 'lined-body', 'first'), 'fenced');
});

const paragraphsOf = (source: string): unknown => {
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok', source);
  const container = parsed.document.children[0];
  assert.equal(container?.type, 'container', source);
  return container?.type === 'container' && container.children.map(child =>
    child.type === 'paragraph' ? child.children.map(node => node.type === 'text' ? node.value : node.type) : child.type);
};

test('a fence shorter than the opener of its lined container is a paragraph line', () => {
  assert.deepEqual(paragraphsOf('____\n\na\n___\nb\n\n____\n'), [['a', 'softBreak', '___', 'softBreak', 'b']]);
  assert.deepEqual(paragraphsOf('____\n\na\n___\n\n____\n'), [['a', 'softBreak', '___']]);
  assert.deepEqual(paragraphsOf('Box\n____\n\np q\n___\n____\n'), [['p q', 'softBreak', '___']]);
  assert.deepEqual(paragraphsOf('____\n\n`a\n___\nb`\n\n____\n'), [['inlineCode']]);
  assert.deepEqual(paragraphsOf('____\n\n[a\n___\nb](u)\n\n____\n'), [['link']]);
  // A typed header candidate above it is text there too: nothing starts at either line.
  assert.deepEqual(paragraphsOf('____\n\np\nBox\n___\nq\n____\n'), [['p', 'softBreak', 'Box', 'softBreak', '___', 'softBreak', 'q']]);
});

test('a list marker keeps its error above a lined fence in every mode', () => {
  for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
    for (const [line, message] of [
      ...['-', '+', '*', '1.', '1)'].map(line => [line, 'list marker requires a space after it']),
      ['- ', 'empty list item'], ['-  ', 'empty list item'], ['- [ ]', 'task marker requires one space and content'],
      ['1. [X]', 'task marker requires one space and content'], ['9999999999.', 'ordered list number exceeds range'],
      ['9999999999. x', 'ordered list number exceeds range'], ['\t: d', 'tab in list indentation'],
      [':\td', 'list marker requires a space after it'],
    ]) {
      const result = parse(line + '\n___\n\nx\n___\n', { strict, errorRecovery });
      assert.equal(result.status, 'invalid', line);
      const fault = result.diagnostics.find(d => d.severity === 'error');
      assert.deepEqual([fault?.category, fault?.message], ['syntax', message], line);
    }
    // The line is a header candidate. Its backtick is an illegal TYPE character (§2.7.4).
    const badType = parse('``` a`b\n___\n\nx\n___\n', { strict, errorRecovery });
    assert.equal(badType.status, 'invalid');
    assert.equal(badType.diagnostics[0]?.message, 'invalid TYPE character');
    assert.equal(badType.diagnostics[0]?.category, 'syntax');
    assert.equal(badType.diagnostics[0]?.severity, 'error');
  }
});

test('line classification and canonical escaping agree in normal, strict and recovering parses', () => {
  for (const [source, canonical, types] of [
    ['____\n\np\nBox\n___\nq\n____\n', '___\n\np\nBox\n\\___\nq\n___\n', ['container']],
    ['![a](u) \\\n**\n', '![a](u)\\\n\\**\n', ['paragraph']],
    ['\\| a \\|\n| --- |\n', '\\| a |\n\\| --- |\n', ['paragraph']],
    [': d\n___\nx\n___\n', ': d\n\n___\n\nx\n___\n', ['list', 'container']],
    // This was the canonical spelling of a container of type ":" in ccfa39b.
    [': d\n___\n\nx\n___\n', ': d\n\n___\n\nx\n___\n', ['list', 'container']],
    ['-x\n___\nx\n___\n', '-x\n___\n\nx\n___\n', ['container']],
    ['Bad\tType\n___\n\nx\n___\n', 'Bad Type\n___\n\nx\n___\n', ['container']],
    ['\t# h\n___\n\nx\n___\n', '\\# h\n\n___\n\nx\n___\n', ['paragraph', 'container']],
    ['- a\n- - -\n', '- a\n\n---\n', ['list', 'horizontalRule']],
    ['- a\n  ```\n \n  ```\n- b\n', '- a\n\n  ```\n  ```\n- b\n', ['list']],
    ['- a\n \n- b\n', '- a\n- b\n', ['list']],
  ] as const) {
    for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
      const options = { strict, errorRecovery };
      const parsed = parse(source, options);
      const written = parse(canonical, options);
      assert.equal(written.status, 'ok', canonical);
      assert.deepEqual(written.document.children.map(child => child.type), types);
      assert.equal(validate(written.document).status, 'ok');
      assert.deepEqual(format(written.document), { status: 'ok', source: canonical, diagnostics: [] });
      if (strict) {
        assert.equal(parsed.status, 'invalid', source);
        assert.equal(parsed.diagnostics[0]?.category, 'noncanonical');
        assert.equal(parsed.diagnostics[0]?.severity, 'error');
      } else {
        assert.equal(parsed.status, 'ok', source);
        assert.deepEqual(parsed.document, written.document);
      }
    }
  }
});

test('a Grid separator on the baseline ends the cell inside a code span that would run across it', () => {
  // One fault: the span of the first cell is unclosed. The backslash makes the backtick of the second cell text.
  for (const marker of ['--', '==', '::']) {
    const source = ':::\na `code\n' + marker + '\nmore\\` b\n:::\n';
    const oneLine = source.replace('`code\n' + marker + '\nmore', '`code ' + marker + ' more');
    for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
      const cut = parse(source, { strict, errorRecovery });
      assert.equal(cut.status, 'invalid', source);
      assert.ok(cut.diagnostics.some(diagnostic => /unclosed inline code/u.test(diagnostic.message ?? '')), source);
      const parsed = parse(oneLine, { strict, errorRecovery });
      assert.equal(parsed.status, 'ok', oneLine);
      assert.deepEqual(format(parsed.document), { status: 'ok', source: oneLine, diagnostics: [] });
    }
  }
});

test('a list cannot attach an id across a blank or expose a task-shaped link', () => {
  for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
    for (const [source, message] of [
      ['- a\n\n{#id}\n', 'block id after blank line'],
      ['- a\n \n{#id}\n', 'block id after blank line'],
      ['- &nbsp;[x](u)\n', 'task marker requires one space and content'],
    ] as const) {
      const parsed = parse(source, { strict, errorRecovery });
      assert.equal(parsed.status, 'invalid');
      assert.deepEqual(parsed.diagnostics.filter(d => d.severity === 'error').map(d => [d.category, d.message]), [['syntax', message]]);
    }
  }
});

test('Grid cells read their own blocks, including literal backticks and quote postfixes', () => {
  for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
    // Outside a Grid boundary the attribution keeps its semantic padding (§7.7).
    for (const attribution of [' ', 'author  ']) {
      const source = '> q\n-- ' + attribution + '\n';
      const parsed = parse(source, { strict, errorRecovery });
      assert.equal(parsed.status, 'ok');
      const quote = parsed.document.children[0];
      assert.deepEqual(quote?.type === 'quoteRegion' && quote.attribution, [{ type: 'text', value: attribution }]);
      assert.deepEqual(format(parsed.document), { status: 'ok', source, diagnostics: [] });
    }
    const empty = parse(':::\n \n--\np\n:::\n', { strict, errorRecovery });
    assert.equal(empty.status, 'invalid');
    const fault = empty.diagnostics.find(d => d.severity === 'error');
    assert.deepEqual([fault?.category, fault?.message], ['semantic', 'empty grid cell']);
  }
  const cells = [
    ['[a](u "`")', '[b](v "`")', 'c'], ['p [a](u "`")', 'p c'],
    ...['[a](u`v)', '![a](u "`")', '<m data-x="`">x</m>', '<https://x.org/`>', '^`^', '~`~', '$`a`b`$',
      '[a\nb](u "`")', '<b>b`~`~</b>b`a~\na`</i>', '> q [a](u "`")', '# h [a](u "`")',
      '- a `code\n  end`', '| a | b |\n| - | - |\n| ~~~ | `x`'].map(cell => [cell, 'p `z`']),
    ['> q', 'x'], ['> q\n-- &#32;', 'x'],
  ];
  for (const parts of cells) {
    const expected = parts.map(part => {
      const single = parse(part + '\n');
      assert.equal(single.status, 'ok', part);
      return single.document.children;
    });
    const source = ':::\n' + parts.join(parts[0] === '> q' ? '\n--  \n' : '\n--\n') + '\n:::\n';
    for (const errorRecovery of [false, true]) {
      const parsed = parse(source, { errorRecovery });
      assert.equal(parsed.status, 'ok', source);
      const container = parsed.document.children[0];
      const grid = container?.type === 'container' && container.children[0];
      assert.ok(grid && grid.type === 'grid');
      assert.deepEqual(grid.rows[0].cells.map(cell => cell.children), expected, source);
      assert.equal(validate(parsed.document).status, 'ok');
      const written = format(parsed.document);
      assert.equal(written.status, 'ok');
      const strictInput = parse(source, { strict: true, errorRecovery });
      assert.equal(strictInput.status, written.source === source ? 'ok' : 'invalid');
      const canonical = parse(written.source, { strict: true, errorRecovery });
      assert.deepEqual(canonical.document, parsed.document, written.source);
      assert.deepEqual(format(canonical.document!), written);
    }
  }
});

test('a pipe-bearing literal opener after a table starts a sibling inside either container', () => {
  for (const fence of ['___', ':::']) for (const [source, kind] of [
    ['~~~ a|b\ntext\n~~~', 'codeBlock'], ['<!-- a|b -->', 'commentBlock'],
  ]) {
    const body = '| a | b |\n| - | - |\n' + source + '\n';
    const parsed = parse(fence + '\n\n' + body + fence + '\n');
    assert.equal(parsed.status, 'ok');
    const block = parsed.document.children[0];
    assert.deepEqual(block?.type === 'container' && block.children.map(child => child.type), ['table', kind]);
  }
});

interface Located { readonly type: string; readonly id?: string }
type Annotations = Extract<ParseResult, { status: 'ok' }>['annotations'];

/** Every pair of sibling paragraphs on adjacent lines: the second reader was given a line the first one declined. */
function adjacentParagraphs(source: string, tree: unknown, annotations: Annotations): string[] {
  const found: string[] = [];
  const pending: unknown[] = [tree];
  const span = (node: object) => annotations.forNode(node)?.range;
  while (pending.length > 0) {
    const node = pending.pop();
    if (node === null || typeof node !== 'object') continue;
    if (!Array.isArray(node)) { for (const value of Object.values(node)) pending.push(value); continue; }
    for (const child of node) pending.push(child);
    for (let i = 1; i < node.length; i += 1) {
      const entries = [node[i - 1], node[i]] as { level?: number; block?: Located }[];
      // The blocks of a quote region are siblings at the same level only (§3.8).
      if (entries[0]?.level !== entries[1]?.level) continue;
      const [before, after] = entries.map(entry => entry?.block ?? entry) as Located[];
      if (before?.type !== 'paragraph' || after?.type !== 'paragraph' || before.id !== undefined) continue;
      const between = source.slice(span(before)!.end.offset, span(after)!.start.offset);
      if (/^\n[> \t]*$/u.test(between)) found.push(`${JSON.stringify(source)}: ${JSON.stringify(between)}`);
    }
  }
  return found;
}

test('two text lines with no block start between them are one paragraph, with recovery on and off', { timeout: 120_000 }, () => {
  let paragraphs = 0;
  for (const seed of [20261129, 7]) {
    const fragments = [startFragments(20_000, seed), blockFragments(10_000, seed), edgeFragments(10_000, seed),
      tableFragments(10_000, seed), readerFragments(2000, seed), boundaryFragments(), typedLabelFragments()];
    for (const stream of fragments) for (const source of stream) {
      for (const errorRecovery of [false, true]) {
        const parsed = parse(source, { errorRecovery });
        const tree = parsed.status === 'ok' ? parsed.document : parsed.status === 'invalid' ? parsed.recovery : undefined;
        if (tree === undefined || parsed.annotations === undefined) continue;
        paragraphs += 1;
        assert.deepEqual(adjacentParagraphs(source, tree, parsed.annotations), []);
      }
    }
  }
  assert.ok(paragraphs > 10_000, 'the fragments must reach the paragraph reader');
});

test('block dispatch, the paragraph and the text range read the classifier, and no other list of starts exists', () => {
  const parser = join(import.meta.dirname, '../../src/parser');
  const blocks = readFileSync(join(parser, 'blocks.ts'), 'utf8');
  const source = join(parser, '..');
  for (const path of readdirSync(source, { recursive: true, encoding: 'utf8' })) {
    if (path.endsWith('.ts')) assert.doesNotMatch(readFileSync(join(source, path), 'utf8'),
      /\b(?:paragraphBoundary|interruptsParagraph|resourceStart|resourceEnd|startsFence|startsHeading|startsHorizontalRule|startsComment)\b/u, path);
  }
  assert.match(blocks, /switch \(start\.kind\)/u);
  assert.match(blocks, /startOf\(line, following, 'continuation'\)/u);
  assert.match(readFileSync(join(parser, 'line-facts.ts'), 'utf8'), /startOf\(next, lines\.peek\(ahead \+ 1\), 'continuation'\)/u);
  assert.match(readFileSync(join(parser, 'parse.ts'), 'utf8'), /lineStart\(/u);
});
