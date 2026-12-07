import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, parse, validate } from '../../src/index.ts';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import { readRun } from '../../src/parser/inline/scanner.ts';
import { assertFragmentClosure } from '../helpers/block-closure.ts';
import { blockOutsideParent, separatorAsText } from '../helpers/block-ranges.ts';
import { closerFragments, ownerFragments } from '../helpers/container-fragments.ts';
import { workFor } from '../helpers/measure-work.ts';

const modes = [
  { strict: false, errorRecovery: false }, { strict: false, errorRecovery: true },
  { strict: true, errorRecovery: false }, { strict: true, errorRecovery: true },
] as const;

/**
 * Each tolerated source reads as its canonical spelling does. In the canonical spelling a blank line stands where
 * the tolerated one lets a reader's last line touch a line of separator characters, so no reader of an earlier
 * build could take the two for a table.
 */
const bodies: readonly (readonly [name: string, source: string, canonical: string])[] = [
  ['a caption above a separator line above a comment that holds a lined fence',
    '___\n\n![a](u)\\\n*c | x*\n| - | - |\n<!-- | y\n___\nz -->\n\nw\n___\n\n# next\n\np\n',
    '___\n\n![a](u)\\\n*c | x*\n\n| - | - |\n\n<!-- | y\n___\nz -->\n\nw\n___\n\n# next\n\np\n'],
  ['an attribution above it',
    '___\n\n> q\n-- a | b\n| - | - |\n<!-- | y\n___\nz -->\n\nw\n___\n\n# next\n',
    '___\n\n> q\n-- a | b\n\n| - | - |\n\n<!-- | y\n___\nz -->\n\nw\n___\n\n# next\n'],
  ['the last line of a list item above it',
    '___\n\n- i\n  h | i\n| - | - |\n<!-- | y\n___\nz -->\n\nw\n___\n\n# next\n',
    '___\n\n- i\n  h | i\n\n| - | - |\n\n<!-- | y\n___\nz -->\n\nw\n___\n\n# next\n'],
  ['a code fence with a pipe in its info in place of the comment',
    '___\n\n![a](u)\\\n*c | x*\n| - | - |\n~~~ a|b\n___\n~~~\n\nw\n___\n\n# next\n',
    '___\n\n![a](u)\\\n*c | x*\n\n| - | - |\n\n```a|b\n___\n```\n\nw\n___\n\n# next\n'],
  ['a Grid separator inside that comment, in a fenced body',
    ':::\n![a](u)\\\n*c | x*\n| - | - |\n<!-- | y\n--\nz -->\nw\n:::\n',
    ':::\n![a](u)\\\n*c | x*\n\n| - | - |\n\n<!-- | y\n--\nz -->\n\nw\n:::\n'],
  ['the same body with a code span in its last paragraph',
    ':::\n![a](u)\\\n*c | x*\n| - | - |\n<!-- | y\n--\nz -->\nw `k`\n:::\n',
    ':::\n![a](u)\\\n*c | x*\n\n| - | - |\n\n<!-- | y\n--\nz -->\n\nw `k`\n:::\n'],
  ['a table row with fence text in its first cell, in a list item of a lined body',
    '___\n\n- i\n\n  | a | b |\n  | - | - |\n  | ~~~ | x\n___\n',
    '___\n\n- i\n\n  | a | b |\n  | --- | --- |\n  | \\~~~ | x |\n___\n'],
  ['a table row with comment text in its first cell, in a list item above a Grid separator',
    ':::\n- i\n\n  | a | b |\n  | - | - |\n  | <!-- | x\n--\ny --> z\n:::\n',
    ':::\n- i\n\n  | a | b |\n  | --- | --- |\n  | <!-- | x |\n--\ny \\--> z\n:::\n'],
  ['the same item in the second cell of three',
    ':::\nx\n--\n- i\n\n  | a | b |\n  | - | - |\n  | <!-- | x\n--\ny --> z\n:::\n',
    ':::\nx\n--\n- i\n\n  | a | b |\n  | --- | --- |\n  | <!-- | x |\n--\ny \\--> z\n:::\n'],
  ['the same three cells with a code span in the first',
    ':::\nx `c`\n--\n- i\n\n  | a | b |\n  | - | - |\n  | <!-- | x\n--\ny --> z\n:::\n',
    ':::\nx `c`\n--\n- i\n\n  | a | b |\n  | --- | --- |\n  | <!-- | x |\n--\ny \\--> z\n:::\n'],
  ['a shifted closing code fence in an item inside a container',
    '::::\n* c\n  ```\n    ```\n::::\n', ':::\n- c\n\n  ```\n  ```\n:::\n'],
  ['ordinary indentation resumes for a comment below a literal-looking table row in an item',
    '- q\n  h | i\n  - | -\n  | ~~~ | x\n  <!--\n     y\n  z -->\n',
    '- q\n\n  | h | i |\n  | --- | --- |\n  | \\~~~ | x |\n\n  <!--\n  y\n  z -->\n'],
  ['a nested item after a table row containing fence text',
    '- i\n\n  | a | b |\n  | - | - |\n  | ~~~ | x\n    - n\n',
    '- i\n\n  | a | b |\n  | --- | --- |\n  | \\~~~ | x |\n\n  - n\n'],
];

