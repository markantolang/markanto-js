// Math blocks (spec §3.7).
//
// A fenced code block whose info string's first word is exactly `math` is a math block: the same value and id, and
// the rest of the info string as its `info`. A code block that stays a code block warns nothing.

import type { MathBlock } from '../../ast.ts';
import type { Postprocess } from '../extensions.ts';
import { blockLists } from '../walk.ts';

const C_TAB = 9;
const C_SPACE = 32;

function isSpaceOrTab(code: number): boolean {
  return code === C_SPACE || code === C_TAB;
}

/** Spec §1.5 step 5: turn each code block whose info string starts with the word `math` into a math block. */
export const mathBlocks: Postprocess = (document, reading) => {
  if (!reading.mathInfo) return;
  for (const blocks of blockLists(document)) {
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index]!;
      // 1. An indented code block has no info string (CommonMark §4.4), so step 2 stops it, as it stops a fenced one
      // without an info string.
      if (block.type !== 'codeBlock' || block.info === undefined) continue;
      // 2. The first word is the info string up to the first space or tab.
      const info = block.info;
      let wordEnd = 0;
      while (wordEnd < info.length && !isSpaceOrTab(info.charCodeAt(wordEnd))) wordEnd += 1;
      if (info.slice(0, wordEnd) !== 'math') continue;
      // 3. A math block with the same value and id, and 4. as its `info` the rest: the text after the first word and
      // the spaces or tabs after it, when it is not empty.
      let restStart = wordEnd;
      while (isSpaceOrTab(info.charCodeAt(restStart))) restStart += 1;
      const rest = info.slice(restStart);
      const math: MathBlock = {
        type: 'mathBlock',
        ...(rest === '' ? {} : { info: rest }),
        ...(block.id === undefined ? {} : { id: block.id }),
        value: block.value,
      };
      reading.countNode();
      reading.spans.set(math, reading.spans.get(block)!);
      reading.spans.delete(block);
      blocks[index] = math;
    }
  }
};
