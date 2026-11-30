import assert from 'node:assert/strict';
import test from 'node:test';
import type { CodeBlock, DocumentBlock, MathBlock, CommentBlock } from '../../src/ast.ts';
import { format, parse, validate } from '../../src/index.ts';
import { doc, listItem, paragraph, quoteBlock, quoteRegion, text, unorderedList } from '../helpers/ast-builders.ts';

type Literal = CodeBlock | MathBlock | CommentBlock;
const p = paragraph([text('p')]);
const quote = (block: Literal) => quoteRegion([quoteBlock(1, block)]);
const places: readonly [string, boolean, (block: Literal) => DocumentBlock][] = [
  ['quote', true, quote],
  ['deeper quote', true, block => quoteRegion([quoteBlock(1, p), quoteBlock(2, block)])],
  ['quote in item', true, block => unorderedList([listItem([p, quote(block)])])],
  ['quote in lined container', true, block => ({
    type: 'container', form: 'lined', containerType: null, title: null, children: [quote(block)],
  })],
  ['quote in Grid cell', true, block => ({
    type: 'container', form: 'fenced', containerType: null, title: null, children: [{
      type: 'grid', columns: 2, rows: [{ type: 'gridRow', cells: [
        { type: 'gridCell', column: 1, children: [quote(block)] }, { type: 'gridCell', column: 2, children: [p] },
      ] }],
    }],
  })],
  ['item in quote', false, block => quoteRegion([quoteBlock(1, unorderedList([listItem([p, block])]))])],
  ['document', false, block => block],
];

test('a quote prefix is read on every physical line of a literal (§3.15.3)', () => {
  for (const [place, directlyQuoted, wrap] of places) {
    // Map each spelling to the cases it rules out when the literal is directly quoted.
    for (const [value, exposed, embedded] of [
      ['> q', true, false], ['>', true, false], ['>> q', true, false],
      ['a\n> q\nb', true, true], ['>x', true, false], [' > q', false, false],
    ] as const) {
      const literals: [Literal, boolean][] = [
        [{ type: 'codeBlock', value }, exposed], [{ type: 'mathBlock', value }, exposed],
        [{ type: 'commentBlock', value: '\n' + value + '\n' }, exposed],
        [{ type: 'commentBlock', value }, embedded], // Its opener protects the first line.
      ];
      for (const [block, markerOnContentLine] of literals) {
        const document = doc([wrap(block)]);
        const rejected = directlyQuoted && markerOnContentLine;
        const checked = validate(document);
        const written = format(document);
        const label = place + ' ' + JSON.stringify(block);
        if (rejected) {
          for (const result of [checked, written]) {
            assert.equal(result.status, 'invalid', label);
            assert.equal(result.diagnostics[0]?.category, 'semantic', label);
          }
        } else {
          assert.equal(checked.status, 'ok', label);
          assert.equal(written.status, 'ok', label);
          for (const strict of [false, true]) for (const errorRecovery of [false, true]) {
            const read = parse(written.source, { strict, errorRecovery });
            assert.equal(read.status, 'ok', label);
            assert.deepEqual(read.document, document, label);
          }
        }
      }
    }
  }
});
