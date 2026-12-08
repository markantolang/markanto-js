// Grid classification and partition (specification 2.7.7, steps 1 to 7) for the lines of one fenced body whose
// opener has three colons. The result is an ordinary body's block kinds, a Grid's rows of slots with its number of
// header rows, or the first fault in reading order: its category and, for a fault of the Grid itself, its name.
// A slot is '^', '<' or the kinds of its anchor's blocks.
//
// The model reads paragraphs with a Setext underline of `=`, `# ` headings, `- ` list items with lines indented by
// two spaces, `>` quotes with an attribution, code fences and comments on lines of their own, a pipe table, a
// standalone image, ID lines, code spans and direct links. It is no reader for other blocks.

const separator = line => /^(--|==|::)[ \t]*$/u.exec(line)?.[1];
const continuation = line => /^([<^])[ \t]*$/u.exec(line)?.[1];
const isBlank = line => /^[ \t]*$/u.test(line);
const isCloser = line => /^:{3,}[ \t]*$/u.test(line);
const isId = line => /^\{#\w+\}$/u.test(line);
const isImage = line => /^!\[[^\]]*\]\([^()\s]*\)$/u.test(line);
const literalEnd = new Map([['```', '```'], ['~~~', '~~~'], ['<!--', '-->']]);
// A `-` or `:` without the space of a list marker is that marker's error (9.13, 9.18.5). Two hyphens are text,
// and a line with the form of a separator or closer is none of this.
const isBrokenMarker = line => /^ {0,3}(?:-(?![- ])|:(?! ))/u.test(line) && !separator(line) && !isCloser(line);
// A line of `=` under a paragraph line is the Setext error (2.1). At the baseline, exactly two are a separator.
const isUnderline = line => /^ {0,3}=+[ \t]*$/u.test(line) && !separator(line);
const startsTable = (line, next) => line.startsWith('|') && /^\|[ :|-]+$/u.test(next ?? '');
// What ends an open paragraph before this line: a blank line, the closer or another block's first line.
const endsParagraph = (line, next) => isBlank(line) || isCloser(line) || literalEnd.has(line) || isId(line) ||
  isImage(line) || isBrokenMarker(line) || isUnderline(line) || startsTable(line, next) || /^(# |- |>)/u.test(line);
const holdsText = new Set(['paragraph', 'list', 'quoteRegion']);

// A hard break ends an inline sequence: two spaces, or an odd number of backslashes after other content.
const isHardBreak = line => / {2}$/u.test(line) || (/[^\\](\\+)$/u.exec(line)?.[1].length ?? 0) % 2 === 1;
function inlineSequences(lines) {
  const sequences = [[]];
  for (const line of lines) {
    sequences.at(-1).push(line);
    if (isHardBreak(line)) sequences.push([]);
  }
  return sequences.map(sequence => sequence.join('\n'));
}

// The closing parenthesis of a destination and optional title after `](`, or -1 when their line has none.
// Parentheses balance in the destination. An angle destination and a quoted title are passed whole.
function linkTailEnd(text, from) {
  const lineEnd = text.indexOf('\n', from);
  const end = lineEnd < 0 ? text.length : lineEnd;
  let depth = 0;
  for (let at = from; at < end; at++) {
    if (text[at] === '<' || text[at] === '"') {
      at = text.indexOf(text[at] === '<' ? '>' : '"', at + 1);
      if (at < 0 || at >= end) return -1;
    } else if (text[at] === '(') depth++;
    else if (text[at] === ')' && depth-- === 0) return at;
  }
  return -1;
}

// Sections 10.5.1 and 10.9 on one inline sequence: its code spans, and whether a span or a link stays unclosed.
// A backtick run pairs with the next run of its length. Outside a span an escaped character opens nothing, and
// the `](` of an open label commits to a destination and title in which backticks open nothing.
function inlineFacts(text) {
  const spans = [];
  let open = null;
  let labels = 0;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '`') {
      let end = at;
      while (text[end] === '`') end++;
      if (!open) open = { at, length: end - at };
      else if (open.length === end - at) {
        spans.push([open.at, at]);
        open = null;
      }
      at = end - 1;
    } else if (open) continue;
    else if (text[at] === '\\') at++;
    else if (text[at] === '[') labels++;
    else if (text[at] === ']' && labels > 0) {
      labels--;
      if (text[at + 1] !== '(') continue;
      at = linkTailEnd(text, at + 2);
      if (at < 0) return { spans, unclosed: true };
    }
  }
  return { spans, unclosed: open !== null };
}

// Step 2: a span opened earlier in the paragraph's inline sequence closes on a later line of that sequence.
function shielded(lines, paragraph, at) {
  let last = at;
  while (last + 1 < lines.length && !endsParagraph(lines[last + 1], lines[last + 2])) last++;
  const before = inlineSequences([...paragraph, '']).at(-1);
  const after = inlineSequences(lines.slice(at, last + 1))[0];
  return inlineFacts(before + after).spans.some(([from, to]) => from < before.length && before.length < to);
}

// Steps 1 to 3 and 5: give each line to its owner, and end a slot at each exposed separator.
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
    } else if (line.startsWith('>')) {
      // A quote prefix gives the line to its quote.
      if (open?.kind === 'quoteRegion') open.lines.push(line.slice(1));
      else start('quoteRegion', line.slice(1));
    } else if (open?.kind === 'list' && line.startsWith('  ')) open.lines.push(line);
    else if (isBlank(line)) open = null;
    else if (isCloser(line)) return slots;
    else if (separator(line) && open?.kind === 'paragraph' && shielded(lines, open.lines, at)) open.lines.push(line);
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
    else if (line.startsWith('- ')) start('list', line);
    else if (isImage(line)) start('imageBlock', line);
    else if (open?.kind === 'table' && line.startsWith('|')) open.lines.push(line);
    else if (startsTable(line, lines[at + 1])) start('table', line);
    else if (open?.kind === 'paragraph') open.lines.push(line);
    else start('paragraph', line);
    if (open && !holdsText.has(open.kind) && open.kind !== 'table') open = null;
  }
  if (closesLiteral !== null) slots.at(-1).blocks.at(-1).unclosed = true;
  return slots;
}

