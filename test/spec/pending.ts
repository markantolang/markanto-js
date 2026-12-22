/**
 * The closed set of pending checks of the specification's examples (decision 4): each tree or warnings check this
 * build does not reach, with the build that reaches it and the section it waits for. Every one of them is an example
 * whose source holds one of Markanto's own inlines or resources (chapters 4 and 5), which a later build reads; this
 * build reads the own blocks of chapter 3. The outcome check of every example waits for the writer (`outcomePending`
 * in test/helpers/run-examples.ts) and stands in no entry.
 *
 * A pending check that passes fails the gate until its entry goes, and so does an entry for an unknown example.
 */

import type { PendingChecks } from '../helpers/run-examples.ts';

export const pendingChecks: Readonly<Record<string, PendingChecks>> = {
  'strikethrough.subscript-inside': { tree: { build: 'own', section: '4.3' } },
  'strikethrough.text-tildes': { tree: { build: 'own', section: '4.1' } },
  'highlight.basic': { tree: { build: 'own', section: '4.2' } },
  'highlight.soft-break': { tree: { build: 'own', section: '4.2' } },
  'insertion.basic': { tree: { build: 'own', section: '4.2' } },
  'subscript.basic': { tree: { build: 'own', section: '4.3' } },
  'subscript.space': { tree: { build: 'own', section: '4.3' } },
  'superscript.basic': { tree: { build: 'own', section: '4.3' } },
  'superscript.escaped-space': { tree: { build: 'own', section: '4.3' } },
  'superscript.literal': { tree: { build: 'own', section: '4.3' } },
  'inline-math.code': { tree: { build: 'own', section: '4.4' } },
  'inline-math.digit-after': { tree: { build: 'own', section: '4.4' } },
  'inline-math.dollars': { tree: { build: 'own', section: '4.4' } },
  'inline-math.escaped-dollar': { tree: { build: 'own', section: '4.4' } },
  'cjk.ambiguous-punctuation': { tree: { build: 'own', section: '4.5' } },
  'cjk.chinese-strong': { tree: { build: 'own', section: '4.5' } },
  'cjk.korean-strong': { tree: { build: 'own', section: '4.5' } },
  'cjk.strikethrough': { tree: { build: 'own', section: '4.5' } },
  'cjk.variation-selector': { tree: { build: 'own', section: '4.5' } },
  'link.autolink-inside': { tree: { build: 'own', section: '4.6' } },
  'image-block.alone': { tree: { build: 'own', section: '5.1' } },
  'image-block.caption': { tree: { build: 'own', section: '5.1' } },
  'image-block.caption-id': { tree: { build: 'own', section: '5.1' } },
  'image-block.caption-soft-break': { tree: { build: 'own', section: '5.1' } },
  'image-block.id': { tree: { build: 'own', section: '5.1' } },
  'metadata.as-written': { tree: { build: 'own', section: '5.2' } },
  'metadata.crossing': { warnings: { build: 'own', section: '5.2' } },
  'metadata.lines': { tree: { build: 'own', section: '5.2' } },
  'metadata.malformed': { warnings: { build: 'own', section: '5.2' } },
  'metadata.nested': { tree: { build: 'own', section: '5.2' } },
  'metadata.reference': { tree: { build: 'own', section: '5.2' } },
  'metadata.single-quotes': { tree: { build: 'own', section: '5.2' } },
  'metadata.span': { tree: { build: 'own', section: '5.2' } },
  'metadata.unpaired': { warnings: { build: 'own', section: '5.2' } },
  'metadata.warns-once': { tree: { build: 'own', section: '5.2' }, warnings: { build: 'own', section: '5.2' } },
  'resource.caption': { tree: { build: 'own', section: '5.3' } },
  'resource.download-block': { tree: { build: 'own', section: '5.3' } },
  'resource.download-inline': { tree: { build: 'own', section: '5.3' } },
  'resource.image': { tree: { build: 'own', section: '5.3' } },
  'resource.inline-video': { warnings: { build: 'own', section: '5.3' } },
  'resource.no-link': { warnings: { build: 'own', section: '5.3' } },
  'resource.preview-on-image': { warnings: { build: 'own', section: '5.3' } },
  'resource.video': { tree: { build: 'own', section: '5.3' } },
};
