import { mulberry32 } from './generate-source.ts';

const linePieces = [
  '![', '![a](u)', '![a](u "t")', '](u)', '](bad dest', '](', ']', '[', '[a](u)', '[b|c](v)', '[d](v "")', '[^n]',
  '<m lang=en>', '<m group=g>', '<m video>', '<m download>', '<m data-x="|">', '<m', '</m>', '<i>', '</i>', '<b>', '</b>',
  '`', '`|`', '``', '$`', '`$', '|', ' | ', '\\|', '\\', '\\\\', '*', '**', '_', '*c*', ' ', ' ', 'a', 'word', 'x y',
  '<http://x|y>', 'https://e.org/a|b', '&amp;', '^a|b^', '(', ')', '"', '-', ':', '#', '>', '{#id}', '\u00a0', '\u0001',
];
const captions = ['*c*', '*c*</m>', '*c', '* c*', '*a* b *c*', '**', '*a </m> b*</m>', '_c_', 'c'];
const separators = ['| --- |', '--- | ---', '| --- | --- |', '|:-:|', '| - | - | - |', '---', '| -- | x |'];

/** Lines assembled from the pieces block recognition looks for, placed where each of its questions is asked. */
export function* blockFragments(count: number, seed: number): Generator<string> {
  const random = mulberry32(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const line = (): string => {
    const opener = random() < 0.6 ? pick(['![', '<m lang=en>![', '<m group=g>', '<m video>[', '<m download>[', '| ', '![a](u)', '<m lang=en>']) : '';
    return opener + Array.from({ length: Math.floor(random() * 9) }, () => pick(linePieces)).join('');
  };
  const frames: readonly ((body: string) => string)[] = [
    body => body + '\n',
    body => 'p\n' + body + '\n',
    body => 'p\n' + body + '\nq\n',
    body => body + '\n' + pick(separators) + '\n',
    body => 'p\n' + body + '\n' + pick(separators) + '\n',
    body => 'p\n' + body + '\n' + pick(separators) + '\n' + line() + '\n',
    body => '| h |\n| - |\n' + body + '\n',
    body => '| h | i |\n| - | - |\n' + body + '\n' + pick(separators) + '\n',
    body => body + '\\\n' + pick(captions) + '\n',
    body => 'p\n' + body + '\\\n' + pick(captions) + '\n',
    body => 'p\n' + body + '\\\n' + line() + '\n',
    body => '> p\n> ' + body + '\n> ' + pick(separators) + '\n',
    body => '- p\n  ' + body + '\n  ' + line() + '\n',
    body => '- ' + body + '\n- ' + pick(separators) + '\n',
    body => 'p\n  ' + body + '\n',
    body => 'p\n' + body + '\n' + line() + '\n' + line() + '\n',
    body => '*a\n' + body + '\nb*\n',
    body => '[a\n' + body + '\nb](u)\n',
    body => ':::\n' + body + '\n' + line() + '\n:::\n',
  ];
  for (let i = 0; i < count; i += 1) yield pick(frames)(line());
}

/** Complete carriers exercise label reading on both sides of the paragraph / block-resource boundary. */
export function* typedLabelFragments(): Generator<string> {
  const labels = [
    'a\nb', 'a\nb\nc', 'a\u00a0\n b', '\nb', 'a\n', '\nb\n',
    '*a\nb*', '**a\nb**', '~~a\nb~~', '<i>a\nb</i>', '<b>a\nb</b>',
    '<m lang=en>a\nb</m>', '![a\nb](v)', '<m group=g>![a\nb](v)</m>',
    '`a\nb`', '$`a\nb`$', '--a\nb--', '++a\nb++', '==a\nb==', 'a\\\nb',
  ];
  for (const opener of ['<m download>', '<m download lang=en>', '<m audio>', '<m video>', '<m embed>']) {
    for (const label of labels) {
      const resource = `${opener}[${label}](u)</m>`;
      yield `x ${resource}\n`;
      yield `x <m lang=de>${resource}</m>\n`;
      yield `> x ${resource.replaceAll('\n', '\n> ')}\n`;
      yield `- x ${resource.replaceAll('\n', '\n  ')}\n`;
      yield `p\n${resource}\n`;
      yield `${resource}\n`;
    }
    yield 'x ' + opener + '![$`a\nb`$](u)</m>\n';
  }
}

/** Vary the text on the far side of a boundary while keeping the opener on the near side. */
export function* boundaryFragments(): Generator<string> {
  for (const left of ['<m lang=en>`<m data-x="`</m>', '[a `[b` ](<u', '![a `[b` ](<u']) {
    for (const right of ['">', '&#34;>', 'v>)', 'x', '&nbsp;', '&Tab;', '&#160;']) {
      const row = `| ${left} | ${right} |\n`;
      yield row + '| --- | --- |\n';
      yield '| h | i |\n| --- | --- |\n' + row;
    }
  }
  for (const ws of ['&nbsp;', '&Tab;', '&#160;']) {
    for (const body of [ws, ws + 'a', 'a' + ws, ws + '![a](u)', '![a](u)' + ws,
      ws + '<m download>[a](u)</m>', '<m lang=en>![a](u)</m>' + ws]) {
      yield body + '\n';
      yield 'p\n' + body + '\nq\n';
      yield '[a\n' + body + '\nb](u)\n';
      yield '*a\n' + body + '\nb*\n';
      yield '> p\n> ' + body + '\n> q\n';
      yield '- p\n  ' + body + '\n';
    }
    yield `[${ws}\nb](u)\n`;
    yield `[a\n${ws}](u)\n`;
    yield `a\n\`${ws}\nb\`\n`;
    yield `a\\\n${ws}b\n`;
  }
  for (const header of ['a \\| b', '^a|b^', '\\| a \\|']) {
    for (const separator of ['--|--', '--\\|--', '| --- |']) yield header + '\n' + separator + '\n';
  }
}
