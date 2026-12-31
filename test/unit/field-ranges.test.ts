// The ranges of destinations and of attribute values, `annotations.forUrl` and `annotations.forAttribute`: an interface
// of this package beside the ranges of nodes. Each case is a source in which `‹` and `›` stand around every range that
// the reading of the source without them gives, so that a node without a range shows too.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type Node, parse, type ParseOk, type Range } from '../../src/index.ts';
import { nodesOf } from '../helpers/children.ts';

function read(source: string): ParseOk {
  const result = parse(source);
  assert.ok(result.status === 'ok');
  return result;
}

type RangesOf = (node: Node, annotations: ParseOk['annotations']) => (Range | undefined)[];

const destinations: RangesOf = (node, annotations) => [annotations.forUrl(node)];

const attributes: RangesOf = (node, annotations) =>
  Object.keys(('attrs' in node && node.attrs) || {}).map((name) => annotations.forAttribute(node, name));

/** `source` with its ranges marked. */
function marked(source: string, rangesOf: RangesOf): string {
  const { document, annotations } = read(source);
  const ranges = nodesOf(document).flatMap((node) => rangesOf(node, annotations)).filter((range) => range !== undefined);
  let text = source;
  for (const { start, end } of ranges.sort((a, b) => b.start.offset - a.start.offset)) {
    text = `${text.slice(0, start.offset)}‹${text.slice(start.offset, end.offset)}›${text.slice(end.offset)}`;
  }
  return text;
}

/** Check each case with its line endings as LF and as CR LF. */
function check(rangesOf: RangesOf, cases: readonly string[]): void {
  for (const lines of cases) {
    for (const expected of [lines, lines.replaceAll('\n', '\r\n')]) {
      assert.equal(marked(expected.replace(/[‹›]/g, ''), rangesOf), expected);
    }
  }
}

test('the destination of a link or an image in parentheses, without its `<` and `>` and without the title', () => {
  check(destinations, [
    'x [a](‹b›) ![c](‹d.png› "e")',
    '[a](<‹b c.md›>) [d](<‹e›> (f))',
    '[a](‹b\\)&amp;(c)›)',
    // The text of a link can be its destination too.
    '[https://a.de](‹https://a.de›)',
    '[![a](‹b›)](‹c›)',
    '# [a](‹b›) {#c}',
    // On a line of its own, after the prefixes of the containers.
    '[a](\n  ‹b›\n  "c")',
    '> - [a](\n>   ‹b›)',
  ]);
});

test('an empty destination has the empty range where it would stand', () => {
  check(destinations, ['[a](<‹›>)', '[a](‹›)', 'x ![a](\n‹›)', '[a](<‹›> "b")', '[a]: <‹›>']);
});

test('a definition has the range that its references do not have', () => {
  check(destinations, [
    '[a][b] [b][] [b] ![b]\n\n[b]: ‹u› "t"',
    '[b]: <‹u v›>\n[c]:\n   ‹w›\n\n![b]',
    '> [b]:\n> ‹u›\n\n<m video>[a][b]</m>',
    // One that does not bind has a destination too.
    '[b]: ‹u›\n[B]: ‹v›',
    // The parentheses hold no destination and title, so that this is a shortcut.
    '[b](c d)\n\n[b]: ‹u›',
  ]);
});

test('a block made of a link or an image has the range of its destination', () => {
  check(destinations, [
    '![a](‹b›)',
    '![a](<‹b c›>)\\\n*d* {#e}',
    '<m group=g>![a](‹b›)\n*c*</m>',
    '<m video preview=p>[a](‹b›)</m>\n\n<m audio>[a](‹b›)</m>\n\n<m embed>[a](‹b›)</m>\n\n<m download>[a](‹b›)</m>',
    'x <m download>[a](‹b›)</m>',
    '<m video>‹https://a.de/b›</m>\n\n<m embed><‹https://a.de/c›></m>',
  ]);
  for (const type of ['imageBlock', 'videoBlock'] as const) {
    const source = type === 'imageBlock' ? '![a](b)' : '<m video>[a](b)</m>';
    const { document: { children: [block] }, annotations } = read(source);
    assert.equal(block!.type, type);
    assert.equal(annotations.forUrl(block!)?.start.offset, source.indexOf('(b') + 1);
  }
});

test('an autolink has the range of the address in the source', () => {
  check(destinations, [
    '<‹https://a.de/b›> <‹a@b.de›> <‹mailto:a@b.de›>',
    '‹www.a.de›, ‹https://a.de/b?c=d&amp;e›; ‹ftp://a.de›. ‹a@b.de›!',
    '*‹mailto:a@b.de›* ‹xmpp:a@b.de/c›',
    // A character of the address that the source writes as a reference or as an escape.
    '‹a&#64;b.de› ‹&#97;\\_b@c.de›',
    // In a link, an autolink is text.
    '[a <https://b.de> c](‹d›)',
  ]);
});

test('an address in a footnote reference without a definition has a range of its own, unlike its nodes', () => {
  check(destinations, [
    '[^‹a@b.de›]', 'x ![^c\\] ‹a\\@b.de› d] ‹e@f.de›', '| a |\n| - |\n| [^\\|‹a@b.de›] |',
    '‹a@b.de›[^‹c@d.de› ‹&#101;&commat;f.de›][^g]‹h@i.de›',
    '- [x] [^*‹a@b.de›*]\n- [^‹a&commat;b.de›]',
  ]);
  const source = '[^a@b.de]';
  const { document, annotations } = read(source);
  const link = nodesOf(document).find(({ type }) => type === 'link')!;
  assert.equal(annotations.forNode(link)!.end.offset, source.length);
});

