// The pathological cases that linear work is promised for: commonmark.js's (test/test.js of commonmark.js 0.31.2, from
// line 175), cmark-gfm's (test/pathological_tests.py of cmark-gfm 0.29.0.gfm.14) where commonmark.js has no case of
// the same family, each family a review found, and the families of Markanto's own blocks, inlines and resources.
// Each reads as commonmark.js or cmark-gfm reads it, in the HTML of the nodes it gives, or, for an own construct, as
// the tree it states, with its warnings; and a source that grows a number of times costs at most a bounded multiple of
// that number of times the counted work (`test/helpers/measure-work.ts`). The promise is work linear in the source,
// plus m·log m for sorting the m warnings, so that a case checks its work without the charge of that sort.
//
// Nested footnote definitions under blank lines are not covered: n blank lines under d of them can cost n·d, unless
// a list item or definition details around them stops the descent at lines that hold no spaces beyond its content. A footnote definition takes 4 columns of a line,
// so that what it leaves of a blank line to the blocks inside it depends on how the line is spelled, and the descent
// of a blank line that reaches it passes it, as cmark-gfm's passes every open block. The descent
// of a blank line stops only at a list item or a definition details that takes all that remains of the line, as cmark
// 0.31.2's stops at a list (`blocks.c:912`).
import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import type { Block, Document, Inline, ListItem, TableRow } from '../../src/ast.ts';
import type { ResourceBudget } from '../../src/index.ts';
import { askForRanges } from '../helpers/children.ts';
import { startWorkCounting } from '../helpers/measure-work.ts';

// The reader loads after work counting starts, so that the blocks of its code are counted.
const workCounter = await startWorkCounting(new URL('../../src/', import.meta.url));
after(() => workCounter.stop());
const { parse } = await import('../../src/index.ts');
const { warningOrder } = await import('../../src/reader/read.ts');
const { firstDifference } = await import('../../src/writer/first-difference.ts');

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

/** The HTML that commonmark.js and cmark-gfm write for the nodes these cases give, without recursion. */
function render(blocks: readonly Block[]): string {
  type Item = Block | ListItem | TableRow | Inline | string;
  let html = '';
  const stack: Item[] = [];
  // Write `items` next, in their order.
  const then = (items: readonly Item[]) => {
    for (let index = items.length - 1; index >= 0; index -= 1) stack.push(items[index]!);
  };
  then(blocks);
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (typeof item === 'string') { html += item; continue; }
    const push = (open: string, children: readonly Item[], close: string) => {
      // A block starts on a line of its own.
      const inline = item.type === 'emphasis' || item.type === 'strong' || item.type === 'link';
      if (open !== '<li>' && !inline && html !== '' && !html.endsWith('\n')) {
        html += '\n';
      }
      html += open;
      stack.push(close);
      then(children);
    };
    // The cells of a row, as `th` or `td`; the tables of these cases have no alignment.
    const row = (tableRow: TableRow, tag: string): Item[] =>
      ['<tr>\n', ...tableRow.children.flatMap((cell) => [`<${tag}>`, ...cell.children, `</${tag}>\n`]), '</tr>\n'];
    switch (item.type) {
      case 'paragraph': push('<p>', item.children, '</p>\n'); break;
      case 'blockQuote': push('<blockquote>\n', item.children, '</blockquote>\n'); break;
      case 'list': push('<ul>\n', item.children, '</ul>\n'); break;
      case 'listItem': {
        // A tight list writes the paragraphs of its items without tags.
        const children = item.children.flatMap((child): (Block | Inline)[] => (child.type === 'paragraph' ? child.children : [child]));
        push('<li>', children, '</li>\n');
        break;
      }
      case 'table': {
        const body = item.body.length === 0 ? [] : ['<tbody>\n', ...item.body.flatMap((bodyRow) => row(bodyRow, 'td')), '</tbody>\n'];
        push('<table>\n', ['<thead>\n', ...row(item.head, 'th'), '</thead>\n', ...body], '</table>\n');
        break;
      }
      // A definition writes nothing.
      case 'definition': break;
      case 'emphasis': push('<em>', item.children, '</em>'); break;
      case 'strong': push('<strong>', item.children, '</strong>'); break;
      case 'link': push(`<a href="${escapeHtml(item.url)}">`, item.children, '</a>'); break;
      case 'text': html += escapeHtml(item.value); break;
      default: throw new Error(`no rendering for ${item.type}`);
    }
  }
  return html;
}

interface Case {
  readonly name: string;
  readonly input: (size: number) => string;
  /** The HTML of the reading, or the tree and the codes of the warnings, in order, of one with an own construct. */
  readonly expected: ((size: number) => string) | { tree: (size: number) => Document; warnings: (size: number) => string[] };
  readonly sizes?: readonly number[];
  readonly budget?: ResourceBudget;
}

