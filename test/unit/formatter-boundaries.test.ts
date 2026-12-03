import assert from 'node:assert/strict';
import test from 'node:test';
import type { Document } from '../../src/ast.ts';
import { format, parse, validate } from '../../src/index.ts';
import { doc, listItem, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';

function documentFrom(source: string): Document {
  const parsed = parse(source);
  assert.equal(parsed.status, 'ok', source);
  return parsed.document;
}

function canonical(document: Document, expected: string): void {
  const formatted = format(document);
  assert.equal(formatted.status, 'ok');
  assert.equal(formatted.source, expected + '\n');
  assert.equal(validate(document).status, 'ok');
  for (const strict of [false, true]) {
    const parsed = parse(formatted.source, { strict });
    assert.equal(parsed.status, 'ok', formatted.source);
    assert.deepEqual(parsed.document, document);
    assert.deepEqual(format(parsed.document), formatted);
  }
}

const emphasis = (value: string) => doc([paragraph([{ type: 'em', children: [text(value)] }])]);
const item = (value: string) => doc([unorderedList([listItem([paragraph([text(value)])])])]);

for (const [input, expected] of [
  ['_m*_', '*m\\**'],
  [emphasis('* i'), '*\\* i*'],
  ['<i><b> r</b></i>', '*<b> r</b>*'],
  ['<b>[</b>](1)', '**[**\\](1)'],
  ['<i>* *</i>', '*\\* \\**'],
  ['_a*!b_', '*a\\*!b*'],
  ['a<i><b>b</b></i>c', 'a<i>**b**</i>c'],
  [emphasis('a*_x_'), '*a\\*\\_x_*'],
  ['\\~^~^', '\\~^~^'],
  ['\\*~x~*', '\\*~x~*'],
  ['\\[^a]^', '\\[^a]^'],
  ['\\[k](<(>)', '[k\\](<(>)'],
  ['\\[k](bad', '[k\\](bad'],
  ['*a*\\\\\nb', '*a*\\\\\nb'],
  ['--- \\{#v}', '\\--- {#v}'],
  ['--- \\{#}', '\\--- {#}'],
  ['![a](b)\\\n<i><b>c</b></i>', '![a](b)\\\n<i>**c**</i>'],
  ['![a](b)\\\n *c* d', '![a](b)\\\n<i>c</i> d'],
  [':::\na\n --\n.\n:::', ':::\na\n\\--\n.\n:::'],
  [':::\n ==\n:::', ':::\n\\==\n:::'],
  [item('[ ] t'), '- \\[ ] t'],
  ['- \\[x]', '- \\[x]'],
  ['- |\n\n  - |', '- \\|\n  - |'],
  ['- a |\n\n  - |', '- a \\|\n  - |'],
  ['[^a]: .\n\t[^a]: .', '[^a]\\: .\n\n[^a]: .'],
  ['\ufeff\ufeff', '&#65279;'],
  [' \ufeff', '&#65279;'],
  ['http://\\', '<http://\\>'],
  ['___\n\n a\n___\n\n```\n___\n___\n___\n```', '___\n\na\n___\n\n```\n___\n___\n___\n```'],
] as const) {
  test(`canonical boundary ${JSON.stringify(input)}`, () => {
    canonical(typeof input === 'string' ? documentFrom(input) : input, expected);
  });
}

test('two document lists with no written boundary fail validation and formatting', () => {
  const document = doc([...item('a').children, ...item('b').children],
    [{ type: 'footnoteDefinition', identifier: 'a', children: [text('.')] }]);
  for (const result of [format(document), validate(document)]) {
    assert.equal(result.status, 'invalid');
    assert.ok(result.diagnostics.some(d => d.category === 'semantic' && d.severity === 'error'));
  }
});
