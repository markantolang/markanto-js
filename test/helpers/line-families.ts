import { cutMetadataTag, inlineFamilies, nestedCutValue, nestedPrimaryText, reviewFamilies } from './inline-families.ts';

type Family = readonly [name: string, make: (size: number) => string];

/** Nested inline inputs and the label, destination and cell families that exercise them. */
export const earlierFamilies: readonly Family[] = [
  ['A', inlineFamilies[0][1]], ['B', inlineFamilies[1][1]], ['C', inlineFamilies[2][1]], ['D', inlineFamilies[3][1]],
  ['E', inlineFamilies[4][1]], ['F1', nestedPrimaryText], ['F2', nestedCutValue], ['G', cutMetadataTag],
  ['nested image labels in <m>', n => '<m lang=en>!['.repeat(n) + 'image' + '](u) caption</m>'.repeat(n)],
  ...reviewFamilies,
];

const cells = (cell: string, n: number): string => {
  const count = Math.max(1, Math.floor(n / (cell.length + 3)));
  return '|' + (' ' + cell + ' |').repeat(count) + '\n|' + ' - |'.repeat(count) + '\n';
};
const bodyRows = (row: string, n: number): string =>
  '| h | i |\n| - | - |\n' + (row + '\n').repeat(Math.max(1, Math.floor(n / (row.length + 1))));
const lines = (line: string, n: number): string => (line + '\n').repeat(Math.max(1, Math.floor(n / (line.length + 1))));
const prefixedLines = (source: string, prefix: string): string =>
  source.split('\n').filter(Boolean).map(line => prefix + line + '\n').join('');

