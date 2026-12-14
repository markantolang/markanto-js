/**
 * Lines placed where each question about a line is asked: what starts at it (§15.1), where its content ends
 * (§4.4, §4.5, §7.7), and whether it is a table header (§12.3). Every generator is seeded.
 */
import { mulberry32 } from './generate-source.ts';

/** A seeded choice among items. */
function chooser(seed: number): { random: () => number; pick: <T>(items: readonly T[]) => T } {
  const random = mulberry32(seed);
  return { random, pick: items => items[Math.floor(random() * items.length)]! };
}

const startLines = [
  'p', 'q r', ' p', '    p', '\tp', 'Type', 'Type title', '-x', ':x', '1.x', '+', '2.5', '#h',
  '# h', '###### h', '####### h', '- i', '* i', '+ i', ': d', '1. i', '7) i', '- [ ] t', '-', '- ', '> q', ' > q', '>q',
  '---', '***', '- - -', '* * *', '--', '==', '===', '=', '::', '^', '<', ':::', ':::: Box', ':::x', '___', '____', '_____', ' ___', '__',
  '```', '```js', '``` a`b', '~~~', '<!-- c -->', '<!--', '-->', '{#id}', '{#id', 'x {#id}', '[^n]: note', '[^n]:', 'x[^n]',
  '| a |', '| - |', 'a | b', '- | -', ':-: | :-:', '--|--', '|', '', '', ' ', '\u00a0',
  '![a](u)', '![a](u) x', '![a](u)\\', '<m lang=en>x', 'x</m>', '<m video>[a](u)</m>', '<m download>[a](u)</m> x',
  '*c*', '* c*', '\\* c*', '**', '`a', 'b`', '[a', 'b](u)', '*a', 'b*', '\\', 'x\\', 'x  ',
];
const startContexts: readonly (readonly [string, (body: readonly string[]) => string])[] = [
  ['document', body => body.join('\n') + '\n'],
  ['lined body', body => '___\n\n' + body.join('\n') + '\n___\n'],
  ['lined body, opener ____', body => '____\n\n' + body.join('\n') + '\n____\n'],
  ['typed lined body, opener _____', body => 'Box t\n_____\n' + body.join('\n') + '\n_____\n'],
  ['fenced body', body => ':::\n' + body.join('\n') + '\n:::\n'],
  ['fenced body in a lined body', body => '___\n\n::: Box\n' + body.join('\n') + '\n:::\n___\n'],
  ['grid cell', body => ':::\nx\n--\n' + body.join('\n') + '\n:::\n'],
  ['quote', body => body.map(line => '> ' + line + '\n').join('')],
  ['nested quote', body => '> p\n' + body.map(line => '>> ' + line + '\n').join('')],
  ['list item', body => '- i\n\n' + body.map(line => (line ? '  ' + line : '') + '\n').join('')],
  ['list item, first paragraph', body => body.map((line, i) => (i ? (line ? '  ' + line : '') : '- ' + line) + '\n').join('')],
  ['after a table', body => '| h |\n| - |\n' + body.join('\n') + '\n'],
  ['after a heading', body => '# h\n' + body.join('\n') + '\n'],
];

/** Two to five lines from the starts of §15.1 and their near misses, in every context a sequence of blocks has. */
export function* startFragments(count: number, seed: number): Generator<string> {
  const { random, pick } = chooser(seed);
  for (let i = 0; i < count; i += 1) {
    const body = Array.from({ length: 2 + Math.floor(random() * 4) }, () => pick(startLines));
    yield pick(startContexts)[1](body);
  }
}

const padding = [' ', '\t', '\u00a0', '\u3000', '&nbsp;', '&Tab;', '&#32;', '&#x20;', '&#9;', '&#160;', '&#x3000;', '&emsp;'];
const nearPadding = ['&amp;', '&#38;nbsp;', '\\&nbsp;', '\\\\&nbsp;', '&nbsp', 'nbsp;', ';', '&', '&#xfeff;', '&#x200b;',
  '&NewLine;', '&#10;', '&#x85;', '&NBSP;', '\\', '\\\\', 'x', '*', '&#42;', '\\*', '`', '|'];
const primaries = ['![a](u)', '![a](u "t")', '<m lang=en>![a](u)</m>', '<m group=g>![a](u)</m>', '<m download>[a](u)</m>',
  '<m video>[a](u)</m>', '<m lang=en>![a](u)', '<m video>[a](u)', '<m group=g>![a](u) ', '![a `x`](u)', '![](u)',
  '![a](<u v>)', '![a&nbsp;](u)', '[a](u)'];
const afterBreak = ['q', '*c*', '**', '***', '****', '* c*', '\\* c*', '\\*c*', '\\**', '&#42;*', '&#42;c*', '*c* *d*', '*c* d',
  '&nbsp;*c*', '*c*&nbsp;', ' *c*', ' **', '\u00a0*c*', '*c*</m>', ' *c*</m>', '*c* </m>', '*c*</m> ', '**c**', '*`c`*', '_c_',
  '*c\\*', '*c*\\', '', '&nbsp;', '| - |', '- i', '# h', '___', '{#id}', '![b](v)', '<i>c</i>'];
