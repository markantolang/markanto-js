// Five postprocessing steps walk the tree only when a cue says that the reading made what they may change. The block
// phase notes a fenced code block whose info string starts with `math` (math blocks, §3.7), a paragraph in a block quote
// that starts with `--` (attributions, §3.6) and a paragraph that starts with `![` or `<m` (image and resource blocks,
// §5.1, §5.3); the inline phase notes an angle autolink read while a `[` waits for its `]` (links in links, §4.6) and a
// tag that starts with `<m` or `</m` (metadata spans, §5.2). Without its cue a step returns at once, which only the work
// shows, so these tests read each cue and drive its step with the cue cleared. The step for e-mail links (§1.5 step 1)
// asks the source itself; that it ran shows in the texts that it joins.
import assert from 'node:assert/strict';
import test from 'node:test';

import { BlockParser } from '../../src/reader/blocks.ts';
import { type Postprocess, syntax } from '../../src/reader/extensions.ts';
import { emailAutolinks } from '../../src/reader/gfm/autolink.ts';
import { attributions } from '../../src/reader/own/attribution.ts';
import { linksInLinks } from '../../src/reader/own/links-in-links.ts';
import { mathBlocks } from '../../src/reader/own/math-blocks.ts';
import { metadataSpans } from '../../src/reader/own/metadata-spans.ts';
import { resourceBlocks } from '../../src/reader/own/resource-blocks.ts';
import { Reading } from '../../src/reader/reading.ts';
import { limitsOf } from '../../src/shared/resource.ts';
import { decodeSource } from '../../src/source/decode.ts';
import { nodesOf } from '../helpers/children.ts';

function blocksOf(source: string) {
  const reading = new Reading(decodeSource(source).text, limitsOf());
  const document = new BlockParser(syntax, reading).parse();
  return { reading, document };
}

test('a reading notes no cue in a document without them', () => {
  const { reading } = blocksOf('Plain <b>*a*</b> [b](c) <https:d>.\n\n> quote\n>\n> - item ![e](f)\n\n```js\nx\n```\n');
  assert.equal(reading.mathInfo, false);
  assert.equal(reading.creditStart, false);
  assert.equal(reading.resourceStart, false);
  assert.equal(reading.autolinkInBrackets, false);
  assert.equal(reading.metadataTag, false);
});

test('math blocks: the step changes the tree only when the block phase noted the cue', () => {
  const noted = blocksOf('```math\nx\n```\n');
  assert.equal(noted.reading.mathInfo, true);
  mathBlocks(noted.document, noted.reading);
  assert.equal(noted.document.children[0]!.type, 'mathBlock');

  const cleared = blocksOf('```math\nx\n```\n');
  cleared.reading.mathInfo = false;
  mathBlocks(cleared.document, cleared.reading);
  assert.equal(cleared.document.children[0]!.type, 'codeBlock');
});

test('attributions: the step changes the tree only when the block phase noted the cue', () => {
  // The credit follows link reference definitions, which the paragraph gives up before the cue is read.
  const source = '> q\n>\n> [a]: /u\n> -- A\n';
  const noted = blocksOf(source);
  assert.equal(noted.reading.creditStart, true);
  attributions(noted.document, noted.reading);
  const quote = noted.document.children[0]!;
  assert.ok(quote.type === 'blockQuote' && quote.attribution !== undefined);

  const cleared = blocksOf(source);
  cleared.reading.creditStart = false;
  attributions(cleared.document, cleared.reading);
  const plain = cleared.document.children[0]!;
  assert.ok(plain.type === 'blockQuote' && plain.attribution === undefined);
});

type Cue = 'autolinkInBrackets' | 'metadataTag' | 'resourceStart';

/** The tree of `source` after the postprocessing steps up to `last`, once as read and once with `cue` cleared. */
function readings(source: string, last: Postprocess, cue: Cue) {
  const read = (cleared: boolean) => {
    const { reading, document } = blocksOf(source);
    assert.equal(reading[cue], true, JSON.stringify(source));
    if (cleared) reading[cue] = false;
    for (const step of syntax.postprocessing.slice(0, syntax.postprocessing.indexOf(last) + 1)) step(document, reading);
    return nodesOf(document).map(({ type }) => type).slice(1).join(' ');
  };
  return { noted: read(false), cleared: read(true) };
}

test('links in links: the step changes the tree only when the inline phase noted the cue', () => {
  assert.deepEqual(readings('[a <https:b>](c)', linksInLinks, 'autolinkInBrackets'), {
    noted: 'paragraph link text text', cleared: 'paragraph link text link text',
  });
});

test('metadata spans: the step changes the tree only when the inline phase noted the cue', () => {
  assert.deepEqual(readings('a <m lang=b>c</m>', metadataSpans, 'metadataTag'), {
    noted: 'paragraph text metadataSpan text', cleared: 'paragraph text htmlInline text htmlInline',
  });
  // A closer alone warns.
  assert.equal(blocksOf('a</m>').reading.metadataTag, true);
});

test('resource blocks: the step changes the tree only when the block phase noted the cue', () => {
  // The image follows link reference definitions and a task list item marker, which the paragraph gives up first.
  assert.deepEqual(readings('- [x] ![a](b)', resourceBlocks, 'resourceStart'), {
    noted: 'list listItem imageBlock text', cleared: 'list listItem paragraph image text',
  });
  assert.deepEqual(readings('[r]: /u\n  ![a](b)', resourceBlocks, 'resourceStart'), {
    noted: 'definition imageBlock text', cleared: 'definition paragraph image text',
  });
  assert.deepEqual(readings('<m video>[a](b)</m>', resourceBlocks, 'resourceStart'), {
    noted: 'videoBlock text', cleared: 'paragraph metadataSpan link text',
  });
});

test('e-mail links: the step runs only for a source with an `@` or an `&`', () => {
  const textsAfterStep = (source: string) => {
    const { reading, document } = blocksOf(source);
    emailAutolinks(document, reading);
    return nodesOf(document).flatMap((node) => (node.type === 'text' ? [node.value] : []));
  };
  assert.deepEqual(textsAfterStep('[a]'), ['[', 'a', ']']);
  assert.deepEqual(textsAfterStep('[a] @'), ['[a] @']);
  assert.deepEqual(textsAfterStep('[a] &amp;'), ['[a] &']);
});
