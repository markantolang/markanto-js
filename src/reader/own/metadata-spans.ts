// Metadata spans (spec §5.2).
//
// The tags `<m …>` and `</m>` are read as raw HTML (CommonMark §6.6). In postprocessing, an opener and a closer among
// the same siblings pair like delimiters, over a stack, and a pair whose attributes are well-formed becomes a
// `metadataSpan` around the nodes between them. An opener with a kind also needs the content of that kind (§5.3). A tag
// that forms no span stays raw HTML and warns (fallback A).

import type { HtmlInline, Inline, MetadataSpan, ResourceKind } from '../../ast.ts';
import type { WarningCode } from '../../diagnostics.ts';
import { ATTRIBUTE_PARTS, decodeReferences } from '../common.ts';
import type { Postprocess } from '../extensions.ts';
import type { Attributes, ContentPlace, Reading, Span } from '../reading.ts';
import { blockLists, inlineLists } from '../walk.ts';
import { captionedNode } from './resource-blocks.ts';

/** One attribute of a tag, at the cursor: its name, and its value with its quotes, if it has one. */
const reAttribute = new RegExp(ATTRIBUTE_PARTS, 'y');

const reDataName = /^data-[a-z0-9_.-]+$/;

/** Definition, 3.: the name of an attribute that is no kind: `lang`, `group`, `preview` or a `data-` name. */
export function isAttributeName(name: string): boolean {
  return name === 'lang' || name === 'group' || name === 'preview' || reDataName.test(name);
}

/** What raw HTML is to the pairing: an opener, a closer, a `/>` tag named `m`, or null for any other. */
function tagOf(html: string): 'opener' | 'closer' | 'selfClosing' | null {
  const closes = html.startsWith('</m');
  if (!closes && !html.startsWith('<m')) return null;
  // The tag's name is `m` when whitespace, `/` or `>` ends it here.
  if (!' \t\n/>'.includes(html.charAt(closes ? 3 : 2))) return null;
  if (closes) return 'closer';
  return html.endsWith('/>') ? 'selfClosing' : 'opener';
}

function isKind(name: string): name is ResourceKind {
  return name === 'video' || name === 'audio' || name === 'embed' || name === 'download';
}

/**
 * A metadata span of any kind (§5.2). One of another kind than `download` stands only until the reader makes the block
 * of its kind, and where the writer or the validator takes one.
 */
export type SpanOfAnyKind = Omit<MetadataSpan, 'kind'> & { kind?: ResourceKind };

/** The kind and the other attributes of the m opener `tag`, which stands at `place`, or null when they are malformed. */
function attributesOf(tag: string, { map, offset }: ContentPlace): Attributes & { kind: ResourceKind | undefined } | null {
  let kind: ResourceKind | undefined;
  const values: Record<string, string> = {};
  const spans = new Map<string, Span>();
  reAttribute.lastIndex = '<m'.length;
  for (let match = reAttribute.exec(tag); match !== null; match = reAttribute.exec(tag)) {
    const name = match[1]!;
    const written = match[2];
    if (written === undefined) {
      // 2., 4. and 6.
      if (!isKind(name) || kind !== undefined) return null;
      kind = name;
    } else {
      // 3. and 6.
      if (!isAttributeName(name) || spans.has(name)) return null;
      // The match ends with the value. Its quotes are no part of it.
      const quote = written.startsWith('"') || written.startsWith("'") ? 1 : 0;
      const end = reAttribute.lastIndex - quote;
      const start = reAttribute.lastIndex - written.length + quote;
      values[name] = decodeReferences(tag.slice(start, end));
      // It goes up to what follows it, over the prefix of a line that begins with its closing quote.
      spans.set(name, { start: map.sourceAt(offset + start), end: map.sourceAt(offset + end) });
    }
  }
  // 1. and 5.
  if (kind === undefined && spans.size === 0) return null;
  if (spans.has('preview') && (kind === undefined || kind === 'download')) return null;
  return { kind, values, spans };
}

/**
 * Whether a pair fits `kind` (§5.3 "Definition"): the nodes between its tags, those of `nodes` from `start` on, are one
 * link, optionally followed by a caption tail; and the tags are the first and the last node of a paragraph, which a
 * `download` without a caption does not need.
 */
