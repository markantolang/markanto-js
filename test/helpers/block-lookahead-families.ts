/**
 * Input families against the questions block recognition asks about a line's inline content (spec 15.1, steps 10
 * and 11): is it a table row, is it a table header, does a resource fill it. Both confirmed and declined candidates pass from one reader to another.
 */
type Family = (n: number) => string;

/** Every kind of marker the inline tables index, before a run that each sparse sweep visits. */
const markers = (n: number, tail: string): string =>
  "![ ![![a](u 't')](a \"t\") ![x](<u> (t)) ](u) <tag> <https://" + '\\'.repeat(n) + ' > ' + tail;

/** A table followed immediately by a resource, a declined candidate and another confirmed header. */
function tableAndResource(n: number): string {
  return '| [h](u) |\n| --- |\n| [body](v) |\n![a](u)\n' + markers(n, '`\\|`') +
    '\n| --- |\n![x](u) | y\n| --- | --- |\n';
}

function prefixed(source: string, prefix: string): string {
  return source.trimEnd().split('\n').map(line => prefix + line + '\n').join('');
}

export const linedFenceFamilies = [
  ['tables around an anonymous lined fence', (n: number) => 'a | [x](u)\n --- | ---\n___\nc | [y](v)\n --- | ---\n___\n'.repeat(n)],
  ['a block resource before an anonymous lined fence', (n: number) => 'p\n![a](u)\n___\n<m lang=en>body</m>\n___\n'.repeat(n)],
] as const;

export const blockFamilies: readonly (readonly [string, Family, ('quote' | 'list')?])[] = [
  ...linedFenceFamilies,
  ['a header candidate whose only pipe is in a code span', n => 'p\n' + markers(n, '`|`') + '\n| --- |\n'],
  ['the same in a quote', n => '> p\n> ' + markers(n, '`|`') + '\n> | --- |\n', 'quote'],
  ['a row, header and resource candidate after a table', n => '| h |\n| - |\n' + markers(n, '`|`') + '\n| --- |\n'],
  ['a heading above a separator', n => 'p\n# ' + markers(n, '| a').slice(2) + '\n| --- | --- |\n'],
  ['image-led continuation lines', n => 'p\n' + ('![a](u) ' + 'x'.repeat(16) + '\n').repeat(n / 16)],
  ['wrapper-led continuation lines', n => 'p\n' + ('<m lang=en>![a](u)</m> ' + 'x'.repeat(8) + '\n').repeat(n / 16)],
  ['images before hard breaks', n => 'p\n' + ('![a](u)\\\n').repeat(n / 8) + 'q\n'],
  ['alternating text and block images', n => ('text\n![a](u)\n').repeat(n / 8)],
  ['alternating text and one-row tables', n => ('text\na | b\n- | -\n').repeat(n / 8)],
  ['escaped pipes above separators', n => ('a \\| `b|c` [d|e](f)\n| --- |\n').repeat(n / 16)],
  ['a long label that never closes on its line', n => 'p\n![' + 'a ['.repeat(n) + '\n| --- |\n'],
  ['nested images that fill the line', n => 'p\n' + '!['.repeat(n) + 'a' + '](u)'.repeat(n) + '\n'],
  ['nested images with a trailing word', n => 'p\n' + '!['.repeat(n) + 'a' + '](u)'.repeat(n) + ' x\n'],
  ['a wrapper whose closer is on a later line', n => 'p\n<m lang=en>![' + 'a '.repeat(n) + '\n](u)</m> x\n'],
  ['a typed wrapper with a caption', n => '<m video>[' + 'a'.repeat(n) + '](u)\\\n*' + 'c '.repeat(n) + 'c*</m>\n'],
  ['a table and resource in a quote', n => prefixed(tableAndResource(n), '> '), 'quote'],
  ['a table and resource in a list item', n => '- intro\n\n' + prefixed(tableAndResource(n), '  '), 'list'],
  ['a declined candidate in a list paragraph', n => '- p\n  ' + markers(n, '`\\|`') + '\n  | --- |\n', 'list'],
  ['rows and resources in a long text range', n => (tableAndResource(16) + 'end [x](u)\n').repeat(n / 16)],
  ['a heading with a pipe in a label after a table', n => '| h |\n| - |\n# [x|y](u)\n' + markers(n, '`|`') + '\n| --- |\n'],
  ['a questioned row after a diagnosed row', n => ('| h |\n| - |\n| a | b |\n' + markers(16, '`|`') + '\n').repeat(n / 16)],
  ['a resource passed out of a failed fenced body', n => ':::\n<m video>[\n' + markers(n, '`|`') + '\n:::\n'],
];