const repeat = (text: string, times: number) => text.repeat(times);
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

// The nodes of the trees that the cases of own constructs state.
const text = (value: string) => ({ type: 'text', value }) as const;
const paragraphOf = (value: string): Block => ({ type: 'paragraph', children: [text(value)] });
const documentOf = (children: Block[]): Document => ({ type: 'document', children });
/** A table row of one cell. */
const rowOf = (value: string): TableRow => ({ type: 'tableRow', children: [{ type: 'tableCell', children: [text(value)] }] });
/** `depth` nodes that `wrap` makes, each around the next, around `innermost`. */
function nested<T>(depth: number, innermost: T, wrap: (inner: T) => T): T {
  let node = innermost;
  for (let level = 0; level < depth; level += 1) node = wrap(node);
  return node;
}
/** The document of one paragraph that holds `children`. */
const inlinesOf = (children: Inline[]): Document => documentOf([{ type: 'paragraph', children }]);
const html = (value: string): Inline => ({ type: 'htmlInline', value });
const autolink = (url: string): Inline => ({ type: 'link', url, children: [text(url)] });
/** The one paragraph that a source reads as when all of it stays text, without a warning. */
const asText = (input: (size: number) => string) =>
  ({ tree: (size: number) => inlinesOf([text(input(size).trimEnd())]), warnings: () => [] });
/** The case of a text that stays text. */
const readsAsText = (name: string, input: (size: number) => string): Case => ({ name, input, expected: asText(input) });
/** The case of a text that `unit` repeated makes, with a space after each, which stays text. */
const staysText = (name: string, unit: string) => readsAsText(name, (size) => repeat(`${unit} `, size));
/** `~~a ==b ++…++ b== a~~` around `inner`. */
const threeWrappers = (inner: Inline[]): Inline => ({ type: 'strikethrough', children: [text('a '),
  { type: 'mark', children: [text('b '), { type: 'insert', children: inner }, text(' b')] }, text(' a')] });
const linksBeforeTildes = (size: number): Inline[] =>
  times(size, () => [autolink('https://a.de/\\'), text('~'), html('<b>')]).flat();
const unclosedBackticks = (size: number) => times(size, (run) => '$' + repeat('`', run + 1)).join('');
const fenced = (inner: Block): Block => ({ type: 'container', form: 'fenced', containerType: 'a', children: [inner] });
/** A tight list of one item that holds `inner`. */
const listOf = (inner: Block): Block => ({ type: 'list', ordered: false, tight: true,
  children: [{ type: 'listItem', children: [inner] }] });
/** `depth` footnote definitions, labelled from 0 on, each the one block of the one before, around the paragraph `a`. */
function nestedFootnotes(depth: number): Block {
  let block = paragraphOf('a');
  for (let label = depth - 1; label >= 0; label -= 1) {
    block = { type: 'footnoteDefinition', label: String(label), children: [block] };
  }
  return block;
}
/** A definition list of one tight item, the term `t`, whose one details holds `inner`. */
const definitionListOf = (inner: Block): Block => ({ type: 'definitionList', children: [{ type: 'definitionItem',
  tight: true, term: [text('t')], children: [{ type: 'definitionDetails', children: [inner] }] }] });

