export const nestedAngles = (n: number) => '![<'.repeat(n) + 'a' + '](u)'.repeat(n);

/** Each family grows a single label candidate. Brackets inside tighter tokens
 * leave its opener pending. */
export const labelFamilies = [
  ['escapes', String.raw`\[\]`, 'ok'],
  ['inline code', '`[]`', 'ok'],
  ['inline math', '$`[]`$', 'ok'],
  ['superscripts', '^[]`^', 'ok'],
  ['subscripts', '~[]$~', 'ok'],
  ['metadata attributes', '<m data-x="a []">m</m>', 'ok'],
  ['emphasis tags', '<i>\\[</i><b>\\]</b>', 'ok'],
  ['image destinations and titles', '![x](u] "a]")', 'ok'],
  ['direct links', '[x](u "]")', 'invalid'],
  ['footnote references', '[^n]', 'invalid'],
  ['bracketed email', '\\[<a@b.co>', 'invalid'],
  ['bracketed URLs', '<https://x/[]>', 'invalid'],
  ['bare URLs', 'https://x/[]', 'invalid'],
] as const;

export const risingCodeRuns = (n: number): string =>
  '[a ' + Array.from({ length: n }, (_, i) => 'x' + '`'.repeat(i + 1)).join('') + ' b](u)';

export const inlineFamilies = [
  ['scripts holding brackets in a candidate', (n: number) => '[a ' + '^a[b^ ~c[d~ '.repeat(n) + 'z](u)', 'ok'],
  ['labels beside scripts', (n: number) => '[x^2](u)^a^ [~b](v)~c~ '.repeat(n), 'ok'],
  ['code spans and brackets in one label', (n: number) => '[a ' + '`[]` x '.repeat(n) + 'b](u)', 'ok'],
  ['image alts containing an angle opener', nestedAngles, 'ok'],
  ['metadata bodies crossing image labels', (n: number) => '<m lang="en">a'.repeat(n) + '!['.repeat(n) + '](u)</m>'.repeat(n), 'invalid'],
  ['metadata bodies starting with a bracket', (n: number) => '<m lang="en">[a'.repeat(n) + '!['.repeat(n) + '](u)</m>'.repeat(n), 'invalid'],
  ['metadata closer followed by a footnote', (n: number) => '<m lang="en">'.repeat(n) + ' >'.repeat(n) + '</m>[^n]'.repeat(n), 'invalid'],
  ['destinations cut by alternating wrappers', (n: number) => '<b>[a`![^n](b`<i>[a`![^n](b`'.repeat(n) + '</i>)</b>)'.repeat(n), 'ok'],
  ['backtick runs of rising length in one candidate', risingCodeRuns, 'invalid'],
  ...labelFamilies.map(([name, token, status]) =>
    [name + ' in one label candidate', (n: number) => '[a ' + (token + ' ').repeat(n) + 'b](u)', status] as const),
  ['bare schemes in one URL within a candidate', (n: number) => '[ ' + 'http://x[]'.repeat(n) + ' b](u)', 'invalid'],
  ['URL tails cut by a cell', (n: number) => '| [ ' + 'xhttp://x'.repeat(n) + '!'.repeat(n) + '| z |\n| --- | --- |', 'ok'],
  ['a wrapper ending between carets after complete superscripts', (n: number) => '[a ' + '\\[<i>^a^</i> '.repeat(n) + '<i>^b</i>^](u)', 'ok'],
] as const;

/** Alternate carriers so deeper nesting does not introduce direct same-kind spans. */
export function nestedPrimaryText(n: number): string {
  let body = '<m lang=en>*a*](u)</m>';
  for (let i = 1; i < n; i += 1) {
    const d = i % 2 ? '**' : '*';
    body = '<m lang=en>' + d + '`[`' + body + d + '](u)</m>';
  }
  return 'p ' + body + '\n';
}

export function nestedCutValue(n: number): string {
  let body = 'x]\\(' + 'a'.repeat(8 * n);
  for (let i = 1; i <= n; i += 1) {
    const d = i % 2 ? '*' : '**';
    body = '<m lang=en>' + d + body + d + '</m>';
  }
  return 'p ' + body + ')\n';
}

