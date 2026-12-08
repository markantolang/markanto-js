// Grid classification and partition (specification 2.7.7, steps 1 to 7) for the lines of one fenced body whose
// opener has three colons. Each line names its owner: 'body' on the body's baseline, or the 'item' or 'quote'
// whose prefix it carried. The result is an ordinary body's block kinds, a Grid's rows of slots with its number of
// header rows, or the category of the first error. A slot is '^', '<' or the kinds of its anchor's blocks.

const separator = line => /^(--|==|::)[ \t]*$/u.exec(line)?.[1];
const continuation = line => /^([<^])[ \t]*$/u.exec(line)?.[1];
const isBlank = line => /^[ \t]*$/u.test(line);
const isCloser = line => /^:{3,}[ \t]*$/u.test(line);
const idLine = /^\{#\w+\}$/u;
const literalEnd = { '```': '```', '~~~': '~~~', '<!--': '-->' };
const opensBlock = line => line in literalEnd || /^(# |- )/u.test(line) || idLine.test(line);
const endsParagraph = line => isBlank(line) || isCloser(line) || opensBlock(line);
const holdsText = new Set(['paragraph', 'list', 'quoteRegion']);
// A hard break ends an inline sequence. A soft break does not.
const inlineSequences = lines => lines.join('\n').split(/(?:\\| {2})\n/u);

// Section 10.9 on these lines: a backtick run pairs with the next run of its length. Outside a span an escaped
// backtick opens none, and neither does one in a link's destination or title.
function codeSpans(text) {
  const spans = [];
  let open = null;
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
    } else if (!open && text[at] === '\\') at++;
    else if (!open && text.startsWith('](', at)) at = text.indexOf(')', at);
  }
  return { spans, unclosed: open !== null };
}

// Step 2: a span opened earlier in the paragraph's inline sequence closes on a later line of that sequence. A
// blank line, the closer or another block's first line ends the paragraph's lines.
function shielded(input, paragraph, at) {
  let last = at;
  while (input[last + 1]?.owner === 'body' && !endsParagraph(input[last + 1].source)) last++;
  const before = inlineSequences([...paragraph, '']).at(-1);
  const after = inlineSequences(input.slice(at, last + 1).map(line => line.source))[0];
  return codeSpans(before + after).spans.some(([from, to]) => from < before.length && before.length < to);
}

