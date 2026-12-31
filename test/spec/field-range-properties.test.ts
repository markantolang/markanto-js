// The ranges of destinations and attribute values (`annotations.forUrl` and `annotations.forAttribute`) over every
// example of the specification, the realistic corpus and the recorded suites, with LF and with CR LF:
//
// 1. A node with a `url` has a range by `forUrl` exactly when it has no `reference`, and no other node has one. The
//    exception is an e-mail address in the text of a footnote reference without a definition, which has none.
// 2. Every attribute of a node has a range by `forAttribute`.
// 3. The text of the range in the source, decoded as its construct decodes it, is the value in the tree.
//
// The value holds more than the text in one case: a bare address without its scheme, whose link has `http://` or
// `mailto:` before it, and so has an e-mail address in angle brackets. The test takes these from the address.
//
// A value over several lines, whose range holds the prefixes of its containers, stands in no source here; the test fails
// on one. test/unit/field-ranges.test.ts has the cases.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type Node, parse, type Range } from '../../src/index.ts';
import { decodeReferences, unescapeString } from '../../src/reader/common.ts';
import { childrenOf } from '../helpers/children.ts';
import { recordedInputs, type RecordingSet, recordingSets } from '../helpers/recordings.ts';

type Construct = 'parentheses' | 'definition' | 'autolink' | 'tag' | 'brace group';

/** A node with a `url` and no range: one with a `reference`, or an address in the text of a footnote reference. */
type WithoutRange = 'reference' | 'footnote reference';

/** What a check compared: the ranges of each construct, and the nodes without one. */
type Counts = Map<Construct | WithoutRange, number>;

/** Whether `inner` lies in `outer`. */
const isInside = (inner: Range, outer: Range | undefined): boolean => outer !== undefined &&
  outer.start.offset <= inner.start.offset && inner.end.offset <= outer.end.offset;

/** The `url` that an autolink has for the `address` in the source, in angle brackets or bare (GFM §6.9). */
function autolinkUrl(address: string): string {
  if (address.startsWith('www.')) return `http://${address}`;
  // Any other address with a scheme is kept as it stands.
  if (/^[a-z][a-z0-9.+-]*:/i.test(address) && !/^(?:mailto|xmpp):/.test(address)) return address;
  const decoded = unescapeString(address);
  return /^(?:mailto|xmpp):/.test(decoded) ? decoded : `mailto:${decoded}`;
}

/** Check the ranges of the fields of every node of `source`, and count what it compares. */
function checkSource(source: string, id: string, counts: Counts): void {
  const result = parse(source);
  assert.ok(result.status === 'ok', id);
  const { document, annotations } = result;
  const count = (what: Construct | WithoutRange) => counts.set(what, (counts.get(what) ?? 0) + 1);
  const textOf = ({ start, end }: Range) => source.slice(start.offset, end.offset);
  const compare = (construct: Construct, range: Range | undefined, inCell: boolean, decode: (text: string) => string, value: string) => {
    assert.ok(range !== undefined, `${id}: no range for ${JSON.stringify(value)}`);
    const text = textOf(range);
    assert.ok(!/[\r\n]/.test(text), `${id}: a value over several lines`);
    assert.equal(decode(inCell ? text.replaceAll('\\|', '|') : text), value, `${id}: ${construct}`);
    count(construct);
  };
  const stack: { node: Node; inCell: boolean }[] = [{ node: document, inCell: false }];
  while (stack.length > 0) {
    const { node, inCell } = stack.pop()!;
    for (const child of childrenOf(node)) stack.push({ node: child, inCell: inCell || node.type === 'tableCell' });
    const range = annotations.forUrl(node);
    if (!('url' in node)) {
      assert.equal(range, undefined, `${id}: ${node.type}`);
    } else if ('reference' in node && node.reference !== undefined) {
      assert.equal(range, undefined, `${id}: a reference`);
      count('reference');
    } else if (/^!?\[\^.*\]$/.test(textOf(annotations.forNode(node)!))) {
      // The nodes made of the text of a footnote reference span the whole reference (§7.3).
      assert.equal(range, undefined, `${id}: an address in a footnote reference`);
      count('footnote reference');
    } else if (range !== undefined && childrenOf(node).some((child) => isInside(range, annotations.forNode(child)))) {
      // The text of an autolink is its address.
      compare('autolink', range, inCell, autolinkUrl, node.url);
    } else {
      compare(node.type === 'definition' ? 'definition' : 'parentheses', range, inCell, unescapeString, node.url);
    }
    if (!('attrs' in node) || node.attrs === undefined) continue;
    for (const [name, value] of Object.entries(node.attrs)) {
      const attribute = annotations.forAttribute(node, name);
      if (node.type === 'container') {
        compare('brace group', attribute, inCell, (text) => text.replace(/\\(["\\])/g, '$1'), value);
      } else {
        compare('tag', attribute, inCell, decodeReferences, value);
      }
    }
  }
}

/** The least that a set compares, with LF and CR LF together. */
const least: Readonly<Record<RecordingSet, readonly (readonly [Construct | WithoutRange, number])[]>> = {
  'spec-examples': [['parentheses', 50], ['definition', 40], ['autolink', 30], ['tag', 20], ['brace group', 4], ['reference', 10],
    ['footnote reference', 2]],
  'corpus-realistic': [['parentheses', 100], ['tag', 20]],
  'commonmark-0.31.2': [['parentheses', 100], ['definition', 100], ['autolink', 40], ['reference', 100]],
  'gfm-spec': [['parentheses', 100], ['definition', 100], ['autolink', 80], ['reference', 100]],
  'gfm-extensions': [['autolink', 50]],
  'gfm-regression': [['parentheses', 4]],
};

for (const set of recordingSets) {
  test(`${set}: every destination and every attribute has the range of what gives its value`, () => {
    const counts: Counts = new Map();
    for (const { id, bytes } of recordedInputs(set)) {
      const source = new TextDecoder().decode(bytes);
      const lines = source.replace(/\r\n?/g, '\n');
      for (const each of [source, lines.replaceAll('\n', '\r\n')]) checkSource(each, id, counts);
    }
    for (const [what, count] of least[set]) assert.ok((counts.get(what) ?? 0) >= count, `${what}: ${counts.get(what)}`);
  });
}
