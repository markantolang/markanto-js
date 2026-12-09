// Grid classification and partition (specification 2.7.7, steps 1 to 6) for the lines of one fenced body whose
// opener has three colons, read up to its closer.
//
// The reference is a partial function with a fixed domain: the bodies whose every line has one of these forms.
//
//   - A blank line, the closer, or a separator `--`, `==` or `::` with trailing spaces or tabs.
//   - A text line: words, the shape of a marker after at most four spaces, or one of the spellings listed
//     below. Text lines make a paragraph, and a line of `=` under one is the Setext error.
//   - A heading `# ` with words, and an ID after them.
//   - A list item `- ` or `: ` with words. Under it, a line indented by two spaces holds words, `--`, `^` or a
//     broken marker.
//   - A quote line `> ` with words or `--`, and under a quote an attribution `-- ` with words.
//   - A code fence or a comment whose opener and closer stand on lines of their own. A line between them does
//     not hold the closer's characters.
//   - A table: a header row, a row of hyphen cells, and further rows. A row begins and ends with a pipe, and
//     each cell holds letters and digits, hyphens or one arrow between two spaces. No other line holds a pipe.
//   - An ID line under a paragraph, or with no line above it in its slot. An ordinary body holds one ID at most.
//   - A `-` or `:` without the space of a list marker, which is that marker's error.
//
// Words begin with a letter and hold letters, digits, spaces and full stops, so that their inline content
// cannot fail: the reference reads no inline content, which owns no line. A body with any other line is outside
// the domain. `partition` then returns `{ unknown }` with the reason, and no fault and no partition. The domain
// does not grow toward the block grammar. A body outside it that matters is a case of the corpus.
//
// Inside the domain the result is an ordinary body's block kinds or a Grid's rows of slots with its number of
// header rows, and the categories of the faults found. A slot is '^', '<' or the kinds of its anchor's blocks.
// The claim is the set of these categories, not a count: two broken markers in one list are one entry.
// `grid-partition.test.mjs` holds the rules for the expressions, which RE2 has to read as well (AGENTS.md).