for (const options of modes) {
  test(`a body ends where its own sequence meets the closer or a separator (strict=${options.strict}, recovery=${options.errorRecovery})`, () => {
    for (const [name, source, canonical] of bodies) {
      const expected = parse(canonical, { ...options, strict: true });
      assert.equal(expected.status, 'ok', name);
      const parsed = parse(source, options);
      if (options.strict) {
        assert.equal(parsed.diagnostics[0]?.category, 'noncanonical', name);
        continue;
      }
      assert.equal(parsed.status, 'ok', name);
      assert.deepEqual(parsed.document, expected.document, name);
      assert.equal(validate(parsed.document).status, 'ok', name);
      assert.deepEqual(format(parsed.document), { status: 'ok', source: canonical, diagnostics: [] }, name);
    }
  });
}

test('a separator on the baseline of a fenced body ends a cell, whatever a list item above it left open', () => {
  // The item's table takes `| <!-- | y` as a row, so no comment is open at `==` and the body has three cells in two
  // rows of unequal length (§2.7.7). An earlier build read `==` as paragraph text.
  const source = ':::\n- i\n  h | i\n  | - | - |\n  a | b\n  | <!-- | y\n==\n  z -->\n--\nw\n:::\n';
  for (const options of modes) {
    const result = parse(source, options);
    assert.equal(result.status, 'invalid');
    assert.equal(result.diagnostics[0]?.message, 'ragged grid');
  }
});

test('a container without an end is an error at its opener, and what it read stays in the recovery', () => {
  for (const [source, message, raw] of [
    // No later line can close it: the opener alone, and the lines after it are read as what they are.
    ['___\n\nx\n', 'unclosed lined container', ['___']],
    [':::\nx\n', 'unclosed fenced container', [':::']],
    ['____\n\nx\n\n___\n', 'unclosed lined container', ['____', '___']],
    // Every line that could close it stands in a literal, which the body's reading alone can know.
    ['___\n\nx\n\n~~~\n___\n~~~\n', 'unclosed lined container', ['___\n\nx\n\n~~~\n___\n~~~']],
    [':::\nx\n<!--\n:::\n-->\n', 'unclosed fenced container', [':::\nx\n<!--\n:::\n-->']],
  ] as const) {
    for (const options of modes) {
      const result = parse(source, options);
      assert.equal(result.status, 'invalid', source);
      assert.equal(result.diagnostics[0]?.message, message, source);
      if (options.errorRecovery) {
        assert.ok(result.recovery);
        assert.deepEqual(result.recovery.children.filter(node => node.type === 'errorBlock').map(node => node.rawContent), raw, source);
      }
    }
  }
});

