// The paragraph finalisations of `extensions.ts` run on each paragraph once the block phase has closed every block.
import assert from 'node:assert/strict';
import test from 'node:test';

import { type BlockNode, BlockParser } from '../../src/reader/blocks.ts';
import { syntax } from '../../src/reader/extensions.ts';
import { Reading } from '../../src/reader/reading.ts';
import { limitsOf } from '../../src/shared/resource.ts';
import { decodeSource } from '../../src/source/decode.ts';

test('the paragraph finalisations visit the paragraphs in document order', () => {
  const visited: string[] = [];
  const recordOrder = (_parser: BlockParser, paragraph: BlockNode): BlockNode[] => {
    visited.push(paragraph.content.slice(paragraph.contentStart).trim());
    return [];
  };
  // Paragraphs before, between and after containers, and in containers nested in a container's later child.
  const source = 'a\n\n> b\n>\n> - c\n>\n>   d\n\ne\n\n- f\n- g\n\nh\n';
  const finalisations = [...syntax.paragraphFinalisations, recordOrder];
  new BlockParser({ ...syntax, paragraphFinalisations: finalisations }, new Reading(decodeSource(source).text, limitsOf()))
    .parse();
  assert.deepEqual(visited, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
});
