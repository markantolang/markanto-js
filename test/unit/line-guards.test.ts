import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, parse, validate } from '../../src/index.ts';
import type { Document, Inline, Text } from '../../src/ast.ts';
import { LineFacts } from '../../src/parser/line-facts.ts';
import { lineStart } from '../../src/parser/line-start.ts';
import { paragraphLineProblem } from '../../src/parser/paragraph.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { wholeLine } from '../../src/source/lines.ts';
import { inlinePlanner, planParagraph } from '../../src/formatter/inline.ts';
import { ParagraphLines } from '../../src/formatter/lines.ts';
import { resourceLine } from '../../src/parser/resources.ts';
import { hostileText } from '../helpers/generate-ast.ts';
import { workFor } from '../helpers/measure-work.ts';
import { assertFragmentClosure, closureFault } from '../helpers/block-closure.ts';
import { edgeFragments, readerFragments, startFragments, tableFragments } from '../helpers/line-fragments.ts';

const modes = [false, true].flatMap(strict => [false, true].map(errorRecovery => ({ strict, errorRecovery })));

test('structural tilde placement agrees with the writer at every paragraph line start', () => {
  const text = (value: string): Text => ({ type: 'text', value });
  const soft = { type: 'softBreak' } as const;
  const hard = { type: 'hardBreak' } as const;
  for (const value of ['a', 'b2']) {
    const sub: Inline = { type: 'sub', value };
    const leaves: Inline[] = [sub, { type: 'sup', value }, { type: 'inlineCode', value: value + '``x' }, text('~ ' + value)];
    const nodes: Inline[] = [...leaves, text('~~~' + value),
      ...leaves.map((child): Inline => ({ type: 'deletion', children: [child] })),
      { type: 'deletion', children: [text('~ ' + value), sub] }, { type: 'deletion', children: [sub, text(' ' + value)] }];
    for (const node of nodes) {
      const continuation = [text('x'), soft, node] as const;
      const samples: Inline[][] = [[node], [...continuation], [text('x'), hard, node],
        [{ type: 'em', children: [...continuation] }], [{ type: 'mark', children: [...continuation] }],
        [{ type: 'link', href: 'u', children: [...continuation] }],
        [text('p '), { type: 'inlineImage', src: 'u', alt: [...continuation] }],
        [{ type: 'em', children: [node] }]];
      if (node.type !== 'text') samples.push([text('x '), node]);
      for (const children of samples) {
        const work = new InlineWork(Infinity);
        const inline = inlinePlanner(work)(children, { breaks: true });
        assert.ok(inline, JSON.stringify(children)); // each sample has an inline spelling
        const refused = paragraphLineProblem(children, work) !== null;
        for (const placement of ['document', 'quote', 'list-item', 'lined-body', 'fenced-body', 'grid-cell'] as const) {
          const planned = planParagraph(children, work, { placement });
          // A successful guard can escape a Text-owned tilde. On refusal inspect the unguarded inline spelling.
          const lines: string[] = planned?.map(line => line.value) ?? inline.split('\n');
          const fence = lines.some((line, i) => lineStart(line, wholeLine(line), null, { context: placement },
            i === 0 ? 'first' : 'continuation').kind === 'fence');
          assert.equal(planned === null, fence, inline);
          assert.equal(refused, fence, inline);
        }
      }
    }
  }
});

/** The canonical source of an accepted source, which must read back as the same tree in strict mode. */
function written(source: string): string {
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok', source);
  assert.equal(validate(parsed.document).status, 'ok', source);
  const formatted = format(parsed.document);
  assert.equal(formatted.status, 'ok', source);
  for (const options of modes) {
    const again = parse(formatted.source, options);
    assert.equal(again.status, 'ok', formatted.source);
    assert.deepEqual(again.document, parsed.document, formatted.source);
  }
  return formatted.source;
}