test('the value of an attribute of a tag, without its quotes', () => {
  check(attributes, [
    'a <m lang=‹fr›>b</m>',
    '<m data-a="‹b c›" data-d=\'‹e "f"›\' lang=‹g›>h</m>',
    '<m data-a="‹›" data-b=\'‹›\'>c</m>',
    '<m lang = ‹fr›\n  data-a="‹b &amp; c›" >d</m>',
    '<m lang=‹a›>b <m group=‹c›>d</m></m>',
    '<m download data-a=‹b›>[c](d)</m> e',
    // The tags of a pair that forms no span have no attributes.
    '<m lnag=fr>a</m> <m lang=fr>b',
  ]);
});

test('a block that takes the attributes of its span takes their ranges', () => {
  check(attributes, [
    '<m group=‹a› data-b="‹50%›">![c](d)\n*e*</m>',
    '<m video preview=‹a.jpg›>[b](c)</m>\n\n<m audio data-a="‹b›">[c](d)</m> {#e}',
    '<m embed>[b](c)</m>',
  ]);
});

test('the value of a field of a brace group, without its quotes', () => {
  check(attributes, [
    '::: a b {#c d=‹e› f="‹g \\"h\\" \\\\›" i="‹›"}\n:::',
    '> - ::: {a=‹b›}\n>   c\n>   :::',
    'Note a {b=‹c›\td="‹😀›" #e}  \n___\nf\n___',
    '::: a {#b}\n:::',
    // A malformed group is text, and so is the header line of a lined container that nothing closes.
    '::: a {b=c b=d}\n:::',
    'Note {a=b}\n___\nc',
  ]);
});

test('a `\\|` in a table cell is a part of the range', () => {
  check(destinations, [
    '| [a](‹\\|b\\|›) |\n| - |\n| ‹https://c.de/\\|d› <‹https://e.de/\\|›> |',
    '| [a](<‹b \\| c›>) ‹www.d.de/\\|› \\|‹e@f.de› |\n| - |',
    // The lines before a table's header are a paragraph.
    '[a](‹b\\|c›)\n[d](‹e›)\n| f |\n| - |',
  ]);
  check(attributes, ['| a |\n| - |\n| <m data-a="‹\\|›" data-b=‹c\\|d› data-e="‹›">f</m> |']);
});

test('a value over several lines holds the prefixes of its lines, up to its closing quote', () => {
  check(attributes, [
    '<m data-a="‹b\nc›">d</m>',
    '> <m data-a="‹b\n> c›"\n> lang=‹d›>e</m>',
    '- > <m data-a=\'‹b\n  >   c\n  > d›\' data-e="‹›">f</m>',
    '1. <m group="‹a\n   b›">![c](d)</m>',
    // A line with nothing of the value but its prefix: what takes the place of the range leaves none of it.
    '> <m data-a="‹\n> b\n> ›">c</m>',
  ]);
  const source = '> <m data-a="b\n> c">d</m>';
  const [span] = nodesOf(read(source).document).filter(({ type }) => type === 'metadataSpan');
  assert.deepEqual(span!.type === 'metadataSpan' && span!.attrs, { 'data-a': 'b\nc' });
});

test('the offsets count a byte order mark at the start of the source', () => {
  check(destinations, ['\ufeff😀 [a](‹😀›)']);
  check(attributes, ['\ufeff😀 <m lang=‹😀›>a</m>']);
});

test('an attribute can have the name of a property that every object has', () => {
  const { document: { children: [container] }, annotations } = read('::: {constructor=v}\n:::');
  assert.equal(annotations.forAttribute(container!, 'constructor')?.start.offset, 17);
});

test('a node that is changed after the reading keeps its ranges', () => {
  const { document: { children: [video] }, annotations } = read('<m video lang=a>[b](c)</m>');
  assert.ok(video!.type === 'videoBlock');
  video.url = 'other';
  video.attrs = {};
  video.reference = { kind: 'full', label: 'r' };
  assert.equal(annotations.forUrl(video)?.start.offset, 20);
  assert.equal(annotations.forAttribute(video, 'lang')?.start.offset, 14);
});

test('no other node, no other name and no other tree has a range', () => {
  const { document, annotations } = read('<m video lang=a>[b](c)</m>\n\n::: {#d e=f}\n:::');
  const [video, container] = document.children as [Node, Node];
  for (const name of ['video', 'constructor', 'toString', '__proto__', 'e', '']) {
    assert.equal(annotations.forAttribute(video, name), undefined, name);
  }
  for (const name of ['id', '#d', 'd', 'constructor', 'lang']) {
    assert.equal(annotations.forAttribute(container, name), undefined, name);
  }
  assert.equal(annotations.forUrl(container), undefined);
  assert.equal(annotations.forUrl(document), undefined);
  assert.equal(annotations.forAttribute(document, 'lang'), undefined);
  // A copy of a node is no node of the tree, nor is one of another reading.
  const other = read('<m video lang=a>[b](c)</m>').document.children[0]!;
  for (const node of [{ ...video }, structuredClone(video), other]) {
    assert.equal(annotations.forUrl(node), undefined);
    assert.equal(annotations.forAttribute(node, 'lang'), undefined);
  }
});