/** The fifty families of the second review's linearity probe (`review/probe-linearity.ts`). */
export const secondReviewFamilies: readonly Family[] = [
  ['cells: an open bracket in every cell', n => cells('[a', n)],
  ['cells: eight open brackets in every cell', n => cells('[[[[[[[[a', n)],
  ['cells: a link in every cell', n => cells('[a](<u> "t")', n)],
  ['cells: a nested label in every cell', n => cells('[x [^n] ![y](v) z](u)', n)],
  ['cells: a wrapper in every cell', n => cells('<m lang=en>x</m>', n)],
  ['cells: an opener in a code span in every cell', n => cells('<m lang=en>`<m data-x="`</m>', n)],
  ['cells: one-character cells', n => cells('a', n)],
  ['cells: a bracket and an opener that never close, in one wide row', n => '| [a ' + '| x '.repeat(n / 4) + '|\n|' + ' - |'.repeat(n / 4 + 1) + '\n'],
  ['body rows: the cut metadata opener of the first review', n => bodyRows('| <m lang=en>`<m data-x="`</m> | "> |', n)],
  ['body rows: a cut destination in a code span', n => bodyRows('| `[b` ](<u | v>) |', n)],
  ['body rows: brackets before a long cell', n => bodyRows('| [[[[ | ' + 'x'.repeat(40) + ' |', n)],
  ['one row of two cells, the first with many openers', n => '| ' + '<m lang=en>[a'.repeat(n / 13) + ' | b |\n| - | - |\n'],
  ['one row, nested labels closed in the second cell', n => '| ' + '['.repeat(n / 2) + ' | ' + '](u)'.repeat(n / 8) + ' |\n| - | - |\n'],
  ['cells in a quote', n => prefixedLines(cells('[a](u) <m lang=en>x</m>', n), '> ')],
  ['cells in a list item', n => '- i\n\n' + prefixedLines(cells('[a](u) <m lang=en>x</m>', n), '  ')],
  ['resource line: trailing whitespace entities', n => '![a](u)' + '&nbsp;'.repeat(n / 6) + '\n'],
  ['resource line: leading whitespace entities', n => '&nbsp;'.repeat(n / 6) + '![a](u)\n'],
  ['resource line: entities and blanks alternate at the end', n => '![a](u)' + '&Tab; \t'.repeat(n / 7) + '\n'],
  ['resource line: a long tail before one semicolon', n => '![a](u) ' + 'x'.repeat(n) + ';\n'],
  ['resource line: semicolons only', n => '![a](u)' + ';'.repeat(n) + '\n'],
  ['resource line: backslashes before an entity', n => '![a](u)' + '\\'.repeat(n) + '&nbsp;\n'],
  ['resource line: entities that are no whitespace', n => '![a](u)' + '&amp;'.repeat(n / 5) + '\n'],
  ['image-led lines with a tail and a semicolon', n => 'p\n' + lines('![a](u) ' + 'x'.repeat(20) + ';', n)],
  ['image-led lines that end in a whitespace entity', n => 'p\n' + lines('![a](u) x&nbsp;', n)],
  ['wrapper-led lines that end in a whitespace entity', n => 'p\n' + lines('<m lang=en>![a](u)</m> x&#x3000;', n)],
  ['lines that begin with whitespace entities', n => 'p\n' + lines('&nbsp;&Tab;x ![a](u)', n)],
  ['rows that look like structural openers', n => '| h |\n| - |\n' + lines('# x |\n- c |\n> d |\n| e |\n1. f |', n)],
  ['thematic breaks after a table', n => '| h |\n| - |\n' + lines('---', n)],
  ['one-line paragraphs before thematic breaks', n => lines('a [x](u)\n***', n)],
  ['a short fence in a longer lined container', n => '____\n\n' + lines('a [x](u)\n___\nb `c`', n) + '\n____\n'],
  ['typed header candidates in a longer lined container', n => '____\n\n' + lines('Type [x](u)\n___', n) + '\n____\n'],
  ['paragraphs and containers alternate', n => lines('p [x](u)\n___\n\nq `c`\n___', n)],
  ['indented paragraphs before lined containers', n => lines(' p [x](u)\n___\n\nq\n___', n)],
  ['grid cells of one text line', n => ':::\n' + lines('a | [x](u)\n--', n) + 'z\n:::\n'],
  ['grid cells with a table', n => ':::\n' + lines('a | [x](u)\n- | -\n==', n) + 'z\n:::\n'],
  ['a fenced body of resource lines', n => ':::\n' + lines('![a](u)\nx `c`', n) + ':::\n'],
  ['footnote-like lines in a failed fenced body', n => ':::\n<m video>[\n' + lines('x [y](u)\n[^a]: n', n) + ':::\n\nz[^a]\n'],
  ['setext underlines after paragraph lines', n => lines('a [x](u)\n===', n)],
  ['a long paragraph of short lines', n => lines('a [x](u) `c`', n)],
  ['paragraphs of three lines', n => lines('a [x](u)\nb `c`\nc\n', n)],
  ['a table after every paragraph line', n => lines('text [x](u)\na | b\n--- | ---\nc | d', n)],
  ['captions on lines that start a list', n => lines('![a](u)\\\n* c*\n', n)],
  ['captions inside the range', n => lines('![a](u)\\\n*c*', n)],
  ['whitespace entities around every soft break', n => lines('&nbsp;&Tab;a&nbsp;&#x3000;', n)],
  ['whitespace entities before every hard break', n => lines('a&nbsp;&nbsp;\\', n) + 'z\n'],
  ['a line of whitespace entities before a word', n => '&nbsp;'.repeat(n / 6) + 'a\n'],
  ['a word before a line of whitespace entities', n => 'a' + '&nbsp;'.repeat(n / 6) + '\n'],
  ['a heading of whitespace entities', n => '# ' + '&nbsp;'.repeat(n / 6) + 'a' + '&Tab;'.repeat(n / 6) + '\n'],
  ['cells padded with whitespace entities', n => cells('&nbsp;a&nbsp;', n)],
  ['labels padded with whitespace entities across soft breaks', n => lines('[a&nbsp;\n&nbsp;b](u)', n)],
];

const candidate = "![ ![![a](u 't')](a \"t\") ![x](<u> (t)) ](u) <tag> <https://";

/**
 * Families for line classification, one or more against each question about a line: what starts at it (in every context
 * and at every position), where its content ends, and what the line after it is.
 */
