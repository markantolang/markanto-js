import assert from 'node:assert/strict';
import test from 'node:test';
import { format, parse, validate } from '../../src/index.ts';
import { measureInlineWork } from '../helpers/measure-work.ts';

function nestedCandidates(n: number): string {
  let source = '';
  for (let i = 0; i < n; i++) source += (i % 2 ? '<b>' : '<i>') + '[^[a](p^';
  source += ')'.repeat(n) + ' `]`'.repeat(n);
  for (let i = n - 1; i >= 0; i--) source += i % 2 ? '</b>' : '</i>';
  return source + '\n';
}

/** Real wrappers to any depth: `open` before each inner one, `close` after it. */
function nest(n: number, open: string, close: string): string {
  let source = '';
  for (let i = 0; i < n; i++) source += (i % 2 ? '<b>' : '<i>') + open;
  source += 'x';
  for (let i = n - 1; i >= 0; i--) source += close + (i % 2 ? '</b>' : '</i>');
  return source + '\n';
}

const families: [string, 'ok' | 'invalid', (n: number) => string][] = [
  ['subscripts bounded by sibling wrappers in a label', 'ok', n => '[a ' + '<m lang=en>~x</m>`~` '.repeat(n) + 'b](u)\n'],
  // The brackets in each superscript pair, so its destination-looking text remains inside the wrapper.
  ['openers, carets and destinations before a shared suffix of code spans', 'ok', nestedCandidates],
  ['nested wrappers, an image around each inner one', 'ok', n => nest(n, '![a ', ' b](u)')],
  ['nested wrappers, each with an unanswered opener and carets', 'ok', n => nest(n, '[a ^b[', 'c^ ^d]^')],
  ['many openers, no closer', 'ok', n => '['.repeat(n) + 'a\n'],
  ['many closers, no opener', 'ok', n => 'a' + ']'.repeat(n) + '\n'],
  ['many closers before `(`, no opener', 'ok', n => 'a' + '](u) '.repeat(n) + '\n'],
  ['openers, then one `](` each', 'invalid', n => '['.repeat(n) + 'a' + '](u)'.repeat(n) + '\n'],
  ['nested brackets, no destination', 'ok', n => '['.repeat(n) + 'a' + ']'.repeat(n) + '\n'],
  ['pattern `[ (](` repeated', 'invalid', n => '[ (]( '.repeat(n) + '\n'],
  ['pattern `![[]()` repeated', 'invalid', n => '![[]()'.repeat(n) + '\n'],
  ['unclosed links `[a](<b`', 'invalid', n => '[a](<b '.repeat(n) + '\n'],
  ['image openers nested in one link', 'ok', n => '[' + '!['.repeat(n) + 'x' + '](u)'.repeat(n) + '](v)\n'],
  ['carets holding brackets after one opener', 'ok', n => '[a ' + '^x]^ '.repeat(n) + '\n'],
  ['carets holding brackets, each after its own opener', 'invalid', n => '[^a]^'.repeat(n) + '\n'],
  ['bare URLs holding brackets after one opener', 'ok', n => '[a ' + 'https://x/[b] '.repeat(n) + '\n'],
  ['footnote spellings, the last unclosed', 'invalid', n => '[^n]'.repeat(n) + '[^n\n'],
  ['literal links and footnotes in one label', 'ok', n => '[' + '\\[a\\](b) [\\^n] '.repeat(n) + 'x](u)\n'],
  ['wrappers in one label', 'ok', n => '[a ' + '<i>b]</i> '.repeat(n) + 'c](u)\n'],
  ['wrappers nested in one label, a bracket in each', 'ok', n => '[a ' + '<i>[<b>]'.repeat(n) + 'x' + '</b></i>'.repeat(n) + '](u)\n'],
  ['a row of links with escaped pipes in their labels', 'ok', n => '| ' + '[a\\|b](u) | '.repeat(n) + 'x |\n| ' + '--- | '.repeat(n) + '--- |\n'],
  ['a row with an opener in every cell', 'ok', n => '| ' + '[a | '.repeat(n) + 'x |\n| ' + '--- | '.repeat(n) + '--- |\n'],
  ['a row with partial destinations inside scripts in successive cells', 'ok', n =>
    '| ' + '\\[ | ^](<a^ | \\[ | ^>)](u)^ | '.repeat(n).trimEnd() + '\n| ' + '--- | '.repeat(4 * n).trimEnd() + '\n'],
  ['paragraph lines that each begin an image that never ends', 'ok', n => '![a\n'.repeat(n)],
];

for (const [family, status, make] of families) {
  test('work per source unit stays level for ' + family, () => {
    const samples = [64, 256, 1024].map(size => {
      const source = make(size);
      const parsed = measureInlineWork(() => parse(source));
      assert.equal(parsed.result.status, status);
      const steps = [parsed.units];
      if (parsed.result.status === 'ok') {
        const tree = parsed.result.document;
        for (const operation of [format, validate]) {
          const measured = measureInlineWork(() => operation(tree));
          assert.equal(measured.result.status, 'ok');
          steps.push(measured.units);
        }
      }
      return steps.map(count => count / source.length);
    });
    for (const sample of samples.slice(1)) {
      sample.forEach((value, i) => assert.ok(value <= samples[0]![i]! + 0.5, JSON.stringify(samples)));
    }
  });
}