const separator = line => /^(--|==|::)[ \t]*$/u.exec(line)?.[1];
const continuation = line => /^([<^])[ \t]*$/u.exec(line)?.[1];
const isBlank = line => /^[ \t]*$/u.test(line);
const isCloser = line => /^:{3,}[ \t]*$/u.test(line);
const isId = line => /^\{#\w+\}$/u.test(line);
const hasId = line => / \{#\w+\}$/u.test(line);
const literalEnd = new Map([['```', '```'], ['~~~', '~~~'], ['<!--', '-->']]);
const isWords = text => /^[A-Za-z][A-Za-z0-9 .]*$/u.test(text);
// The shape of a marker after at most four spaces. At the baseline a separator was taken before, and an arrow is
// a marker only when it stands alone in its slot (step 5).
const isMarkerShape = line => /^ {0,4}([<^]|--|==)[ \t]*$/u.test(line);
// The other spellings that are no marker (2.7.7): before a no-break space, a tab or a word, behind a backslash,
// as a character reference, or with another second character. Then inline content that is whole on its line:
// no lines of these make a construct together, as the two halves of a link do.
const inertSpellings = new Set([
  '^\u00a0', '--\u00a0', '^ x', '-- who', '--\twho', '\\^', '\\<', '\\--', '&#94;', '&lt;', '&#45;-', '=-', '=:',
  '`x -- y`', '`a -- b`', '--b--', '==a==',
]);
const isText = line => isWords(line) || isMarkerShape(line) || inertSpellings.has(line);
// A line of `=` under a paragraph line is the Setext error (2.1), with at most three spaces before it.
const isUnderline = line => /^ {0,3}=+[ \t]*$/u.test(line);
const isHeading = line => line.startsWith('# ') && isWords(hasId(line) ? line.slice(2, line.lastIndexOf(' ')) : line.slice(2));
const isItem = line => (line.startsWith('- ') || line.startsWith(': ')) && isWords(line.slice(2));
const isItemLine = content => isWords(content) || content === '--' || content === '^';
const isQuote = line => line.startsWith('> ') && (isWords(line.slice(2)) || line === '> --');
// The line under a quote that begins with two hyphens and a space and goes on with words (3.17).
const isAttribution = line => /^-- [ \t]*[A-Za-z][A-Za-z0-9 .]*$/u.test(line);
const isRow = line => /^\|( ([A-Za-z0-9]+|-+|[<^]) \|)+$/u.test(line);
const isHyphenRow = line => /^\|( -+ \|)+$/u.test(line);
const cellCount = row => row.split('|').length - 2;
// A `-` or `:` without the space of a list marker is that marker's error (9.13, 9.18.5). Two hyphens are text,
// and three colons are a fence. A hyphen before a tab can begin a thematic break (2.2), which is outside the domain.
const isBrokenMarker = line => /^ {0,3}(-([^ \t-]|$)|::?([^ :]|$))/u.test(line);

const pipeOutsideTable = 'a pipe outside the rows of a table';

// Steps 1 to 4: give each line to its owner, and end a slot at each exposed separator. The result is the slots,
// or the reason why a line has no form of the domain.
function readBody(lines) {
  const slots = [{ blocks: [] }];
  let closesLiteral = null;
  let open = null;
  function start(kind, line, id) {
    open = { kind, lines: [line], ...(id && { id }) };
    slots.at(-1).blocks.push(open);
  }
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at];
    if (closesLiteral !== null) {
      if (line === closesLiteral) closesLiteral = null;
      else if (line.includes(closesLiteral)) return { unknown: 'a literal holds another spelling of its closer' };
      continue;
    }
    // A blank line ends every open block but a list, which goes on with an indented line or its next item.
    if (isBlank(line) && open?.kind !== 'list') open = null;
    if (isBlank(line)) continue;
    // A pipe can make a table row of a line that begins another block, or none (12.3.1).
    if (line.includes('|') && !isRow(line)) return { unknown: pipeOutsideTable };
    if (open?.kind === 'list' && line.startsWith('  ')) {
      // The indentation gives the line to the item, whose grammar reads it.
      if (isBrokenMarker(line.slice(2))) open.broken = true;
      else if (!isItemLine(line.slice(2))) return { unknown: 'a list item holds more than text' };
      continue;
    }
    if (line.startsWith('>')) {
      // A quote prefix gives the line to its quote.
      if (!isQuote(line)) return { unknown: 'a quote holds more than text' };
      if (open?.kind !== 'quoteRegion') start('quoteRegion', line);
    } else if (isCloser(line)) return { slots };
    else if (separator(line)) {
      slots.at(-1).separator = separator(line);
      slots.push({ blocks: [] });
      open = null;
    } else if (open?.kind === 'quoteRegion' && isAttribution(line)) open = null;
    else if (isBrokenMarker(line) || (open?.kind === 'paragraph' && isUnderline(line))) start('fault', line);
    else if (isId(line)) {
      const first = at === 0 || isBlank(lines[at - 1]) || separator(lines[at - 1]) !== undefined;
      if (!first && open?.kind !== 'paragraph') return { unknown: 'an ID line under a block that is no paragraph' };
      start('id', line, first ? 'detached' : 'attached');
    } else if (literalEnd.has(line)) {
      start(line === '<!--' ? 'commentBlock' : 'codeBlock', line);
      closesLiteral = literalEnd.get(line);
    } else if (isHeading(line)) start('heading', line, hasId(line) && 'attached');
    else if (isItem(line)) {
      // An item with the other marker begins a list of the other kind (9.18.3).
      if (open?.kind !== 'list' || open.lines[0][0] !== line[0]) start('list', line);
    } else if (isRow(line)) {
      // The row of hyphen cells and every row after it have as many cells as the header (12.3).
      if (open?.kind === 'table') open.broken ||= cellCount(line) !== cellCount(open.lines[0]);
      else if (isHyphenRow(lines[at + 1] ?? '')) start('table', line);
      else return { unknown: pipeOutsideTable };
    } else if (!isText(line)) return { unknown: 'a line begins no block of the domain' };
    else if (open?.kind === 'paragraph') open.lines.push(line);
    else start('paragraph', line);
    if (open && !['paragraph', 'list', 'quoteRegion', 'table'].includes(open.kind)) open = null;
  }
  if (closesLiteral !== null) slots.at(-1).blocks.at(-1).unclosed = true;
  return { slots };
}

// The category of a block's fault in its scope: a broken list marker or a Setext underline, a table row of
// another width, an unclosed literal, an ID in a Grid, or an ID line that follows no block.
function faultOf(block, gridScope) {
  if (block.unclosed || block.broken || block.kind === 'fault') return 'syntax';
  if (block.id) return gridScope ? 'semantic' : block.id === 'detached' ? 'syntax' : undefined;
  return undefined;
}