function fits(kind: ResourceKind, nodes: readonly Inline[], start: number, fillsParagraph: boolean): boolean {
  const content = captionedNode(nodes, start);
  if (content?.node.type !== 'link') return false;
  return fillsParagraph || (kind === 'download' && content.caption === undefined);
}

/** An m opener that waits for its closer. */
interface Opener {
  readonly node: HtmlInline;
  /** Its place among the siblings, and among the nodes that the visit keeps. */
  readonly index: number;
  readonly keptIndex: number;
}

/** The steps of the reading for one run of siblings, the nodes of a paragraph or not. */
function pairTags(nodes: Inline[], isParagraph: boolean, reading: Reading): void {
  const kept: Inline[] = [];
  const openers: Opener[] = [];
  const warn = (code: WarningCode, message: string, tag: HtmlInline) => {
    reading.warnings.push({ code, message, span: { ...reading.spans.get(tag)! } });
  };
  /** Step 2 at a closer, which `kept` does not hold yet: whether it formed a span. */
  const close = (closer: HtmlInline, index: number): boolean => {
    // 2.1.
    const opener = openers.pop();
    if (opener === undefined) {
      warn('metadata/unpaired', 'No `<m …>` before this `</m>` among its siblings waits for it.', closer);
      return false;
    }
    // 2.2. and 2.3.
    const attributes = attributesOf(opener.node.value, reading.tagPlaces.get(opener.node)!);
    if (attributes === null) {
      warn('metadata/attributes', 'The attributes of this `<m …>` make no metadata span, so its pair stays HTML.', opener.node);
      return false;
    }
    // 2.4.
    const { kind, values, spans } = attributes;
    const fillsParagraph = isParagraph && opener.index === 0 && index === nodes.length - 1;
    if (kind !== undefined && !fits(kind, kept, opener.keptIndex + 1, fillsParagraph)) {
      warn('resource/content', `This \`<m ${kind}>\` does not hold the one link of a resource, so its pair stays HTML.`,
        opener.node);
      return false;
    }
    // 2.5.
    const span: SpanOfAnyKind = {
      type: 'metadataSpan',
      ...(kind === undefined ? {} : { kind }),
      ...(spans.size === 0 ? {} : { attrs: values }),
      children: kept.slice(opener.keptIndex + 1),
    };
    const node = span as MetadataSpan;
    reading.countNode();
    reading.setSpan(node, reading.spans.get(opener.node)!.start, reading.spans.get(closer)!.end);
    reading.attributeSpans.set(node, spans);
    reading.spans.delete(opener.node);
    reading.spans.delete(closer);
    kept.length = opener.keptIndex;
    kept.push(node);
    return true;
  };
  for (const [index, node] of nodes.entries()) {
    const tag = node.type === 'htmlInline' ? tagOf(node.value) : null;
    if (tag === 'closer' && close(node as HtmlInline, index)) continue;
    // 1.
    if (tag === 'opener') openers.push({ node: node as HtmlInline, index, keptIndex: kept.length });
    if (tag === 'selfClosing') warn('metadata/unpaired', 'A `/>` tag opens no metadata span.', node as HtmlInline);
    kept.push(node);
  }
  for (const opener of openers) {
    warn('metadata/unpaired', 'No `</m>` after this `<m …>` among its siblings closes it.', opener.node);
  }
  nodes.length = 0;
  for (const node of kept) nodes.push(node);
}

/**
 * Spec §1.5 step 4: form the metadata spans of each run of siblings, each visited once. A span takes nodes of one run,
 * so that the runs inside those nodes pair apart from it.
 */
export const metadataSpans: Postprocess = (document, reading) => {
  if (!reading.metadataTag) return;
  const paragraphs = new Set<Inline[]>();
  for (const blocks of blockLists(document)) {
    for (const block of blocks) if (block.type === 'paragraph') paragraphs.add(block.children);
  }
  for (const nodes of inlineLists(document)) pairTags(nodes, paragraphs.has(nodes), reading);
};
