// Links in links (spec §4.6).
//
// An angle autolink leaves the brackets before it active, as in commonmark.js 0.31.2, so that a link that closes later
// holds it; and an e-mail address after it in that link becomes a link too (`gfm/autolink.ts`). Both go, and a link
// keeps its own target. Nothing warns.

import type { Inline } from '../../ast.ts';
import type { Postprocess } from '../extensions.ts';
import { inlineContents, inlinesIn } from '../walk.ts';

/** Spec §1.5 step 2: replace each link that another link holds, at any depth, by its children. */
export const linksInLinks: Postprocess = (document, reading) => {
  if (!reading.autolinkInBrackets) return;
  const pending = inlineContents(document).map((nodes) => ({ nodes, inLink: false }));
  while (pending.length > 0) {
    const { nodes, inLink } = pending.pop()!;
    const kept: Inline[] = [];
    for (const node of nodes) {
      if (inLink && node.type === 'link') {
        // An autolink, whose one child is a text.
        reading.spans.delete(node);
        reading.urlSpans.delete(node);
        for (const child of node.children) kept.push(child);
        continue;
      }
      kept.push(node);
      const inner = inlinesIn(node);
      if (inner !== undefined) pending.push({ nodes: inner, inLink: inLink || node.type === 'link' });
    }
    nodes.length = 0;
    for (const node of kept) nodes.push(node);
  }
};