test('a body reports the first fault it reads before checking Grid geometry or the matrix budget', () => {
  for (const options of modes) {
    for (const source of [':::\n#\n--\na\n==\nb\n:::\n', ':::\na\n--\n#\n:::\n']) {
      const result = parse(source, { ...options, resourceBudget: { maxMatrixSlots: 1 } });
      assert.equal(result.status, 'invalid');
      assert.deepEqual(result.diagnostics.slice(0, 1).map(d => [d.category, d.severity, d.message]), [['syntax', 'error', 'empty heading']]);
    }
    const budget = { ...options, resourceBudget: { maxMatrixSlots: 1 } };
    const blank = parse(':::\na\n--\n \n:::\n', budget);
    assert.equal(blank.status, 'invalid');
    assert.equal(blank.diagnostics[0]?.message, 'empty grid cell');
    const result = parse(':::\na\n--\nb\n:::\n', budget);
    assert.equal(result.status, 'resource');
    assert.equal(result.diagnostics[0]?.category, 'resource');
  }
});

test('a Grid geometry error consumes its closer and leaves the following container intact', () => {
  const grid = ':::\na\n--\nb\n==\nc\n:::';
  for (const options of modes) {
    const result = parse(grid + '\n\n::: Box\nx\n:::\n', options);
    assert.equal(result.status, 'invalid');
    assert.deepEqual(result.diagnostics.map(d => [d.category, d.message]), [['semantic', 'ragged grid']]);
    if (options.errorRecovery) {
      assert.deepEqual(result.recovery?.children.map(node => node.type === 'errorBlock' ? node.rawContent : node.type), [grid, 'container']);
    }
  }
});

test('the first separator decides the ID scope of the blocks already read', () => {
  for (const options of modes) {
    for (const [body, message] of [
      ['{#i}', 'block id after blank line'], ['p\n{#i}', 'invalid block id suffix'],
      ['# h {#i}', 'block id {#i} not permitted at grid-cell scope'],
      ['p\n{#i}\n\nq', 'invalid block id suffix'],
    ]) {
      const result = parse(':::\n' + body + '\n--\na\n:::\n', options);
      assert.equal(result.status, 'invalid');
      assert.deepEqual([result.diagnostics[0]?.category, result.diagnostics[0]?.message], ['semantic', message]);
    }
    assert.equal(parse(':::\np\n{#i}\n:::\n', options).status, 'ok');
    assert.equal(parse(':::\n{#i}\n:::\n', options).diagnostics[0]?.category, 'syntax');
  }
});

test('a malformed item prefix ends the child before a table can take its line', () => {
  const source = '- i\n\n  | a | b |\n  | - | - |\n     - x | y\n';
  for (const options of modes) {
    const result = parse(source, options);
    assert.equal(result.status, 'invalid');
    assert.match(result.diagnostics[0]?.message ?? '', /nested list marker indented 5 spaces/u);
    if (options.errorRecovery) assert.equal(result.recovery?.children.length, 1);
  }
});

test('adjacent lined fences distinguish a nested lined header from the last paragraph', () => {
  for (const options of modes) {
    const result = parse('Box\n___\n\nNote\n___\n\nx\n___\n___\n', options);
    assert.equal(result.status, 'invalid');
    assert.deepEqual([result.diagnostics[0]?.category, result.diagnostics[0]?.message], ['semantic', 'forbidden container nesting']);
    assert.equal(parse('Box\n___\n\nNote\n___\n', options).status, 'ok');
  }
});