export function cutMetadataTag(n: number): string {
  let body = 'x'.repeat(8 * n);
  for (let i = n; i > 0; i -= 1) {
    const tag = i % 2 ? 'i' : 'b';
    body = '<' + tag + '><m lang=en>' + body + ' `<m data-x="` </m></' + tag + '> `">` </m></m>';
  }
  return 'p ' + body + '\n';
}

type Family = (n: number) => string;
const repeat = (unit: string): Family => n => unit.repeat(n);

// Pathological inline families exercised by cmark, commonmark.js, markdown-it and pulldown-cmark.
export const researchFamilies: Family[] = [
  n => '*'.repeat(n) + 'a' + '*'.repeat(n),
  n => '*a **a '.repeat(n) + 'b' + ' a** a*'.repeat(n),
  ...['a_ ', '_a ', '*a_ ', '*_ '].map(repeat),
  n => '*a '.repeat(n) + '_a*_ '.repeat(n),
  n => 'a**b' + 'c* '.repeat(n),
  ...['*_* _ ', '**_* ', 'a***', 'a***_b__', 'a***b~~', '*~~\u00a0', '**x [a*b**c*](d)',
    'a]', 'a] ', '[a', '[a ', '[ a_', '[ a_ ', '[*_a', '[ (](', '[ (]( ', '![[]()', '[[]()'].map(repeat),
  n => '['.repeat(n) + 'a' + ']'.repeat(n),
  ...['[a](<b', '[a](<', '[](<', '[a](b', '[](', '["[]]\\('].map(repeat),
  n => '[' + '\\'.repeat(n) + '\n',
  n => '[test](\\url "' + '\\'.repeat(n) + '\n',
  n => Array.from({ length: n }, (_, i) => 'e' + '`'.repeat(i + 1)).join(''),
  repeat('``\\'), repeat('\\``'), n => '`a`'.repeat(n) + '`',
  n => '<'.repeat(n) + '>', n => 'https://example.org?' + '*'.repeat(n) + 'a',
  repeat('[^x]\n'), n => 'x' + ' '.repeat(n) + 'x  \nx',
];

export const tableFamilies: Family[] = [
  n => '!['.repeat(n) + '\\]x' + '](a(b)c)'.repeat(n),
  n => '!['.repeat(n) + '![^ref](v)' + '](<a\\>b>)'.repeat(n),
  n => '!['.repeat(n) + 'x' + '](u "t\\\"x")'.repeat(n),
  n => '!['.repeat(n) + 'x' + "](u 't\\'x')".repeat(n),
  n => '!['.repeat(n) + 'x' + '](u (t\\)x))'.repeat(n),
  n => '[x](v' + ' \t'.repeat(n) + '"title")',
  n => '<b><i>'.repeat(n) + 'a' + '</i></b>'.repeat(n),
  n => '<m data-x="</m>"><i>'.repeat(n) + 'a' + '</i></m>'.repeat(n),
  n => '<tag \\>'.repeat(n) + '>',
  n => '`'.repeat(n) + 'a`b' + '`'.repeat(n),
  n => '$`'.repeat(n) + 'x`$',
];

/** Tag, label and cell workloads that complement the nested inline families. */
export const reviewFamilies: readonly (readonly [string, Family])[] = [
  ['review 1: T1 quoted <m tags (rebuilt)', n => 'p ' + '<m data-x="<m lang=en>">a</m> '.repeat(n) + '\n'],
  ['review 1: T4 one tag, n attributes (rebuilt)', n => '<m ' + Array.from({ length: n }, (_, i) => `data-a${i}="v"`).join(' ') + '>x</m> y\n'],
  ['review 1: FN1 nested images, long footnote id', n => '!['.repeat(n) + '[^' + 'a'.repeat(8 * n) + ']' + '](u)'.repeat(n) + ' x\n'],
  ['review 1: D5 image-led continuation lines', n => 'p\n' + ('![a](u) ' + 'x'.repeat(17) + '\n').repeat(n)],
  ['review 1: SB1 code span over soft breaks', n => '`' + ('x'.repeat(15) + '\n').repeat(n) + '`\n'],
  ['review 1: FM2 links with nested parentheses (rebuilt)', n => '[a]((b)) *x*  '.repeat(n) + '\n'],
  ['review 2: cells sharing one row (rebuilt)', n => '| ' + '[a](u) <m lang=en>x</m> `c` | '.repeat(n) + 'z |\n|' + ' --- |'.repeat(n + 1) + '\n'],
];