export const lineFamilies: readonly Family[] = [
  // What starts at a line: every start after a paragraph line.
  ['starts: every structural start after a text line', n => lines('a [x](u)\n# h\nb\n- i\n\nc\n> q\n\nd\n***\ne\n```\nf\n```\ng\n<!-- c -->\nh\n1. i\n\nj\n: d\n', n)],
  ['starts: lines that only look like starts', n => lines('a\n#h\n-x y\n+x\n=x\n_x_\n``` a`b\n<x\n2.5\n :: \n> q', n)],
  // Two hundred markers on a line stay below the frame budget; each is asked whether a thematic break starts there.
  ['starts: lines of two hundred nested list markers', n => 'p\n' + lines('- '.repeat(200) + 'x', n)],
  ['starts: lines that are a thematic break but for their last character', n => 'p\n' + lines('- * '.repeat(100) + 'x', n)],
  ['starts: a long digit run that is no marker', n => 'p\n' + '9'.repeat(n) + 'x\n'],
  ['starts: typed header candidates before fences at document level', n => lines('Type [x](u)\n___\n\nbody\n___', n)],
  ['starts: typed header candidates that begin a block', n => lines('p\n- Type\n___\n\nbody\n___', n)],
  ['starts: short fences and typed candidates in a longer lined container', n => '_____\n\n' + lines('a\nType t\n___\nb\n____', n) + '\n_____\n'],
  ['starts: fences in a fenced body', n => ':::\n' + lines('a [x](u)\nb', n) + '___\n:::\n'],
  ['starts: grid markers after text lines', n => ':::\n' + lines('a [x](u)\nb `c`\n--\nc\n==', n) + 'z\n:::\n'],
  ['starts: footnote definitions after text lines', n => lines('a[^n] [x](u)\n[^n]: note', 64) + lines('b [y](v)', n)],
  ['starts: block id lines after paragraphs', n => Array.from({ length: Math.max(1, Math.floor(n / 16)) }, (_, i) => `a [x](u)\n{#i${i}}\n`).join('')],
  ['starts: text lines in a quote', n => prefixedLines(lines('a [x](u)\nb `c`\n# h', n), '> ')],
  ['starts: text lines in a list item', n => '- i\n\n' + prefixedLines(lines('a [x](u)\nb `c`', n), '  ')],
  ['starts: nested quote levels of text lines', n => lines('> a [x](u)\n>> b\n> c', n)],
  ['starts: a row that looks like every start, after a table', n => '| h |\n| - |\n' + lines('# x |\n- c |\n> d |\n___ |\n::: |\n``` |\n1. f |', n)],
  // Where a line's content ends: the edges of a resource line and of the line after it.
  ['edges: padding before the hard break of an image line', n => 'p\n' + lines('![a](u)&nbsp; \\\nq', n)],
  ['edges: padding before a caption carrier', n => lines('![a](u)\\\n&nbsp; *c*\n', n)],
  ['edges: a long run of padding before the backslash', n => '![a](u)' + '&nbsp; '.repeat(n / 7) + '\\\n*c*\n'],
  ['edges: a long run of padding before the carrier', n => '![a](u)\\\n' + ' &Tab;'.repeat(n / 6) + '*c*\n'],
  ['edges: a long run of backslashes after an image', n => 'p\n![a](u)' + '\\'.repeat(n) + '\nq\n'],
  ['edges: near-entities after an image', n => 'p\n![a](u)' + '&nbsp'.repeat(n / 5) + ';\n'],
  ['edges: wrapper closers after padding', n => 'p\n' + lines('<m lang=en>![a](u)</m>&nbsp; \\\nq', n)],
  ['edges: padded lines between soft breaks', n => lines('&nbsp; a [x](u) &nbsp;', n)],
  ['edges: a padded caption line in a typed wrapper', n => lines('<m video>[a](u)\\\n &nbsp;*c*</m>\n', n)],
  // What the next line is: the separator test, the caption test and the fence test read one line ahead.
  ['next: a declined header candidate before every separator', n => lines('a `|` [x](u)\n| --- |\n', n)],
  ['next: a long candidate before a separator, and again after a table', n => 'p\n' + candidate + '\\'.repeat(n) + ' > `|`\n| --- |\n\n| h |\n| - |\n' + candidate + '\\'.repeat(n) + ' > `|`\n| --- |\n'],
  ['next: separators after separators', n => 'a | b\n' + lines('--|--', n)],
  ['next: caption carriers after text lines', n => 'p\n' + lines('*c*', n)],
  ['next: images before lines that begin with an escaped asterisk', n => lines('![a](u)\\\n\\* c*\n', n)],
  ['next: images before a line of asterisks', n => '![a](u)\\\n' + '*'.repeat(n) + '\n'],
  ['next: every text line before a fence line that is escaped', n => lines('a [x](u)\n\\___', n)],
];

export const readerFamilies: readonly Family[] = [
  ['Grid: literal backticks in many cells', n => ':::\n' + lines('p [a](u "`") ^`^\n--', n) + 'c\n:::\n'],
  ['Grid: a backtick left open before many markers', n => ':::\n`code\n' + lines('--\n==\n::', n) + 'end`\n--\nc\n:::\n'],
  ['Grid: a label and a backtick left open before each separator', n => ':::\n' + lines('p [a `x\n--\ny` b](u "`")\n--', n) + 'c\n:::\n'],
  ['Grid: a list before each separator', n => ':::\n' + lines('- a `x\n  y`\n--', n) + 'c\n:::\n'],
  ['Grid: table rows that resemble literal openers', n => ':::\n| a | b |\n| - | - |\n' + lines('~~~ | `x`\n<!-- | x', n) + '--\nc\n:::\n'],
  ['List: siblings and thematic breaks', n => lines('- a\n \n- b\n- - -', n)],
  ['List: blank lines inside nested literals', n => '- a\n  - b\n    ```\n' + lines(' \n    x', n) + '    ```\n'],
];