for (const seed of [20261130, 7, 11]) {
  test(`every block lies inside the block that holds it, and no separator is paragraph text outside inline code (seed ${seed})`, { timeout: 120_000 }, () => {
    let accepted = 0;
    for (const generate of [closerFragments, ownerFragments]) {
      for (const source of generate(6000, seed)) {
        for (const errorRecovery of [false, true]) {
          const result = parse(source, { errorRecovery });
          if (result.status !== 'ok') continue;
          accepted += 1;
          assert.equal(blockOutsideParent(result, source.length), null, JSON.stringify(source));
          assert.equal(separatorAsText(result, source), null, JSON.stringify(source));
        }
      }
    }
    assert.ok(accepted > 1000, 'the fragments must exercise the law on accepted inputs');
  });
}

for (const strict of [false, true]) {
  test(`container fragments close under validate, format and reparse (strict=${strict})`, { timeout: 120_000 }, () => {
    for (const seed of [20261130, 7, 11]) {
      assertFragmentClosure(closerFragments(4000, seed), strict);
      assertFragmentClosure(ownerFragments(4000, seed), strict);
    }
  });
}

test('the inline reader refuses a separator that its paragraph took for code-span content', () => {
  // The paragraph asks the tables' code-span lookup before it takes a separator line. A reader that then stands
  // outside a span at that line has read another token order, and the separator would become text.
  const text = 'a\n--\nb';
  const breaks = [{ position: 1, next: 2, sourceStart: 1, sourceEnd: 2, inCode: true },
    { position: 4, next: 5, sourceStart: 4, sourceEnd: 5 }];
  const tables = new InlineTables(text, 0, text.length, workFor(text));
  assert.throws(() => readRun(tables, 0, text.length, { set() {} }, {}, { breaks }),
    /a Grid separator was taken into a paragraph outside inline code/u);
});

test('the opener index calls no classifier, table reader or list marker test', () => {
  const root = join(import.meta.dirname, '../../src/parser');
  const index = readFileSync(join(root, 'container-index.ts'), 'utf8');
  assert.doesNotMatch(index, /\b(?:lineStart|sequenceBoundary|textBlockStart|tableHeader|readTable|rowCells|gridMarkerKind|gridSeparator|gridContinuation|scanListMarker)\b/u);
});

test('an item needs content on its marker line', () => {
  for (const options of modes) {
    for (const marker of ['- ', '+ ', '* ', '1. ', '2) ']) {
      for (const padding of ['', '\t', ' \t \t ']) {
        const result = parse(marker + padding + '\n\n   ___\n', options);
        assert.equal(result.status, 'invalid');
        const error = result.diagnostics[0];
        assert.deepEqual([error?.category, error?.message], ['syntax', 'empty list item']);
      }
    }
  }
});

test('the delimiter of a numeric TYPE is followed by an attached character', () => {
  for (const options of modes) {
    for (const name of ['9999999999.x', '9999999999)x', '1764460800.log', '1.x', '-x', '3.14']) {
      const source = name + '\n___\n\nx\n___\n';
      const result = parse(source, options);
      assert.equal(result.status, 'ok', name);
      const container = result.document.children[0];
      assert.ok(container?.type === 'container' && container.containerType === name);
      assert.equal(validate(result.document).status, 'ok');
      assert.deepEqual(format(result.document), { status: 'ok', diagnostics: [], source });
    }
    for (const marker of ['9999999999.', '9999999999) x']) {
      assert.equal(parse(marker + '\n___\n\nx\n___\n', options).diagnostics[0]?.message, 'ordered list number exceeds range');
    }
    assert.equal(parse('1764460800.log\n', options).diagnostics[0]?.message, 'list marker requires a space after it');
  }
});

test('a lined header must still be a header when written canonically', () => {
  for (const options of modes) {
    for (const marker of ['#', '##', '+', '*']) {
      const result = parse(marker + '\th\n___\n\nx\n___\n', options);
      assert.equal(result.status, 'invalid');
      const error = result.diagnostics[0];
      assert.deepEqual([error?.category, error?.severity, error?.message], ['semantic', 'error', 'ambiguous lined header']);
    }
  }
});

