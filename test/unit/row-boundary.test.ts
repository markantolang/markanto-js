import assert from 'node:assert/strict';
import test from 'node:test';
import { LineFacts } from '../../src/parser/line-facts.ts';
import { rowCells } from '../../src/parser/tables.ts';
import { workFor } from '../helpers/measure-work.ts';

function checkCut(row: string, pipes: number[]): void {
  const facts = new LineFacts(row, 0, row.length, workFor(row));
  Object.defineProperty(facts, 'tables', { get() { assert.fail('the row cut asked for inline tables'); } });
  assert.deepEqual(rowCells(facts)?.pipes, pipes, row);
}

test('row boundaries depend only on backslash pairs and pipes', () => {
  for (const [left, right] of [['`a', 'b`'], ['$`x', 'y`$'], ['<i>x', 'y</i>'],
    ['<m data-x="a', 'b">c</m>'], ['<https://a', 'b>'], ['[t](a', 'b)']]) {
    for (let count = 0; count <= 4; count++) {
      const prefix = '|' + left + '\\'.repeat(count);
      const row = prefix + '|' + right + '|';
      checkCut(row, count % 2 ? [0, row.length - 1] : [0, prefix.length, row.length - 1]);
    }
  }
});

test('each exposed pipe cuts even inside nested or incomplete inline syntax', () => {
  const tokens = [
    '<m data-x="</m>|x">z</m>', '<m audio>[t](a|b.mp3)</m>', '<i>a <i>b</i> c</i>',
    '[outer [inner](in) end](out)', '[t](/x "ti|tle")', '<a|b@c.de>', 'xhttps://a|b', '!https://a|b',
    '`unclosed', '[label](unbalanced', '<m lang=en>unclosed',
  ];
  for (const content of ['a', 'b|c', 'de', 'f g']) {
    tokens.push(`\`${content}\``, `[${content}](/u?x=${content})`, `![${content}](/i)`,
      `<i>${content}</i>`, `<m lang=en>${content}</m>`, `<m data-k="${content}">${content}</m>`);
  }
  for (const token of tokens) {
    const row = token + '|z';
    checkCut(row, [...row.matchAll(/\|/gu)].map(match => match.index));
  }
});