test('a Setext-looking highlight line escapes the first equals sign owned by Text', () => {
  const canonical = 'x\n==\\=\nb==\n';
  const indented = 'x\n    ===\nb==\n';
  const parsed = parse(indented);
  assert.deepEqual(parsed.document?.children, [{ type: 'paragraph', children: [
    { type: 'text', value: 'x' }, { type: 'softBreak' }, { type: 'mark', children: [
      { type: 'text', value: '=' }, { type: 'softBreak' }, { type: 'text', value: 'b' },
    ] },
  ] }]);
  for (const [source, expected] of [
    [indented, canonical], ['- x\n      ===\n  b==\n', '- x\n  ==\\=\n  b==\n'],
    ['> x\n>     ===\n> b==\n', '> x\n> ==\\=\n> b==\n'],
    [':::\n' + indented + ':::\n', ':::\n' + canonical + ':::\n'],
    ['x\\\n    ===\nb==\n', 'x\\\n==\\=\nb==\n'], ['*x\n    ===\nb==*\n', '*x\n==\\=\nb==*\n'],
  ] as const) {
    assert.equal(written(source), expected);
    assert.equal(closureFault(expected, true), null, expected);
  }
  const lines = new ParagraphLines({ placement: 'document' }, workFor('===='));
  assert.ok(lines.prepend({ value: '====', text: Uint8Array.of(0, 0, 1, 1) }, false));
  assert.equal(lines.lines[0]?.value, '==\\==');
  assert.equal(lines.prepend({ value: '====', text: new Uint8Array(4) }, false), false);
});

test('a line after an image and a hard break keeps the escape that makes it no caption', () => {
  // The caption question reads the next line. The writer asks it of that line as written, not as planned.
  for (const source of [
    '![a](u)\\\n\\* c*\n', 'x\n![a](u)\\\n\\* c*\n', '![a](u)\\\n\\*  c*\n', '![a](u)\\\n\\*\tc*\n', '![a](u)\\\n\\* *\n',
    '![a](u)\\\n\\* - *\n', '> ![a](u)\\\n> \\* c*\n', '- ![a](u)\\\n  \\* c*\n', '![a](u)\\\n\\*c*\n',
    '<m lang=en>![a](u)</m>\\\n\\* c*\n', '![a](u)\\\n\\* some *emphasis*\n',
  ]) assert.equal(written(source), source);
  assert.equal(written('![a](u)\\\n\\*** x **\n'), '![a](u)\\\n\\*** x **\n');
});

test('an image before a hard break and a line of asterisks has a surface: the asterisk is escaped', () => {
  // No escape fits before the image. The character that makes the caption is the first of the next line (§4.5).
  for (const source of [
    '![a](u)\\\n\\**\n', '![a](u)\\\n&#42;*\n', '![a](u) \\\n**\n', '![a](u)\u00a0\\\n**\n', '![a](u)&nbsp;\\\n**\n',
    '![a](u)\\\n **\n', '![a](u)\\\n&nbsp;**\n',
  ]) assert.equal(written(source), '![a](u)\\\n\\**\n', source);
  assert.equal(written('p\n![a](u) \\\n**\n'), 'p\n![a](u)\\\n\\**\n');
  assert.equal(written('p\n![a](u)\\\n\\*^a|b^`|`\n'), 'p\n![a](u)\\\n\\*^a|b^`|`\n');
  // Padding beside the break leaves inline content (conformance case resources.image.caption-trailing-spaces).
  assert.equal(written('![a](u) \\\n*c*\n'), '![a](u)\\\n<i>c</i>\n');
  assert.equal(written('![a](u)\\\n *c* d\n'), '![a](u)\\\n<i>c</i> d\n');
});