const cases: readonly Case[] = [
  { name: 'nested strong emph', input: (x) => repeat('*a **a ', x) + 'b' + repeat(' a** a*', x),
    expected: (x) => `<p>${repeat('<em>a <strong>a ', x)}b${repeat(' a</strong> a</em>', x)}</p>\n` },
  { name: 'emph closers with no openers', input: (x) => repeat('a_ ', x),
    expected: (x) => `<p>${repeat('a_ ', x - 1)}a_</p>\n` },
  { name: 'emph openers with no closers', input: (x) => repeat('_a ', x),
    expected: (x) => `<p>${repeat('_a ', x - 1)}_a</p>\n` },
  { name: 'openers and closers multiple of 3', input: (x) => 'a**b' + repeat('c* ', x),
    expected: (x) => `<p>a**b${repeat('c* ', x - 1)}c*</p>\n` },
  { name: '#172', input: (x) => repeat('*_* _ ', x),
    expected: (x) => `<p>${repeat('<em>_</em> _ ', x - 1)}<em>_</em> _</p>\n` },
  { name: 'link closers with no openers', input: (x) => repeat('a] ', x),
    expected: (x) => `<p>${repeat('a] ', x - 1)}a]</p>\n` },
  { name: 'link openers with no closers', input: (x) => repeat('[a ', x),
    expected: (x) => `<p>${repeat('[a ', x - 1)}[a</p>\n` },
  { name: 'link openers and emph closers', input: (x) => repeat('[ a_ ', x),
    expected: (x) => `<p>${repeat('[ a_ ', x - 1)}[ a_</p>\n` },
  { name: 'mismatched openers and closers', input: (x) => repeat('*a_ ', x),
    expected: (x) => `<p>${repeat('*a_ ', x - 1)}*a_</p>\n` },
  { name: 'pattern [ (](', input: (x) => repeat('[ (](', x), expected: (x) => `<p>${repeat('[ (](', x)}</p>\n` },
  { name: 'nested brackets', input: (x) => repeat('[', x) + 'a' + repeat(']', x),
    expected: (x) => `<p>${repeat('[', x)}a${repeat(']', x)}</p>\n` },
  // The default limit on open blocks stops a nesting this deep, which the case does not test.
  { name: 'nested block quote', input: (x) => repeat('> ', x) + 'a\n', budget: { maxFrames: 20_000 },
    expected: (x) => `${repeat('<blockquote>\n', x)}<p>a</p>\n${repeat('</blockquote>\n', x)}` },
  // Not one of commonmark.js's cases: each list marker of the line starts a nested list item.
  { name: 'deeply nested lists', input: (x) => repeat('- ', x) + 'a\n', budget: { maxFrames: 30_000 },
    expected: (x) => `${repeat('<ul>\n<li>\n', x - 1)}<ul>\n<li>a</li>\n</ul>\n${repeat('</li>\n</ul>\n', x - 1)}` },
  { name: '[\\\\...', input: (x) => '[' + repeat('\\', x) + '\n', expected: (x) => `<p>[${repeat('\\', x / 2)}</p>\n` },
  // cmark-gfm's cases of families that commonmark.js does not test.
  { name: 'pattern ![[]()', input: (x) => repeat('![[]()', x), expected: (x) => `<p>${repeat('![<a href=""></a>', x)}</p>\n` },
  { name: 'nested list items', input: (x) => Array.from({ length: x }, (_, depth) => repeat('  ', depth) + '* a\n').join(''),
    budget: { maxFrames: 3000 }, sizes: [100, 1000],
    expected: (x) => `${repeat('<ul>\n<li>a\n', x - 1)}<ul>\n<li>a</li>\n</ul>\n${repeat('</li>\n</ul>\n', x - 1)}` },
  { name: 'backtick runs of each length', input: (x) => Array.from({ length: x }, (_, run) => 'e' + repeat('`', run + 1)).join(''),
    sizes: [100, 1000], expected: (x) => `<p>${Array.from({ length: x }, (_, run) => 'e' + repeat('`', run + 1)).join('')}</p>\n` },
  { name: 'unclosed links A', input: (x) => repeat('[a](<b', x), expected: (x) => `<p>${repeat('[a](&lt;b', x)}</p>\n` },
  { name: 'unclosed links B', input: (x) => repeat('[a](b', x), expected: (x) => `<p>${repeat('[a](b', x)}</p>\n` },
  { name: 'unclosed <!--', input: (x) => '</' + repeat('<!--', x), expected: (x) => `<p>&lt;/${repeat('&lt;!--', x)}</p>\n` },
  { name: 'tables', input: (x) => repeat('aaa\rbbb\n-\v\n', x),
    expected: (x) => '<p>aaa</p>\n<table>\n<thead>\n<tr>\n<th>bbb</th>\n</tr>\n</thead>\n<tbody>\n' +
      repeat('<tr>\n<td>aaa</td>\n</tr>\n<tr>\n<td>bbb</td>\n</tr>\n<tr>\n<td>-\v</td>\n</tr>\n', x - 1) + '</tbody>\n</table>\n' },
  // The table, its delimiter row and `x` rows of `x` cells beyond the one column, of which the last holds text.
  { name: 'table rows with extra cells', sizes: [30, 300],
    input: (x) => 'a|\n-|\n' + repeat(`b|${repeat(' |', x - 1)}c\n`, x),
    expected: { tree: (x) => documentOf([{ type: 'table', align: ['none'], head: rowOf('a'), body: times(x, () => rowOf('b')) }]),
      warnings: (x) => times(x, () => 'table/extra-cells') } },
  // `[0]` names no definition.
  { name: 'many references', sizes: [100, 1000],
    input: (x) => Array.from({ length: 16 * x }, (_, index) => `[${index + 1}]: u\n`).join('') + repeat('[0] ', x),
    expected: (x) => `<p>${repeat('[0] ', x - 1)}[0]</p>\n` },
  // cmark-gfm's reference collisions: keys whose hashes collide in its table. A Map has no fixed hash, so many
  // distinct keys stand for them, and labels spelled unlike their keys, in case, `ß` and whitespace, make finding the
  // key of each one work.
  { name: 'many distinct reference keys', sizes: [1000, 10_000],
    input: (x) => Array.from({ length: x }, (_, index) => `[k${index}]: u\n`).join('') +
      Array.from({ length: x }, (_, index) => `[k${index}]`).join(' '),
    expected: (x) => `<p>${Array.from({ length: x }, (_, index) => `<a href="u">k${index}</a>`).join(' ')}</p>\n` },
  { name: 'reference labels spelled unlike their keys', sizes: [1000, 10_000],
    input: (x) => Array.from({ length: x }, (_, index) => `[Straße ${index}]: u\n`).join('') +
      Array.from({ length: x }, (_, index) => `[STRASSE \t ${index}]`).join(' '),
    expected: (x) => `<p>${Array.from({ length: x }, (_, index) => `<a href="u">STRASSE \t ${index}</a>`).join(' ')}</p>\n` },
  // The families the reviews found: a link makes the link openers before it inactive down to the first that already
  // is, past the image openers; a link destination nests at most 32 parentheses; the e-mail links of a text walk its
  // segments once, and an inline list is built once.
  { name: 'link openers before links', input: (x) => repeat('[', x) + repeat('[x](u)', x),
    expected: (x) => `<p>${repeat('[', x)}${repeat('<a href="u">x</a>', x)}</p>\n` },
  { name: 'image openers before links', input: (x) => repeat('![', x) + repeat('[x](u)', x),
    expected: (x) => `<p>${repeat('![', x)}${repeat('<a href="u">x</a>', x)}</p>\n` },
  { name: 'unclosed link destinations', input: (x) => repeat('[x](', x), expected: (x) => `<p>${repeat('[x](', x)}</p>\n` },
  { name: 'e-mail links after character references', input: (x) => repeat('&#97;@b.cd ', x),
    expected: (x) => `<p>${repeat('<a href="mailto:a@b.cd">a@b.cd</a> ', x - 1)}<a href="mailto:a@b.cd">a@b.cd</a></p>\n` },
  { name: 'e-mail links between emphasis', input: (x) => repeat('a@b.co *x* ', x),
    expected: (x) => `<p>${repeat('<a href="mailto:a@b.co">a@b.co</a> <em>x</em> ', x - 1)}<a href="mailto:a@b.co">a@b.co</a> <em>x</em></p>\n` },
  // Not cases of cmark-gfm: its e-mail links come from an escaped `@` as well (spec §4.7).
  { name: 'one long chain of escaped `@`', input: (x) => 'a' + repeat('\\@b.c', x),
    expected: { tree: (x) => documentOf([paragraphOf('a' + repeat('@b.c', x))]), warnings: () => [] } },
  { name: 'e-mail addresses with an escaped `@`', input: (x) => repeat('a\\@b.cd ', x),
    expected: { tree: (x) => documentOf([paragraphOf(repeat('a@b.cd ', x).trimEnd())]), warnings: () => [] } },
  // Each `*` inside a word finds no opener, since the rule of 3 keeps it from every `**`, and the emphasis of `_`
  // around it then takes the delimiter before it off the stack.
  { name: 'emphasis around closers that found no opener', input: (x) => repeat('**a ', x) + repeat('_b c*d_ ', x),
    expected: (x) => `<p>${repeat('**a ', x)}${repeat('<em>b c*d</em> ', x - 1)}<em>b c*d</em></p>\n` },
  // Found by the growth search: each `**` between the letters takes two characters from the long run before them. The
  // length of that run is no multiple of 3 with theirs, which would keep them apart.
  { name: 'a long run that opens for many closers', input: (x) => repeat('***', x) + repeat('**字', x),
    expected: (x) => `<p>${repeat('*', x + 4)}${repeat('<strong>', x - 1)}${repeat('字</strong>', x - 1)}字</p>\n` },
  { name: 'backslashes in unclosed link title', input: (x) => '[test](\\url "' + repeat('\\', x) + '\n',
    expected: (x) => `<p>[test](\\url &quot;${repeat('\\', x / 2)}</p>\n`, sizes: [10, 100, 1000] },
  // Markanto's own blocks (spec chapter 3). A fenced container continues on every line, so that the descent of a line
  // passes it without work, and a bare colon fence finds the innermost container from the line's last block.
  { name: 'nested colon fences, closed', input: (x) => repeat('::: a\n', x) + 'x\n' + repeat(':::\n', x),
    budget: { maxFrames: 30_000 },
    expected: { tree: (x) => documentOf([nested(x, paragraphOf('x'), fenced)]), warnings: () => [] } },
  { name: 'nested colon fences, unclosed', input: (x) => repeat('::: a\n', x) + 'x\n', budget: { maxFrames: 30_000 },
    expected: { tree: (x) => documentOf([nested(x, paragraphOf('x'), fenced)]),
      warnings: (x) => times(x, () => 'container/unclosed') } },
  // Each second fence closes the container that the one before opened.
  { name: 'bare colon fences in a row', input: (x) => repeat(':::\n', x),
    expected: { tree: (x) => documentOf(times(x / 2, () => ({ type: 'container', form: 'fenced', children: [] }))),
      warnings: () => [] } },
  // The first line binds; each later one finds a block with an id, or a paragraph, before it.
  { name: 'block-ID lines after one block', input: (x) => '# A\n' + repeat('{#a}\n', x),
    expected: { tree: (x) => documentOf([{ type: 'heading', level: 1, id: 'a', children: [text('A')] },
      ...times(x - 1, () => paragraphOf('{#a}'))]), warnings: (x) => times(x - 1, () => 'block-id/unattached') } },
  { name: 'headings with ids of their own', input: (x) => times(x, (index) => `# A {#i${index}}\n`).join(''),
    expected: { tree: (x) => documentOf(times(x, (index) => (
      { type: 'heading', level: 1, id: `i${index}`, children: [text('A')] }))), warnings: () => [] } },
  { name: 'headings with one id', input: (x) => repeat('# A {#a}\n', x),
    expected: { tree: (x) => documentOf(times(x, () => ({ type: 'heading', level: 1, id: 'a', children: [text('A')] }))),
      warnings: (x) => times(x - 1, () => 'block-id/duplicate') } },
  { name: 'one term with definition details', input: (x) => 't\n' + repeat(': d\n', x),
    expected: { tree: (x) => documentOf([{ type: 'definitionList', children: [{ type: 'definitionItem', tight: true,
      term: [text('t')], children: times(x, () => ({ type: 'definitionDetails', children: [paragraphOf('d')] })) }] }]),
    warnings: () => [] } },
  // A blank line ends the details, so that the next term is no lazy continuation line of its paragraph.
  { name: 'definition items', input: (x) => repeat('t\n: d\n\n', x),
    expected: { tree: (x) => documentOf([{ type: 'definitionList', children: times(x, () => ({ type: 'definitionItem',
      tight: true, term: [text('t')], children: [{ type: 'definitionDetails', children: [paragraphOf('d')] }] })) }]),
    warnings: () => [] } },
  // Each quote holds a paragraph, the next quote, and its credit paragraph; the source grows as the square of the
  // depth, and the work with the source.
  { name: 'nested block quotes with attributions', sizes: [100, 1000], budget: { maxFrames: 3000 },
    input: (x) => times(x, (depth) => `${repeat('> ', depth + 1)}a\n`).join('') +
      times(x, (index) => `${repeat('> ', x - index).trimEnd()}\n${repeat('> ', x - index)}-- b\n`).join(''),
    expected: { tree: (x) => documentOf([nested(x - 1,
      { type: 'blockQuote', children: [paragraphOf('a')], attribution: [text('b')] },
      (inner) => ({ type: 'blockQuote', children: [paragraphOf('a'), inner], attribution: [text('b')] }))]),
    warnings: () => [] } },
  { name: 'lined containers in a row', input: (x) => repeat('Note\n___\nx\n___\n', x),
    expected: { tree: (x) => documentOf(times(x, () => ({ type: 'container', form: 'lined', containerType: 'Note',
      children: [paragraphOf('x')] }))), warnings: () => [] } },
  // The families of build 2a's reviews: blank lines in a row after nested list items or definition details, empty or
  // of spaces, which the descent would pass down to the innermost block (cmark 0.31.2, `blocks.c:912`), as many as the
  // square of the depth where the depth makes the source grow as its square.
  { name: 'nested list items before blank lines', sizes: [100, 1000], budget: { maxFrames: 3000 },
    input: (x) => times(x, (depth) => `${repeat('  ', depth)}- a\n`).join('') + repeat('\n', x * x) + 'x\n',
    expected: (x) =>
      `${repeat('<ul>\n<li>a\n', x - 1)}<ul>\n<li>a</li>\n</ul>\n${repeat('</li>\n</ul>\n', x - 1)}<p>x</p>\n` },
  { name: 'nested definition details before blank lines', sizes: [100, 1000], budget: { maxFrames: 4000 },
    input: (x) => 't\n' + times(x, (depth) => `${repeat('  ', depth)}: t\n`).join('') + repeat('\n', x * x) + 'x\n',
    expected: { tree: (x) => documentOf([nested(x - 1, definitionListOf(paragraphOf('t')), definitionListOf),
      paragraphOf('x')]), warnings: () => [] } },
  { name: 'nested list items before empty lines and lines of a space', sizes: [100, 1000], budget: { maxFrames: 3000 },
    input: (x) => repeat('- ', x) + 'x\n' + repeat('\n \n', x),
    expected: (x) => `${repeat('<ul>\n<li>\n', x - 1)}<ul>\n<li>x</li>\n</ul>\n${repeat('</li>\n</ul>\n', x - 1)}` },
  // A fenced code block at the tip takes each line, which the outermost item leaves empty.
  { name: 'nested list items around a fenced code block before empty lines and lines of a space', sizes: [100, 1000],
    budget: { maxFrames: 3000 },
    input: (x) => repeat('- ', x) + '```\n' + repeat('\n \n', x),
    expected: { tree: (x) => documentOf([nested(x, { type: 'codeBlock', value: repeat('\n', 2 * x) }, listOf)]),
      warnings: () => ['code/unclosed'] } },
  { name: 'nested definition details before empty lines and lines of a space', sizes: [100, 1000],
    budget: { maxFrames: 4000 },
    input: (x) =>
      't\n' + times(x, (depth) => `${repeat('  ', depth)}: t\n`).join('') + repeat('\n \n', x * x / 2) + 'x\n',
    expected: { tree: (x) => documentOf([nested(x - 1, definitionListOf(paragraphOf('t')), definitionListOf),
      paragraphOf('x')]), warnings: () => [] } },
  // One blank line under nested footnote definitions: half of them take 4 spaces each of the line, and each of the
  // others reads from the parser that the line is blank, without a scan of its own.
  { name: 'nested footnote definitions before a long line of spaces', sizes: [100, 1000], budget: { maxFrames: 3000 },
    input: (x) => times(x, (depth) => `[^${depth}]: `).join('') + 'a\n' + repeat(' ', 2 * x) + '\nx\n',
    expected: { tree: (x) => documentOf([nestedFootnotes(x), paragraphOf('x')]),
      warnings: (x) => times(x, () => 'footnote/unused') } },
  // Markanto's own inlines (spec chapter 4). The delimiters of `==` and `++` pair in the pass of emphasis.
  staysText('highlight openers with no closers', '==a'),
  staysText('insertion closers with no openers', 'a++'),
  staysText('highlight openers and insertion closers', '==a++'),
  // Brackets with no delimiter between them look at none of those before them.
  { name: 'openers before links, images and footnote references',
    input: (x) => repeat('*a ==a ', x) + repeat('[b](u) ![b](u) [^b] ', x),
    expected: { tree: (x) => inlinesOf([text(repeat('*a ==a ', x)), ...times(x, (index): Inline[] =>
      [{ type: 'link', url: 'u', children: [text('b')] }, text(' '), { type: 'image', url: 'u', alt: [text('b')] },
        text(index === x - 1 ? ' [^b]' : ' [^b] ')]).flat()]), warnings: (x) => times(x, () => 'footnote/undefined') } },
  // A run inside a word pairs only within it, which one look back from the closer decides, whatever the number of
  // openers before the closer and the length of the words.
  { name: 'highlight runs in one word', input: (x) => repeat('a==', 2 * x),
    expected: { tree: (x) => inlinesOf(times(x, (): Inline[] =>
      [text('a'), { type: 'mark', children: [text('a')] }]).flat()), warnings: () => [] } },
  staysText('highlight runs in many words', 'a==b'),
  readsAsText('highlight openers before a run in a long word', (x) => repeat('==a ', x) + repeat('b', x) + '==c'),
  { name: 'nested strikethrough, highlight and insertion',
    input: (x) => repeat('~~a ==b ++c ', x) + 'd' + repeat(' c++ b== a~~', x),
    expected: { tree: (x) => inlinesOf([nested(x - 1, threeWrappers([text('c d c')]),
      (inner) => threeWrappers([text('c '), inner, text(' c')]))]), warnings: () => [] } },
  // A scan from a marker or a `$` ends at the next one.
  staysText('superscript markers with no closers', '^a'),
  staysText('subscript markers with no closers', '~a'),
  staysText('superscript and subscript markers with no closers', '^a~'),
  staysText('dollars with no closers', '$a'),
  // The link takes the backslash before a `~`, which the scan from each `~` before it passes as escaped.
  { name: 'subscript markers after backslashes that links take', input: (x) => repeat('https://a.de/\\~<b>', x),
    expected: { tree: (x) => inlinesOf(linksBeforeTildes(x)), warnings: () => [] } },
  { name: 'subscript markers after backslashes that links take, before a longer run',
    input: (x) => repeat('https://a.de/\\~<b>', x) + '~~',
    expected: { tree: (x) => inlinesOf([...linksBeforeTildes(x), text('~~')]), warnings: () => [] } },
  { name: 'superscripts across subscripts', input: (x) => repeat('^a~', 3 * x),
    expected: { tree: (x) => inlinesOf(times(x, (): Inline[] =>
      [{ type: 'superscript', value: 'a~' }, text('a'), { type: 'subscript', value: '^a' }]).flat()), warnings: () => [] } },
  { name: 'dollars before backtick runs of each length', input: unclosedBackticks, sizes: [100, 1000],
    expected: asText(unclosedBackticks) },
  // The code span is read for the formula, and once more as a code span.
  { name: 'dollars before closed code spans', input: (x) => repeat('$`a`b', x),
    expected: { tree: (x) => inlinesOf([...times(x, (index): Inline[] =>
      [text(index === 0 ? '$' : 'b$'), { type: 'codeSpan', value: 'a' }]).flat(), text('b')]), warnings: () => [] } },
  // The runs at the end of a link that belong to open runs before it go one by one. The first that is left closes the
  // highlight around the link; after it, each run pairs with the third one after it, across the one between them.
  { name: 'an autolink before runs of both characters', input: (x) => '==++https://a.de/' + repeat('==++', x),
    sizes: [1001, 10_001],
    expected: { tree: (x) => inlinesOf([{ type: 'mark', children: [text('++'), autolink('https://a.de/')] },
      ...times((2 * x - 1) / 3, (index): Inline => index % 2 === 0 ? { type: 'insert', children: [text('==')] }
        : { type: 'mark', children: [text('++')] })]), warnings: () => [] } },
  { name: 'highlights that end in an autolink', input: (x) => repeat('==a https://a.de== ', x),
    expected: { tree: (x) => inlinesOf(times(x, (): Inline[] =>
      [{ type: 'mark', children: [text('a '), autolink('https://a.de')] }, text(' ')]).flat().slice(0, -1)),
    warnings: () => [] } },
  // Whether a run is open is known without a walk down the stack.
  { name: 'open highlights before autolinks that end in the other character',
    input: (x) => repeat('==a ', x) + repeat('https://a.de/b++ ', x),
    expected: { tree: (x) => inlinesOf([text(repeat('==a ', x)), ...times(x, () =>
      [autolink('https://a.de/b++'), text(' ')]).flat().slice(0, -1)]), warnings: () => [] } },
  // Each `]` finds brackets that hold more than text, which stay.
  { name: 'nested footnote brackets around a subscript', input: (x) => repeat('[^', x) + '~1~' + repeat(']', x),
    expected: { tree: (x) => inlinesOf([text(repeat('[^', x)), { type: 'subscript', value: '1' }, text(repeat(']', x))]),
      warnings: () => [] } },
  { name: 'a link that holds angle autolinks', input: (x) => `[${repeat('<ab:c>', x)}](d)`,
    expected: { tree: (x) => inlinesOf([{ type: 'link', url: 'd', children: [text(repeat('ab:c', x))] }]),
      warnings: () => [] } },
  // Markanto's own resources (spec chapter 5). The tags of a list of siblings pair over one stack, in one visit.
  { name: 'metadata openers with no closers', input: (x) => repeat('<m lang=a>', x),
    expected: { tree: (x) => inlinesOf(times(x, () => html('<m lang=a>'))),
      warnings: (x) => times(x, () => 'metadata/unpaired') } },
  { name: 'metadata closers with no openers', input: (x) => repeat('</m>', x),
    expected: { tree: (x) => inlinesOf(times(x, () => html('</m>'))),
      warnings: (x) => times(x, () => 'metadata/unpaired') } },
  { name: 'nested metadata spans', input: (x) => repeat('<m lang=a>', x) + 'b' + repeat('</m>', x),
    expected: { tree: (x) => inlinesOf([nested(x, text('b') as Inline,
      (inner) => ({ type: 'metadataSpan', attrs: { lang: 'a' }, children: [inner] }))]), warnings: () => [] } },
  { name: 'nested metadata pairs without attributes', input: (x) => repeat('<m>', x) + 'b' + repeat('</m>', x),
    expected: { tree: (x) => inlinesOf([...times(x, () => html('<m>')), text('b'), ...times(x, () => html('</m>'))]),
      warnings: (x) => times(x, () => 'metadata/attributes') } },
  { name: 'nested metadata pairs that do not fit their kind',
    input: (x) => repeat('<m video>', x) + 'b' + repeat('</m>', x),
    expected: { tree: (x) => inlinesOf([...times(x, () => html('<m video>')), text('b'), ...times(x, () => html('</m>'))]),
      warnings: (x) => times(x, () => 'resource/content') } },
  { name: 'metadata spans in a row', input: (x) => repeat('<m lang=a>b</m>', x),
    expected: { tree: (x) => inlinesOf(times(x, () =>
      ({ type: 'metadataSpan', attrs: { lang: 'a' }, children: [text('b')] }))), warnings: () => [] } },
  { name: 'a metadata span of many attributes',
    input: (x) => `<m${times(x, (index) => ` data-${index}=a`).join('')}>b</m>`,
    expected: { tree: (x) => inlinesOf([{ type: 'metadataSpan', children: [text('b')],
      attrs: Object.fromEntries(times(x, (index) => [`data-${index}`, 'a'])) }]), warnings: () => [] } },
  // Each value is found among the lines of the content, which the block quote gives a prefix.
  { name: 'a metadata span of many attributes on lines of a block quote',
    input: (x) => `> <m${times(x, (index) => `\n> data-${index}="a\n> b"`).join('')}>c</m>`,
    expected: { tree: (x) => documentOf([{ type: 'blockQuote', children: [{ type: 'paragraph', children: [
      { type: 'metadataSpan', attrs: Object.fromEntries(times(x, (index) => [`data-${index}`, 'a\nb'])),
        children: [text('c')] }] }] }]), warnings: () => [] } },
  { name: 'a container of many attributes', input: (x) => `::: {${times(x, (index) => `a${index}="b" `).join('')}}\n:::`,
    expected: { tree: (x) => documentOf([{ type: 'container', form: 'fenced',
      attrs: Object.fromEntries(times(x, (index) => [`a${index}`, 'b'])), children: [] }]), warnings: () => [] } },
  { name: 'addresses in footnote references without a definition', input: (x) => repeat('[^a@b.cd] ', x),
    expected: { tree: (x) => inlinesOf([text('[^'), ...times(x, (index): Inline[] =>
      [{ type: 'link', url: 'mailto:a@b.cd', children: [text('a@b.cd')] }, text(index === x - 1 ? ']' : '] [^')]).flat()]),
    warnings: (x) => times(x, () => 'footnote/undefined') } },
  { name: 'image blocks in a row', input: (x) => repeat('![a](b)\n\n', x),
    expected: { tree: (x) => documentOf(times(x, () => ({ type: 'imageBlock', url: 'b', alt: [text('a')] }))),
      warnings: () => [] } },
];

test('U+0000 in input', () => {
  const result = parse('abc\u0000xyz\u0000\n');
  assert.equal(result.status === 'ok' && render(result.document.children), '<p>abc�xyz�</p>\n');
});

test('alternate line endings', () => {
  const result = parse('- a\n- b\r- c\r\n- d');
  assert.equal(result.status === 'ok' && render(result.document.children),
    '<ul>\n<li>a</li>\n<li>b</li>\n<li>c</li>\n<li>d</li>\n</ul>\n');
});

test('a measurement charges the sort of the warnings apart from the other work', async () => {
  const source = `# A\n${repeat('{#a}\n', 1000)}`;
  const { units, sorting, result } = await workCounter.measure(() => parse(source), warningOrder);
  assert.ok(result.status === 'ok' && result.warnings.length === 999);
  // The built-in count of sorting 999 warnings, 999·⌈log₂ 1000⌉ + 1, and a block count for each call of the
  // comparator: at least 998 calls, as each warning is compared, and at most as many as that count.
  const builtin = 999 * 10 + 1;
  assert.ok(sorting >= builtin + 998 && sorting <= 2 * builtin && sorting < units, `${sorting} of ${units}`);
  // Measured without the comparator, nothing is charged apart.
  assert.equal((await workCounter.measure(() => parse(source))).sorting, 0);
});

/** A reading that is asked for every range, which it finds on demand. */
function parseWithRanges(source: string, budget?: ResourceBudget): ReturnType<typeof parse> {
  const result = parse(source, budget);
  if (result.status === 'ok') askForRanges(result);
  return result;
}

// A source n times as long may cost at most this multiple of n times the work.
const LINEAR_SLACK = 1.5;

for (const { name, input, expected, sizes = [1000, 10_000], budget } of cases) {
  test(`${name}: the expected reading, with linear work`, async () => {
    const work: number[] = [];
    const lengths: number[] = [];
    for (const size of sizes) {
      const source = input(size);
      const { units, sorting, result } = await workCounter.measure(() => parseWithRanges(source, budget), warningOrder);
      if (result.status !== 'ok') assert.fail(`size ${size}: ${result.status}`);
      if (typeof expected === 'function') {
        assert.equal(render(result.document.children), expected(size), `size ${size}`);
      } else {
        assert.equal(firstDifference(result.document, expected.tree(size)), null, `size ${size}`);
        assert.deepEqual(result.warnings.map((warning) => warning.code), expected.warnings(size), `size ${size}`);
      }
      work.push(units - sorting);
      lengths.push(source.length);
    }
    for (let index = 1; index < work.length; index += 1) {
      const ratio = work[index]! / work[index - 1]!;
      const growth = lengths[index]! / lengths[index - 1]!;
      assert.ok(ratio <= growth * LINEAR_SLACK,
        `work grew ${ratio.toFixed(1)} times for a source ${growth.toFixed(1)} times as long`);
    }
  });
}