export function partition(lines) {
  const { slots, unknown } = readBody(lines);
  if (unknown) return { unknown };
  // Step 3: the first trigger gives every slot Grid scope, the first one included.
  const gridScope = slots.length > 1;
  const kindsOf = blocks => blocks.filter(block => block.kind !== 'id').map(block => block.kind);
  // Two IDs of an ordinary body can be the same one, which the reference does not compare. A Grid admits none.
  if (!gridScope && slots[0].blocks.filter(block => block.id).length > 1) return { unknown: 'an ordinary body holds two IDs' };
  const faults = slots.flatMap(slot => slot.blocks.map(block => faultOf(block, gridScope))).filter(Boolean);
  // Step 6: an anchor slot needs a block, as an ordinary body does (2.7.6).
  for (const slot of slots) if (slot.blocks.length === 0) faults.push('semantic');
  if (!gridScope) return { faults, blocks: kindsOf(slots[0].blocks) };
  const rows = [[]];
  let headerRows = 0;
  for (const { blocks, separator: ending } of slots) {
    // Step 5: one paragraph of one line is the slot's only content. Blank lines made no block.
    const lone = blocks.length === 1 && blocks[0].kind === 'paragraph' && blocks[0].lines.length === 1;
    rows.at(-1).push((lone ? continuation(blocks[0].lines[0]) : undefined) ?? kindsOf(blocks));
    // Step 6: the grammar admits one divider. The first one ends the header.
    if (ending === '::' && headerRows > 0) faults.push('syntax');
    if (ending === '::' && headerRows === 0) headerRows = rows.length;
    if (ending === '==' || ending === '::') rows.push([]);
  }
  return { faults, headerRows, rows };
}

// What can stand between two boundaries.
const contents = [
  ['a'], ['a', 'b'], ['a', '', 'b'], ['# h'], ['constructor'], ['| A |', '| - |', '| ^ |'], [], [''], [' ', '\t'],
  ['`x -- y`'],
  // A marker alone, among blank lines and before trailing blanks. Then the spellings that are no marker.
  ['^'], ['<'], ['', '^'], ['^', ''], [' ', '<', '\t'], ['', '', '^', '', ''], ['^ '], ['<\t '],
  [' ^'], ['  ^'], [' <'], ['^\u00a0'], ['\\^'], ['\\<'], ['&#94;'], ['&lt;'], ['', '\\^', ''],
  ['^ x'], ['^', 'a'], ['a', '<'], ['^', '', 'a'], ['^', '<'],
  [' --'], ['--\u00a0'], ['\\--'], ['&#45;-'], ['a', ' --', 'b'], ['-- who'],
  // A table whose row of hyphen cells or data row has another number of cells than its header.
  ['| A |', '| - | - |'], ['| A | B |', '| - |'], ['| A |', '| - |', '| 1 | 2 |'],
  // An underline of `=` is the Setext error with at most three spaces before it. With four it is paragraph text.
  [' =='], ['a', ' ==', 'b'], ['a', '   ==', 'b'], ['a', '    ==', 'b'], [' ::'], ['::\u00a0'],
  // A separator repeats one of three characters: text after `=` or a letter, a broken list marker after `-` or `:`.
  ['=-'], ['=:'], ['a', '=-', 'b'], ['-:'], ['-='], [':='], [':-'], ['a', '-:', 'b'], ['xx'], ['a', 'xx', 'b'],
  // Lines that a literal, a list item or a quote owns.
  ['```', '--', ':::', '^', '```'], ['<!--', '==', '-->'], ['~~~', '::', '~~~'], ['```', '--'],
  ['- i'], ['- i', '  --'], ['- i', '  ^'], ['- a', '', '  b'], ['- a', '', '  --', '', '  b'], ['- a', '- b'],
  ['- a', '', '- b'], ['- i', '  ::'], ['- i', '  -:'],
  // A definition list, beside a term-like paragraph and a list of the other kind.
  [': t'], [': a', ': b'], [': a', '', ': b'], [': t', '  --'], ['a', ': t'], ['- a', ': b'], [': a', '- b'],
  ['> q'], ['> --'], ['> q', '-- who'], ['> q', '--  who'], ['> q', '--\twho'], ['> q', 'a'],
  // IDs, which only an ordinary body admits.
  ['# h {#i}'], ['a', '{#i}'], ['{#i}'], ['a', '', '{#i}'],
];
const separators = ['--', '==', '::'];

export function* partitionCases() {
  for (const first of contents) {
    yield first;
    for (const joint of [...separators, '-- ', '==\t', '::  ']) {
      for (const second of contents) yield [...first, joint, ...second];
    }
  }
  // Three slots: a second divider, empty regions between any two separators, and a marker in each position.
  const short = [['a'], [], [''], ['^'], ['', '<'], ['\\^'], ['# h {#i}'], ['- a', '', '  b']];
  for (const first of short) for (const second of short) for (const third of short) {
    for (const left of separators) for (const right of separators) yield [...first, left, ...second, right, ...third];
  }
}