// Steps 1 to 3 and 5: give each line to its owner, and end a slot at each exposed separator.
function readBody(input) {
  const slots = [{ blocks: [] }];
  let closesLiteral = null;
  let open = null;
  function start(kind, source, id) {
    open = { kind, lines: [source], ...(id && { id }) };
    slots.at(-1).blocks.push(open);
  }
  for (let at = 0; at < input.length; at++) {
    const { owner, source } = input[at];
    if (closesLiteral !== null) {
      if (source === closesLiteral) closesLiteral = null;
    } else if (owner === 'item' || (owner === 'quote' && open?.kind === 'quoteRegion')) open.lines.push(source);
    else if (owner === 'quote') start('quoteRegion', source);
    else if (isBlank(source)) open = null;
    else if (isCloser(source)) return { slots, end: at };
    else if (separator(source) && !(open?.kind === 'paragraph' && shielded(input, open.lines, at))) {
      Object.assign(slots.at(-1), { separator: separator(source), at });
      slots.push({ blocks: [] });
      open = null;
    } else if (open?.kind === 'quoteRegion' && /^-- \S/u.test(source)) open = null;
    else if (idLine.test(source)) {
      start('id', source, at === 0 || isBlank(input[at - 1].source) ? 'detached' : 'attached');
    } else if (source in literalEnd) {
      start(source === '<!--' ? 'commentBlock' : 'codeBlock', source);
      closesLiteral = literalEnd[source];
    } else if (source.startsWith('# ')) start('heading', source, / \{#\w+\}$/u.test(source) && 'attached');
    else if (source.startsWith('- ')) start('list', source);
    else if (open?.kind === 'paragraph') open.lines.push(source);
    else start('paragraph', source);
    if (open && !holdsText.has(open.kind)) open = null;
  }
  if (closesLiteral !== null) slots.at(-1).blocks.at(-1).unclosed = true;
  return { slots, end: input.length };
}

// A block's fault in its scope: an unclosed literal or code span, an ID in a Grid, an ID line that follows no block.
function faultOf(block, gridScope) {
  if (block.unclosed) return 'syntax';
  if (block.id) return gridScope ? 'semantic' : block.id === 'detached' ? 'syntax' : undefined;
  if (!holdsText.has(block.kind)) return undefined;
  return inlineSequences(block.lines).some(sequence => codeSpans(sequence).unclosed) ? 'syntax' : undefined;
}

export function partition(input) {
  const { slots, end } = readBody(input);
  // Step 4: the first trigger gives every slot Grid scope, the first one included.
  const gridScope = slots.length > 1;
  for (const block of slots.flatMap(slot => slot.blocks)) {
    const fault = faultOf(block, gridScope);
    if (fault) return { error: fault };
  }
  const kindsOf = blocks => blocks.filter(block => block.kind !== 'id').map(block => block.kind);
  if (!gridScope) return slots[0].blocks.length > 0 ? { blocks: kindsOf(slots[0].blocks) } : { error: 'semantic' };
  const rows = [[]];
  const dividers = [];
  let emptyAnchor = false;
  for (const { blocks, separator: ending, at } of slots) {
    // Step 6: one paragraph of one line is the slot's only content. Blank lines made no block.
    const lone = blocks.length === 1 && blocks[0].kind === 'paragraph' && blocks[0].lines.length === 1;
    const marker = lone ? continuation(blocks[0].lines[0]) : undefined;
    if (blocks.length === 0) emptyAnchor = true;
    rows.at(-1).push(marker ?? kindsOf(blocks));
    if (ending === '::') dividers.push({ at, rows: rows.length });
    if (ending === '==' || ending === '::') rows.push([]);
  }
  // Step 7, in its order: one divider, a line on each side of it, a block in every anchor.
  if (dividers.length > 1 || dividers[0]?.at === 0 || dividers[0]?.at === end - 1) return { error: 'syntax' };
  if (emptyAnchor) return { error: 'semantic' };
  return { headerRows: dividers[0]?.rows ?? 0, rows };
}

const item = source => ({ owner: 'item', source });
const quote = source => ({ owner: 'quote', source });
const onBaseline = line => typeof line === 'string' ? { owner: 'body', source: line } : line;

// What can stand between two boundaries. Unbalanced backticks pair up across a separator.
const contents = [
  ['a'], ['a', 'b'], ['a', '', 'b'], ['# h'], [], [''], [' ', '\t'],
  // A marker alone, among blank lines and before trailing blanks. Then the spellings that are no marker.
  ['^'], ['<'], ['', '^'], ['^', ''], [' ', '<', '\t'], ['', '', '^', '', ''], ['^ '], ['<\t '],
  [' ^'], [' <'], ['^\u00a0'], ['\\^'], ['\\<'], ['&#94;'], ['&lt;'], ['', '\\^', ''],
  ['^ x'], ['^', 'a'], ['a', '<'], ['^', '', 'a'], ['^', '<'],
  [' --'], ['--\u00a0'], ['\\--'], ['&#45;-'], [' =='], ['a', ' --', 'b'], ['-- who'],
  // Lines that a literal, a list item or a quote owns.
  ['```', '--', ':::', '^', '```'], ['<!--', '==', '-->'], ['~~~', '::', '~~~'], ['```', '--'],
  ['- i', item('--')], ['- i', item('^')], [quote('q')], [quote('q'), '-- who'], [quote('q'), 'a'],
  // IDs, which only an ordinary body admits.
  ['# h {#i}'], ['a', '{#i}'], ['{#i}'], ['a', '', '{#i}'],
  // Backticks that open or close a span, and what ends an inline sequence.
  ['`x'], ['y`'], ['`x\\'], ['`x  '], ['', 'y`'], ['# h', 'y`'], ['z\\', 'y`'], ['``x'], ['y``'], ['`', 'y``'],
  ['\\`x'], ['[p](u "`")'], ['[p](<u`v>)'], ['[a `x'], ['y`](u)'], ['[a'], ['b](u)'],
  [quote('`x')], [quote('y`')], ['- i `x'], ['- i', item('y`')],
];
const separators = ['--', '==', '::'];

export function* partitionCases() {
  for (const first of contents) {
    yield first.map(onBaseline);
    for (const joint of [...separators, '-- ', '==\t', '::  ']) {
      for (const second of contents) yield [...first, joint, ...second].map(onBaseline);
    }
  }
  // Three slots: a second divider, empty regions between any two separators, and a marker in each position.
  const short = [['a'], [], [''], ['^'], ['', '<'], ['\\^'], ['`x'], ['y`'], ['# h {#i}']];
  for (const first of short) for (const second of short) for (const third of short) {
    for (const left of separators) for (const right of separators) {
      yield [...first, left, ...second, right, ...third].map(onBaseline);
    }
  }
  // An open code span does not hold the closer. The lines after it lie outside the body.
  for (const before of [[], ['a', '--']]) yield [...before, '`x', ':::', 'y`'].map(onBaseline);
}
