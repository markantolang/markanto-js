/** Sources made of pieces of syntax, without regard to what they read as: 6000 of a seeded generator. */

import { generator } from './generator.ts';

// Pieces of syntax, with the spaces, tabs, U+000B, U+000C and line endings that decide where lines and blocks end.
const pieces = ['- ', '* ', '1. ', '> ', '#', '# ', ' #', '    ', '  ', ' ', '\t', '\v', '\f', '\n', '\n', '\r\n', '\r', 'a',
  'b ', '*', '_', '`', '```', '~~~', '|', '|-|', '-|-', '---', '===', '[a]: /u', '[a]', '[^1]: ', '[^1]', '<div>',
  '<!--', '-->', '\\', '&amp;', '[ ] ', '[x] ', 'www.a.bc', 'a@b.co', ':::', '::: ', '::::', ': ', '___', '{#a}',
  ' {#a}', ' {x=1}', '-- ', '```math', 'Ab', 'Ab\n___\n', '\n>\n> -- ',
  '**', '~', '~~', '==', '++', '^', '$', '$$', '字', '<m lang=a>', '<m video>', '<m>', '</m>', '[a](b)', '![a](b)', '\n*a*',
  '\n> [!NOTE]\n> ', '<ab:c>', '\n\n<m video>[a](b)', '\n\n![a](b)', '</m>\n\n', '\n\n'];

export function* pieceSources(): Iterable<string> {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(11);
  const next = () => random() >>> 16;
  for (let round = 0; round < 6000; round += 1) {
    let source = '';
    for (let count = 3 + (next() % 20); count > 0; count -= 1) source += pieces[next() % pieces.length];
    yield source;
  }
}
