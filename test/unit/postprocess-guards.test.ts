// Two postprocessing steps walk the tree only when the block phase saw a block they may change: a fenced code block
// whose info string starts with `math` (math blocks, §3.7), a paragraph in a block quote that starts with `--`
// (attributions, §3.6). Without that cue the step returns at once, which only the work shows, so these tests read the
// cue and drive each step with it cleared.
import assert from 'node:assert/strict';
import test from 'node:test';

import { BlockParser } from '../../src/reader/blocks.ts';
import { syntax } from '../../src/reader/extensions.ts';
import { attributions } from '../../src/reader/own/attribution.ts';
import { mathBlocks } from '../../src/reader/own/math-blocks.ts';
import { Reading } from '../../src/reader/reading.ts';
import { limitsOf } from '../../src/shared/resource.ts';
import { decodeSource } from '../../src/source/decode.ts';

function blocksOf(source: string) {
  const reading = new Reading(decodeSource(source).text, limitsOf());
  const document = new BlockParser(syntax, reading).parse();
  return { reading, document };
}

test('the block phase notes neither cue in a document without them', () => {
  const { reading } = blocksOf('Plain.\n\n> quote\n>\n> - item\n\n```js\nx\n```\n');
  assert.equal(reading.mathInfo, false);
  assert.equal(reading.creditStart, false);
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