test('every inline kind that can follow an image and a hard break writes lines with no resource claim', () => {
  for (const value of [...hostileText, '**', '*c*', '* caption*']) {
    const word: Text = { type: 'text', value };
    const children: [Text] = [word];
    const nodes = {
      text: word, inlineCode: { type: 'inlineCode', value }, inlineMath: { type: 'inlineMath', value },
      em: { type: 'em', children }, strong: { type: 'strong', children }, deletion: { type: 'deletion', children },
      insert: { type: 'insert', children }, obsolete: { type: 'obsolete', children }, mark: { type: 'mark', children },
      sub: { type: 'sub', value: 'x' }, sup: { type: 'sup', value: 'x' },
      link: { type: 'link', href: 'u', children }, inlineImage: { type: 'inlineImage', src: 'u', alt: children },
      metadataSpan: { type: 'metadataSpan', attrs: { lang: 'en' }, children },
      footnoteReference: { type: 'footnoteReference', identifier: 'n' },
      autolink: { type: 'autolink', kind: 'url', value: 'https://example.org' },
    } satisfies { [K in Exclude<Inline['type'], 'softBreak' | 'hardBreak'>]: Extract<Inline, { type: K }> };
    for (const node of Object.values(nodes)) {
      const image: Inline = { type: 'inlineImage', src: 'u', alt: [{ type: 'text', value: 'a' }] };
      // A second image needs a neighbour on its own line to remain inline (§4.4).
      const document: Document = { type: 'document', children: [{ type: 'paragraph',
        children: [image, { type: 'hardBreak' }, node, ...(node.type === 'inlineImage' ? [{ ...word }] : [])] }],
        footnotes: node.type === 'footnoteReference' ? [{ type: 'footnoteDefinition', identifier: 'n', children: [{ type: 'text', value: 'n' }] }] : [] };
      const formatted = format(document);
      assert.equal(formatted.status, 'ok', JSON.stringify(document));
      const [first, second] = formatted.source.split('\n') as [string, string];
      assert.equal(resourceLine(new LineFacts(first, 0, first.length, workFor(formatted.source)),
        { text: second, start: 0, end: second.length }), null, formatted.source);
      assert.equal(resourceLine(new LineFacts(second, 0, second.length, workFor(formatted.source)), null), null, formatted.source);
      assert.deepEqual(parse(formatted.source, { strict: true }).document, document, formatted.source);
    }
  }
});

test('the line guards preserve the trees and canonical spellings of adjacent blocks', () => {
  const text = (value: string): Text => ({ type: 'text', value });
  const paragraph = (...children: (Inline | string)[]) => ({
    type: 'paragraph' as const, children: children.map(node => typeof node === 'string' ? text(node) : node),
  });
  const soft = { type: 'softBreak' } as const;
  const hard = { type: 'hardBreak' } as const;
  const image: Extract<Inline, { type: 'inlineImage' }> = { type: 'inlineImage', src: 'u', alt: [text('a')] };
  const row = paragraph('a | b', soft, '--- | ---');
  const list = (value: ReturnType<typeof paragraph>) => ({
    type: 'list', kind: 'unordered', items: [{ type: 'listItem', children: [value] }],
  });
  for (const [source, children, footnotes = []] of [
    ['p\n|\n|:-:|\n', [paragraph('p', soft, '|', soft, '|:-:|')]],
    ['\\| a |\n\\| --- |\n', [paragraph('| a |', soft, '| --- |')]],
    ['|\n--|--\n', [paragraph('|', soft, { type: 'obsolete', children: [text('|')] })]],
    ['a | b\n\\--- | ---\n', [row]],
    ['a | b | c\n\n- | - | -\n', [paragraph('a | b | c'), list(paragraph('| - | -'))]],
    ['a | b\n\\--- | ---\n\\--- | ---\n', [paragraph('a | b', soft, '--- | ---', soft, '--- | ---')]],
    ['| h | i |\n| --- | --- |\n\n\\|![a](u "t")`|`\n\\| - | - | - |\n', [
      { type: 'table', alignments: ['default', 'default'], head: { type: 'tableRow',
        cells: ['h', 'i'].map(value => ({ type: 'tableCell', children: [text(value)] })) }, body: [] },
      paragraph('|', { ...image, title: 't' }, { type: 'inlineCode', value: '|' }, soft, '| - | - | - |'),
    ]],
    ['> a | b\n> \\--- | ---\n', [{ type: 'quoteRegion', children: [{ level: 1, block: row }] }]],
    ['- a | b\n  \\--- | ---\n', [list(row)]],
    ['![a](u)\\\n\\* c*\n', [paragraph(image, hard, '* c*')]],
    ['![a](u)\\\n<i>c</i>\n', [paragraph(image, hard, { type: 'em', children: [text('c')] })]],
    ['___\n\na\n\\___\nb\n___\n', [{ type: 'container', form: 'lined', containerType: null, title: null,
      children: [paragraph('a', soft, '___', soft, 'b')] }]],
    ['a\n\\===\n', [paragraph('a', soft, '===')]],
    ['a\n\\# b\n1\\. c\n\\- d\n', [paragraph('a', soft, '# b', soft, '1. c', soft, '- d')]],
    ['a\n[^n]\\: b\n\n[^n]: c\n', [paragraph('a', soft, { type: 'footnoteReference', identifier: 'n' }, ': b')],
      [{ type: 'footnoteDefinition', identifier: 'n', children: [text('c')] }]],
  ] as const) {
    for (const options of modes) {
      const parsed = parse(source, options);
      assert.equal(parsed.status, 'ok', source);
      assert.deepEqual(parsed.document, { type: 'document', children, footnotes }, source);
      assert.deepEqual(format(parsed.document), { status: 'ok', source, diagnostics: [] });
    }
  }
});