const fenced = (body: string, last = 'z'): string => ':::\n' + body + last + '\n:::\n';
const linedBody = (body: string): string => '___\n\n' + body + 'z\n___\n';
/** Fences whose runs fall from long to three, so that no later one closes an earlier one. */
const falling = (char: string, n: number, between: string): string => {
  let source = '';
  for (let run = Math.max(3, Math.floor(Math.sqrt(2 * n))); run >= 3; run -= 1) source += char.repeat(run) + '\n' + between;
  return source;
};

/** Where a container's body ends, what a body without an end costs, and each question about a Grid cell. */
export const closerFamilies: readonly Family[] = [
  // A lined body and its closer.
  ['lined: many closed containers', n => lines('___\n\nx\n___\n', n)],
  ['lined: one container, many text lines', n => linedBody(lines('a b', n))],
  ['lined: one container, many paragraphs', n => linedBody(lines('a b\n', n))],
  ['lined: shorter fences as text between paragraphs', n => '____\n\n' + lines('a\n\n___\n', n) + '\n____\n'],
  ['lined: typed header candidates above shorter fences', n => '____\n\n' + lines('Box t\n___\n\na\n', n) + '\n____\n'],
  ['lined: every closer inside a comment, then the real one', n => lines('___\n\n<!-- a\n___\nb -->\n\nw\n___\n', n)],
  ['lined: every closer inside a code fence, then the real one', n => lines('___\n\n~~~ a|b\n___\n~~~\n\nw\n___\n', n)],
  ['lined: a caption above a separator line above a comment with a fence', n => lines('___\n\n![a](u)\\\n*c | x*\n| - | - |\n<!-- | y\n___\nz -->\n\nw\n___\n', n)],
  ['lined: table rows that look like literal openers', n => linedBody('| a | b |\n| - | - |\n' + lines('~~~ | x\n<!-- | y', n) + '\n')],
  ['lined: a table in a list item with opener rows', n => linedBody('- i\n\n  | a | b |\n  | - | - |\n' + lines('  ~~~ | x\n  <!-- | y', n) + '\n')],
  ['lined: falling runs, none closed', n => falling('_', n, '\n')],
  ['lined: falling runs with text, none closed', n => falling('_', n, '\na b\n\n')],
  ['lined: falling runs, the one long fence inside a code fence at the end', n => { const body = falling('_', n, '\n'); return body + '~~~\n' + '_'.repeat(body.split('\n')[0]!.length + 1) + '\n~~~\n'; }],
  ['lined: the only closer inside an unclosed code fence', n => '___\n\n' + lines('a b', n) + '~~~\n___\n'],
  ['lined: the only closer inside a closed code fence, a long body after it', n => '___\n\n~~~\n___\n~~~\n' + lines('a b\n', n)],
  ['lined: adjacent fences in threes', n => lines('___\n___\n___', n)],
  ['lined: a nested candidate above each closer, a pair at the end', n => lines('Box\n___\n\nNote\n___\n', n) + '___\n___\n'],
  // A fenced body and its closer.
  ['fenced: many closed containers', n => lines(':::\nx\n:::', n)],
  ['fenced: many fenced children of one lined container', n => linedBody(lines('::: Box\nx\n:::', n))],
  ['fenced: falling runs, none closed', n => falling(':', n, 'a\n')],
  ['fenced: the only closer inside an unclosed comment', n => ':::\n' + lines('a b', n) + '<!--\n:::\n'],
  ['fenced: a failed body, then many containers', n => ':::\n#\n\n' + lines(':::\nx\n:::', n)],
  ['fenced: a failed body whose closer never comes, then named containers', n => ':::\n#\n\n' + lines('::: Box\nx', n)],
  ['fenced: every closer inside a code fence, then the real one', n => lines(':::\n~~~ a|b\n:::\n~~~\nw\n:::', n)],
  // The cells of a fenced body.
  ['Grid: one line in every cell', n => fenced(lines('a b\n--', n))],
  ['Grid: many lines in every cell', n => fenced(lines('a b\nc d\ne f\ng h\n--', n))],
  ['Grid: rows of two cells', n => fenced(lines('a\n--\nb\n==', n), 'z\n--\nz')],
  ['Grid: a closed span in every cell', n => fenced(lines('a `b` c\n--', n))],
  ['Grid: a closed span on many lines of every cell', n => fenced(lines('a `b` c\nd `e` f\ng `h` i\n--', n))],
  ['Grid: a span across every second separator', n => fenced(lines('a `b\n--\nc` d\n==', n))],
  ['Grid: an unclosed run in every cell', n => fenced(lines('a ``b\n--\nc `d\n==', n))],
  ['Grid: one span across every separator', n => ':::\n`a\n' + lines('--\n==', n) + 'b`\n--\nc\n:::\n'],
  ['Grid: a span from every second cell into the next', n => fenced(lines('a `b\n--', n))],
  ['Grid: a hard break before every separator', n => fenced(lines('a `b`\\\n--', n))],
  ['Grid: many hard breaks and spans in one cell', n => fenced(lines('a `b\nc` d\\', n) + 'e\n--\n')],
  ['Grid: a long run without a backtick before every separator', n => fenced(lines(lines('a b c d', 64) + '--', n))],
  ['Grid: a long run that opens a span on its first line, closed after the separator', n => fenced(lines('`a\n' + lines('b c d e', 64) + '--\nf`\n==', n))],
  ['Grid: continuation markers in every row', n => fenced('a\n--\nb\n==\n' + lines('^\n--\n^\n==', n).slice(0, -3))],
  ['Grid: a header separator repeated', n => fenced(lines('a\n::', n))],
  ['Grid: a list, a table and a quote in every cell', n => fenced(lines('- a\n\n  b\n\n| c | d |\n| - | - |\n> e\n--', n))],
  ['Grid: a literal that holds separators in every cell', n => fenced(lines('~~~\n--\n==\n~~~\n--', n))],
  ['Grid: a label open across every separator', n => fenced(lines('[a\n--\nb](u)\n==', n), 'z\n--\nz')],
  ['Grid: a label from the first cell to the last', n => ':::\n[a\n' + lines('b `c` d\n--', n) + 'e](u)\n:::\n'],
  ['Grid: an id in the first cell before many cells', n => ':::\np {#i}\n' + lines('--\na', n) + ':::\n'],
  ['Grid: an empty cell after many cells', n => fenced(lines('a\n--', n) + '--\n')],
  ['fenced: an ordinary body of many paragraphs', n => fenced(lines('a b\n', n))],
  ['fenced: an ordinary body with marker lines in a code fence', n => fenced('~~~\n' + lines('--\n==\n::', n) + '~~~\n')],
  ['fenced: `^` and `<` lines in an ordinary body', n => fenced(lines('^\n\n<\n', n))],
];