test('the first cell decides its ID fault even when another block fails before the separator', () => {
  const message = 'block id after blank line';
  for (const options of modes) {
    const example = parse(':::\n{#i}\n#\n--\na\n:::\n', options);
    assert.equal(example.status, 'invalid');
    assert.deepEqual([example.diagnostics[0]?.category, example.diagnostics[0]?.message], ['semantic', message]);
    if (options.errorRecovery) {
      assert.equal(example.diagnostics[1]?.message, 'empty heading');
      assert.deepEqual(example.recovery?.children.slice(0, 2).map(n => n.type === 'errorBlock' && n.rawContent), [':::\n{#i}', '#']);
    }
    for (const opener of [':::\n', '___\n\n::: Box\n']) {
      const closer = opener.startsWith('___') ? ':::\n___\n' : ':::\n';
      for (const [id, idError] of [['{#i}', message], ['# p {#i}', 'block id {#i} not permitted at grid-cell scope'], ['p\n{#i}', 'invalid block id suffix']] as const) {
        // The literal holds the apparent separator. Only the later baseline decides the ID scope.
        const tail = '# \n\n```\n--\n```\n';
        for (const grid of [false, true]) {
          const source = opener + id + '\n' + tail + (grid ? '--\na\n' : '') + closer;
          const result = parse(source, options);
          assert.equal(result.status, 'invalid');
          const errors = result.diagnostics.filter(d => d.severity === 'error');
          const expectsId = grid || id === '{#i}';
          const first = expectsId ? [grid ? 'semantic' : 'syntax', idError] : ['syntax', 'empty heading'];
          assert.deepEqual([errors[0]?.category, errors[0]?.message], first, source);
          if (options.errorRecovery) {
            const heading = errors[expectsId ? 1 : 0];
            assert.equal(heading?.message, 'empty heading', source);
            assert.equal(source.slice(heading.range?.start.offset, heading.range?.end.offset), '# ');
            const children = result.recovery!.children;
            assert.deepEqual(children.slice(0, expectsId ? 3 : 2).map(n => n.type === 'errorBlock' ? n.rawContent : n.type),
              expectsId ? [opener + id, '# ', 'codeBlock'] : [opener + id + '\n# ', 'codeBlock']);
          }
        }
      }
    }
    const source = ':::\n{#i}\n___\n- [x] k\n____\n- [x] k\n:::\n';
    const result = parse(source, options);
    assert.equal(result.status, 'invalid');
    assert.equal(result.diagnostics[0]?.message, message);
    if (options.errorRecovery) {
      let end = 0;
      for (const child of result.recovery!.children) {
        const range = result.annotations!.forNode(child)!.range;
        assert.ok(range.start.offset >= end);
        end = range.end.offset;
      }
    }
  }
});

test('Grid lookahead reads an image alt across a separator within a link and its wrapper', () => {
  const alt = [{ type: 'inlineCode', value: '^ b -- c' }];
  const image = { type: 'inlineImage', src: 's', alt };
  for (const wrapped of [false, true]) {
    const before = wrapped ? '<i>' : '';
    const after = wrapped ? '</i>' : '';
    const read = parse(':::\n[a ' + before + '^x![`^ b\n--\nc`](s)' + after + ' d](u)\n:::\n');
    if (wrapped) {
      // The superscript in the wrapper consumes the backtick. The separator ends the cell.
      assert.equal(read.status, 'invalid');
      assert.match(read.diagnostics[0]!.message!, /unclosed inline wrapper/u);
      continue;
    }
    assert.equal(read.status, 'ok');
    const children = [{ type: 'text', value: 'a ^x' }, image];
    assert.deepEqual(read.document.children, [{ type: 'container', form: 'fenced', containerType: null, title: null,
      children: [{ type: 'paragraph', children: [{ type: 'link', href: 'u', children: [...children, { type: 'text', value: ' d' }] }] }] }]);
  }
});