// The category of a block's fault in its scope: a broken list marker or a Setext underline, an unclosed literal,
// span or link, an ID in a Grid, or an ID line that follows no block.
function faultOf(block, gridScope) {
  if (block.unclosed || block.kind === 'fault') return 'syntax';
  if (block.id) return gridScope ? 'semantic' : block.id === 'detached' ? 'syntax' : undefined;
  if (!holdsText.has(block.kind)) return undefined;
  return inlineSequences(block.lines).some(sequence => inlineFacts(sequence).unclosed) ? 'syntax' : undefined;
}

export function partition(lines) {
  const slots = readBody(lines);
  // Step 4: the first trigger gives every slot Grid scope, the first one included.
  const gridScope = slots.length > 1;
  const kindsOf = blocks => blocks.filter(block => block.kind !== 'id').map(block => block.kind);
  const rows = [[]];
  let headerRows = 0;
  let emptyAnchor = false;
  // Step 7: the first fault in reading order, slot by slot, with a second divider at its own line.
  for (const { blocks, separator: ending } of slots) {
    const fault = blocks.map(block => faultOf(block, gridScope)).find(Boolean);
    if (fault) return { error: fault };
    if (!gridScope) return blocks.length > 0 ? { blocks: kindsOf(blocks) } : { error: 'semantic' };
    // Step 6: one paragraph of one line is the slot's only content. Blank lines made no block.
    const lone = blocks.length === 1 && blocks[0].kind === 'paragraph' && blocks[0].lines.length === 1;
    const marker = lone ? continuation(blocks[0].lines[0]) : undefined;
    if (blocks.length === 0) emptyAnchor = true;
    rows.at(-1).push(marker ?? kindsOf(blocks));
    if (ending === '::' && headerRows > 0) return { error: 'syntax', fault: 'second divider' };
    if (ending === '::') headerRows = rows.length;
    if (ending === '==' || ending === '::') rows.push([]);
  }
  // After the closer, an anchor without a block comes before the width of step 8.
  if (emptyAnchor) return { error: 'semantic', fault: 'empty slot' };
  return { headerRows, rows };
}

// What can stand between two boundaries. Unbalanced backticks pair up across a separator.
const contents = [
  ['a'], ['a', 'b'], ['a', '', 'b'], ['# h'], ['constructor'], ['![a](u)'], ['| A |', '| - |', '| ^ |'], [], [''],
  [' ', '\t'],
  // A marker alone, among blank lines and before trailing blanks. Then the spellings that are no marker.
  ['^'], ['<'], ['', '^'], ['^', ''], [' ', '<', '\t'], ['', '', '^', '', ''], ['^ '], ['<\t '],
  [' ^'], ['  ^'], [' <'], ['^\u00a0'], ['\\^'], ['\\<'], ['&#94;'], ['&lt;'], ['', '\\^', ''],
  ['^ x'], ['^', 'a'], ['a', '<'], ['^', '', 'a'], ['^', '<'],
  [' --'], ['--\u00a0'], ['\\--'], ['&#45;-'], [' =='], ['a', ' --', 'b'], ['a', ' ==', 'b'], ['-- who'], ['- i'],
  [' ::'], ['::\u00a0'],
  // Two different characters make no separator: text after `=`, a broken list marker after `-` or `:`.
  ['=-'], ['=:'], ['a', '=-', 'b'], ['-:'], ['-='], [':='], [':-'], ['a', '-:', 'b'],
  // Lines that a literal, a list item or a quote owns.
  ['```', '--', ':::', '^', '```'], ['<!--', '==', '-->'], ['~~~', '::', '~~~'], ['```', '--'],
  ['- i', '  --'], ['- i', '  ^'], ['> q'], ['> q', '-- who'], ['> q', 'a'],
  // IDs, which only an ordinary body admits.
  ['# h {#i}'], ['a', '{#i}'], ['{#i}'], ['a', '', '{#i}'], ['# h {#i}', '`x'],
  // Backticks that open or close a span, and what ends an inline sequence before the closing run.
  ['`x'], ['y`'], ['`x\\'], ['`x\\\\'], ['`x  '], ['', 'y`'], ['# h', 'y`'], ['z\\', 'y`'], ['z  ', 'y`'],
  ['| A |', '| - |', 'y`'], ['![a](u)', 'y`'], ['``x'], ['y``'], ['`', 'y``'], ['\\`x'],
  // Links: a backtick in a title or destination, a code span in a label, and a destination without its end.
  ['[p](u "`")'], ['[p](<u`v>)'], ['[a](foo(bar) "`")'], ['[a `x'], ['y`](u)'], ['[a'], ['b](u)'], ['[x]('],
  ['> `x'], ['> y`'], ['- i `x'], ['- i', '  y`'],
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
  const short = [['a'], [], [''], ['^'], ['', '<'], ['\\^'], ['`x'], ['y`'], ['# h {#i}']];
  for (const first of short) for (const second of short) for (const third of short) {
    for (const left of separators) for (const right of separators) yield [...first, left, ...second, right, ...third];
  }
  // An open code span does not hold the closer. The lines after it lie outside the body.
  for (const before of [[], ['a', '--']]) yield [...before, '`x', ':::', 'y`'];
}