/** Item prefix handover, including apparent openers consumed by a table row. */
export const itemFamilies: readonly Family[] = [
  ['List: siblings that are thematic near misses', n => lines('- - - - - - x }', n)],
  ['List: thematic breaks between items', n => lines('- a\n- - -', n)],
  ['List: a literal with lines of spaces in every item', n => lines('- a\n  ```\n \n  x\n   \n  ```\n ', n)],
  ['List: one literal of lines of spaces', n => '- a\n  ```\n' + lines(' ', n) + '  ```\n'],
  ['List: nested markers on every allowed column', n => lines('- a\n  - b\n    - c\n      - d', n)],
  ['List: marker errors on continuation lines', n => lines('- a\n  -x\n  1.y\n  9999999999.z', n)],
  ['List: items that begin with padding and a link', n => lines('- &nbsp;y [x](u)', n)],
  ['List: a comment of marker lines in every item', n => lines('- a\n  <!--\n  - b\n  - - -\n  -->', n)],
  ['List: deep items, a line of spaces after each', n => {
    const depth = Math.min(200, Math.floor(Math.sqrt(n / 4)));
    const items = Array.from({ length: depth }, (_, i) => '  '.repeat(i) + '- a\n' + ' '.repeat(i));
    return lines(items.join('\n'), n);
  }],
  ['List: in a quote, siblings and breaks', n => prefixedLines(lines('- a\n- - -\n- b\n ', n), '> ')],
  ['List: long digit runs on continuation lines', n => lines('- a\n  ' + '9'.repeat(60) + '. x', n)],
  ['List: a table row like a literal before a nested marker', n => lines('- i\n\n  a | b\n  - | -\n  ~~~ | x\n    - n', n)],
  ['List: blank lines in one deeply nested literal', n => {
    const depth = Math.floor(Math.sqrt(n / 4));
    const items = Array.from({ length: depth }, (_, i) => '  '.repeat(i) + '- i\n').join('');
    const indent = '  '.repeat(depth);
    return items + indent + '```\n' + lines(' \n\t', n) + indent + '```\n';
  }],
];
