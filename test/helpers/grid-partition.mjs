// Grid classification and partition (specification 2.7.7, steps 1 to 6) for the lines of one fenced body whose
// opener has three colons. The result is an ordinary body's block kinds or a Grid's rows of slots with its number
// of header rows, and the category of every fault found. A slot is '^', '<' or the kinds of its anchor's blocks.
//
// The model reads the lines that begin or continue a block: paragraphs with a Setext underline of `=`, `# `
// headings, `- ` list items with text lines indented by two spaces, `>` quotes with an attribution, code fences
// and comments on lines of their own, a pipe table, and an ID in a heading line, under a paragraph or alone. It
// reads no inline content, which owns no line.

const separator = line => /^(--|==|::)[ \t]*$/u.exec(line)?.[1];
const continuation = line => /^([<^])[ \t]*$/u.exec(line)?.[1];
const isBlank = line => /^[ \t]*$/u.test(line);
const isCloser = line => /^:{3,}[ \t]*$/u.test(line);
const isId = line => /^\{#\w+\}$/u.test(line);
const literalEnd = new Map([['```', '```'], ['~~~', '~~~'], ['<!--', '-->']]);
// A line of `=` under a paragraph line is the Setext error (2.1), with at most three spaces before it.
const isUnderline = line => /^ {0,3}=+[ \t]*$/u.test(line);
const startsTable = (line, next) => line.startsWith('|') && /^\|[ :|-]+$/u.test(next ?? '');

// A `-` or `:` without the space of a list marker is that marker's error (9.13, 9.18.5). Two hyphens are text.
function isBrokenMarker(line) {
  const [, marker, after] = /^ {0,3}([-:]?)(.?)/u.exec(line);
  return marker !== '' && after !== ' ' && !(marker === '-' && after === '-');
}

// Steps 1 to 4: give each line to its owner, and end a slot at each exposed separator.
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
      continue;
    }
    // A blank line ends every open block but a list, which goes on with an indented line or its next item.
    if (isBlank(line) && open?.kind !== 'list') open = null;
    if (isBlank(line) || (open?.kind === 'list' && line.startsWith('  '))) continue;
    if (line.startsWith('>')) {
      // A quote prefix gives the line to its quote.
      if (open?.kind !== 'quoteRegion') start('quoteRegion', line);
    } else if (isCloser(line)) return slots;
    else if (separator(line)) {
      slots.at(-1).separator = separator(line);
      slots.push({ blocks: [] });
      open = null;
    } else if (open?.kind === 'quoteRegion' && /^-- \S/u.test(line)) open = null;
    else if (isBrokenMarker(line) || (open?.kind === 'paragraph' && isUnderline(line))) start('fault', line);
    else if (isId(line)) start('id', line, at === 0 || isBlank(lines[at - 1]) ? 'detached' : 'attached');
    else if (literalEnd.has(line)) {
      start(line === '<!--' ? 'commentBlock' : 'codeBlock', line);
      closesLiteral = literalEnd.get(line);
    } else if (line.startsWith('# ')) start('heading', line, / \{#\w+\}$/u.test(line) && 'attached');
    else if (line.startsWith('- ')) {
      if (open?.kind !== 'list') start('list', line);
    } else if (open?.kind === 'table' && line.startsWith('|')) open.lines.push(line);
    else if (startsTable(line, lines[at + 1])) start('table', line);
    else if (open?.kind === 'paragraph') open.lines.push(line);
    else start('paragraph', line);
    if (open && !['paragraph', 'list', 'quoteRegion', 'table'].includes(open.kind)) open = null;
  }
  if (closesLiteral !== null) slots.at(-1).blocks.at(-1).unclosed = true;
  return slots;
}

// The category of a block's fault in its scope: a broken list marker or a Setext underline, an unclosed literal,
// an ID in a Grid, or an ID line that follows no block.
function faultOf(block, gridScope) {
  if (block.unclosed || block.kind === 'fault') return 'syntax';
  if (block.id) return gridScope ? 'semantic' : block.id === 'detached' ? 'syntax' : undefined;
  return undefined;
}

export function partition(lines) {
  const slots = readBody(lines);
  // Step 3: the first trigger gives every slot Grid scope, the first one included.
  const gridScope = slots.length > 1;
  const kindsOf = blocks => blocks.filter(block => block.kind !== 'id').map(block => block.kind);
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
  // An underline of `=` is the Setext error with at most three spaces before it. With four it is paragraph text.
  [' =='], ['a', ' ==', 'b'], ['a', '   ==', 'b'], ['a', '    ==', 'b'], [' ::'], ['::\u00a0'],
  // A separator repeats one of three characters: text after `=` or a letter, a broken list marker after `-` or `:`.
  ['=-'], ['=:'], ['a', '=-', 'b'], ['-:'], ['-='], [':='], [':-'], ['a', '-:', 'b'], ['xx'], ['a', 'xx', 'b'],
  // Lines that a literal, a list item or a quote owns.
  ['```', '--', ':::', '^', '```'], ['<!--', '==', '-->'], ['~~~', '::', '~~~'], ['```', '--'],
  ['- i'], ['- i', '  --'], ['- i', '  ^'], ['- a', '', '  b'], ['- a', '', '  --', '', '  b'], ['- a', '- b'],
  ['- a', '', '- b'],
  ['> q'], ['> --'], ['> q', '-- who'], ['> q', 'a'],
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