test('every accepted line around a primary validates and round-trips, with several seeds', { timeout: 240_000 }, () => {
  let accepted = 0;
  for (const seed of [20261129, 3, 5, 11]) {
    for (const source of edgeFragments(15_000, seed)) {
      for (const strict of [false, true]) {
        assert.equal(closureFault(source, strict), null, JSON.stringify(source));
        if (!strict && parse(source).status === 'ok') accepted += 1;
      }
    }
  }
  assert.ok(accepted > 5000, 'the fragments must reach the writer');
});

test('accepted structural starts, table candidates and reader boundaries close in both modes', { timeout: 240_000 }, () => {
  for (const seed of [20261129, 3, 5]) for (const strict of [false, true]) {
    for (const stream of [startFragments(15_000, seed), tableFragments(10_000, seed), readerFragments(2000, seed)]) {
      assertFragmentClosure(stream, strict);
    }
  }
});

test('the writer asks the classifier the parser asks, and holds no list of block starts', () => {
  const root = join(import.meta.dirname, '../../src');
  const guards = readFileSync(join(root, 'formatter/lines.ts'), 'utf8');
  assert.match(guards, /lineStart\(/u);
  assert.match(guards, /tableHeader\(line\.facts/u);
  assert.match(guards, /resourceLine\(line\.facts/u);
  for (const own of ['interruptsParagraph', 'startsFence', 'startsHorizontalRule', 'startsHeading', 'isSetextUnderline', 'linedFenceRun', 'parseMOpen']) {
    assert.doesNotMatch(guards, new RegExp(own, 'u'), own);
  }
  assert.doesNotMatch(readFileSync(join(root, 'parser/blocks.ts'), 'utf8'), /interruptsParagraph/u);
});

test('a continuation marker needs protection only when it fills a Grid cell', () => {
  for (const marker of ['^', '<']) {
    for (const [body, canonical] of [
      [marker + '\na', marker + '\na'],
      ['a\n' + marker, 'a\n' + marker],
      [marker + '\n\na', marker + '\n\na'],
      ['\\' + marker, '\\' + marker],
      // Blank lines beside the marker do not count, so the escape decides with or without them.
      ['\n\\' + marker, '\\' + marker],
      ['\\' + marker + '\n', '\\' + marker],
      ['\n&#' + marker.charCodeAt(0) + ';\n\n', '\\' + marker],
    ]) {
      const read = parse(':::\n' + body + '\n--\nb\n:::\n');
      assert.equal(read.status, 'ok');
      const written = format(read.document);
      assert.equal(written.status, 'ok');
      assert.equal(written.source, ':::\n' + canonical + '\n--\nb\n:::\n');
    }
  }
});

test('a marker followed by a tab is guarded according to its actual classification', () => {
  for (const source of ['#\tt\n', '*\tt\n', '1\\.\tt\n']) {
    const read = parse(source, { strict: true });
    assert.equal(read.status, 'ok', source);
    assert.deepEqual(read.document.children, [{ type: 'paragraph', children: [{ type: 'text', value: source.trimEnd().replace('\\', '') }] }]);
  }
});