const breaks = ['\n', '\\\n', '  \n', ' \\\n', '\\\\\n', '\\ \n'];
const edgeFrames: readonly ((line: string, pick: <T>(items: readonly T[]) => T) => string)[] = [
  line => line + '\n',
  line => 'p\n' + line + '\n',
  (line, pick) => line + pick(breaks) + pick(afterBreak) + '\n',
  (line, pick) => 'p\n' + line + pick(breaks) + pick(afterBreak) + '\n',
  (line, pick) => 'p' + pick(breaks) + line + pick(breaks) + pick(afterBreak) + '\nq\n',
  (line, pick) => '> ' + line + pick(breaks) + '> ' + pick(afterBreak) + '\n',
  (line, pick) => '- ' + line + pick(breaks) + '  ' + pick(afterBreak) + '\n',
  (line, pick) => '- i\n\n  ' + line + pick(breaks) + '  ' + pick(afterBreak) + '\n',
  line => '[a\n' + line + '\nb](u)\n',
  line => '*a\n' + line + '\nb*\n',
  line => '==a\n' + line + '\nb==\n',
  line => '<m lang=en>x\n' + line + '\ny</m>\n',
  (line, pick) => ':::\nx\n--\n' + line + pick(breaks) + pick(afterBreak) + '\n:::\n',
  (line, pick) => '____\n\n' + line + pick(breaks) + pick(afterBreak) + '\n____\n',
  (line, pick) => '# h\n' + line + pick(breaks) + pick(afterBreak) + '\n{#id}\n',
  (line, pick) => '| h |\n| - |\n' + line + pick(breaks) + pick(afterBreak) + '\n',
];

/** A primary between edge pieces, before each kind of break and each kind of next line: the resource question's edges. */
export function* edgeFragments(count: number, seed: number): Generator<string> {
  const { random, pick } = chooser(seed);
  const edge = (): string => Array.from({ length: Math.floor(random() * 3) },
    () => random() < 0.75 ? pick(padding) : pick(nearPadding)).join('');
  for (let i = 0; i < count; i += 1) yield pick(edgeFrames)(edge() + pick(primaries) + edge(), pick);
}

const rowPieces = ['a', 'b c', '|', ' | ', '\\|', '`|`', '`', '[x|y](u)', '[x', '](u)', '^a|b^', '<http://x|y>', '<m data-x="|">',
  '</m>', '$`|`$', '*', '**', '-', ':', '--', ':-:', '---', ' ', '\\', '&#124;', '&nbsp;', '#', '>', '1.', '![a](u)'];
const separatorLines = ['| --- |', '--- | ---', '| --- | --- |', '|:-:|', '| - | - | - |', '---', '--|--', '--\\|--', '- | -',
  ':-- | --:', '|', '| -- | x |', '\\| --- |', '|---', '---|', ' | - | ', '\u00a0| - |', '-|-\\', ':|:'];
const tableFrames: readonly ((header: string, separator: string, row: string) => string)[] = [
  (header, separator) => header + '\n' + separator + '\n',
  (header, separator, row) => header + '\n' + separator + '\n' + row + '\n',
  (header, separator, row) => 'p\n' + header + '\n' + separator + '\n' + row + '\n',
  (header, separator, row) => header + '\n' + separator + '\n' + separator + '\n' + row + '\n',
  (header, separator, row) => row + '\n' + header + '\n' + separator + '\n' + header + '\n' + separator + '\n',
  (header, separator, row) => '> ' + header + '\n> ' + separator + '\n> ' + row + '\n',
  (header, separator) => '- ' + header + '\n  ' + separator + '\n',
  (header, separator) => '- ' + header + '\n- ' + separator + '\n',
  (header, separator, row) => '- ' + header + '\n  - ' + separator + '\n  - ' + row + '\n',
  (header, separator, row) => ':::\n' + header + '\n' + separator + '\n--\n' + row + '\n:::\n',
  (header, separator, row) => '____\n\n' + header + '\n' + separator + '\n___\n' + row + '\n____\n',
  (header, separator) => '# h\n' + header + '\n' + separator + '\n{#id}\n',
];

/** A row of pipe-bearing pieces above every kind of separator: the header question and the pipes that answer it. */
export function* tableFragments(count: number, seed: number): Generator<string> {
  const { random, pick } = chooser(seed);
  const row = (): string => Array.from({ length: 1 + Math.floor(random() * 6) }, () => pick(rowPieces)).join('');
  for (let i = 0; i < count; i += 1) yield pick(tableFrames)(row(), pick(separatorLines), row());
}

/** Fragments whose ownership is decided inside a block reader, after dispatch. */
export function* readerFragments(count: number, seed: number): Generator<string> {
  const { pick } = chooser(seed);
  const atoms = ['[a](u "`")', '[a](u`v)', '![a](u "`")', '<m data-x="`">x</m>',
    '^z`^', '~z`~', '<https://x.org/`>', '$`a`b`$', '`code`'];
  for (let i = 0; i < count; i += 1) {
    const marker = pick(['--', '==', '::']);
    const blank = pick(['', ' ', '  ', '\t']);
    const header = pick(['-', '1.', '-  ', '*', '- [ ]', '1) [X]', '9999999999. x', '-x', ': d', '# h', 'Box']);
    yield pick([
      ':::\np ' + pick(atoms) + '\n' + marker + '\np ' + pick(atoms) + '\n:::\n',
      ':::\n> q\n--' + blank + '\nx\n:::\n',
      pick(['', '\t']) + header.replace(' ', pick([' ', '\t'])) + '\n___\n\nx\n___\n',
      '- a\n' + blank + '\n' + pick(['{#id}', '- - -', '- b']) + '\n',
      '- a\n  ```\n' + blank + '\n  ```\n- b\n',
      '- ' + pick(padding) + '[x](u)\n',
    ]);
  }
}
