/** The conditions 2 to 11 of spec §7.2, and what condition 1 asks beyond one field, for one node of a copied tree. */

import type { Container, Definition, Inline, MetadataSpan } from '../ast.ts';
import { reHtmlBlockClose } from '../reader/blocks.ts';
import { normalizeLabel } from '../reader/common.ts';
import { htmlTagEnd, noUnclosedHtml } from '../reader/inlines.ts';
import { alertTypes } from '../reader/own/alerts.ts';
import { isTypeCharacter } from '../reader/own/fenced-containers.ts';
import { isAttributeName } from '../reader/own/metadata-spans.ts';
import { isLetter } from '../reader/unicode.ts';
import { firstLoneSurrogate } from '../source/decode.ts';
import { htmlStartCondition } from '../writer/html-blocks.ts';
import type { Place } from './copy.ts';
import { fieldsByType, type Path } from './fields.ts';

/** Told which condition a node breaks, at the path from the node to the place. */
export type ReportCondition = (condition: number, path: Path, message: string) => void;

const MAX_START = 999_999_999;

/** What the references of a tree can name (§3.4), also when it breaks a condition itself. */
export interface Definitions {
  /** The keys of the footnote definitions. */
  readonly footnotes: ReadonlySet<string>;
  /** The definition that binds for each key: the first in document order. */
  readonly links: ReadonlyMap<string, Place>;
}

export function definitionsOf(places: readonly Place[]): Definitions {
  const footnotes = new Set<string>();
  const links = new Map<string, Place>();
  for (const place of places) {
    const { node } = place;
    if ((node.type !== 'footnoteDefinition' && node.type !== 'definition') || typeof node.label !== 'string') continue;
    const key = normalizeLabel(node.label);
    if (node.type === 'footnoteDefinition') footnotes.add(key);
    else if (!links.has(key)) links.set(key, place);
  }
  return { footnotes, links };
}

/** Report each condition that the node at `place`, whose fields are sound, breaks. */
export function checkConditions({ node, holder }: Place, definitions: Definitions, report: ReportCondition): void {
  checkTexts(node, report);
  checkReference(node, definitions, report);
  switch (node.type) {
    case 'text':
    case 'codeSpan':
    case 'superscript':
    case 'subscript':
    case 'inlineMath':
      if (node.value === '') report(2, ['value'], `the value of a \`${node.type}\` must not be empty`);
      break;
    case 'paragraph':
      if (node.children.length === 0) report(2, ['children'], 'a paragraph must hold an inline');
      break;
    case 'emphasis':
    case 'strong':
    case 'strikethrough':
    case 'mark':
    case 'insert':
      if (node.children.length === 0) report(2, ['children'], `the children of a \`${node.type}\` must not be empty`);
      break;
    case 'definitionItem':
      if (node.term.length === 0) report(2, ['term'], 'a term must hold an inline');
      if (node.children.length === 0) report(2, ['children'], 'a definition item must hold a `definitionDetails`');
      break;
    case 'codeBlock':
    case 'mathBlock':
      if (node.value !== '' && !/[\n\r]$/.test(node.value)) report(4, ['value'], 'the value must end with a line ending');
      break;
    case 'tableRow': {
      const table = holder?.node;
      if (table?.type === 'table' && holder!.hasSoundFields && node.children.length !== table.align.length) {
        report(5, [], `the row must have ${table.align.length} cells, one for each entry of \`align\``);
      }
      break;
    }
    case 'list':
      if (node.children.length === 0) report(2, ['children'], 'a list must hold a `listItem`');
      if (!node.ordered) {
        if (node.start !== undefined) report(1, ['start'], 'only an ordered list has a start');
      } else if (node.start === undefined) {
        report(6, ['start'], 'an ordered list must have a start');
      } else if (node.start < 0 || node.start > MAX_START) {
        report(6, ['start'], `must lie in 0 to ${MAX_START}`);
      }
      break;
    case 'definitionList':
      if (node.children.length === 0) report(2, ['children'], 'a definition list must hold a `definitionItem`');
      break;
    case 'footnoteReference':
      if (!definitions.footnotes.has(normalizeLabel(node.label))) {
        report(7, ['label'], 'no `footnoteDefinition` of the document has the key of this label');
      }
      break;
    case 'blockQuote':
      if (node.attribution !== undefined && node.children.length === 0) {
        report(8, ['attribution'], 'a block quote without children has no attribution');
      }
      break;
    case 'container':
      checkContainer(node, holder, report);
      break;
    case 'metadataSpan':
      checkMetadataSpan(node, report);
      break;
    case 'htmlBlock':
      if (!isHtmlBlock(node.value)) report(11, ['value'], 'must read as one HTML block, up to the line ending of its last line');
      break;
    case 'htmlInline':
      if (!canStandInText(node.value) || htmlTagEnd(node.value, 0, noUnclosedHtml()) !== node.value.length) {
        report(11, ['value'], 'must read as one HTML tag, comment, processing instruction, declaration or CDATA section');
      }
      break;
  }
}

/** Condition 3, in each field of the node that holds inlines. */
function checkTexts(node: Place['node'], report: ReportCondition): void {
  for (const [name, field] of Object.entries(fieldsByType[node.type])) {
    if (field.kind !== 'nodes' || field.role !== 'inline') continue;
    const inlines = (node as unknown as Readonly<Record<string, readonly Inline[] | undefined>>)[name] ?? [];
    for (let index = 1; index < inlines.length; index += 1) {
      if (inlines[index]!.type === 'text' && inlines[index - 1]!.type === 'text') {
        report(3, [name, index], 'a `text` must not stand next to another');
      }
    }
  }
}

/** Condition 7, for a node with a `reference`: it names a `definition` and has the target of the one that binds. */
function checkReference(node: Place['node'], { links }: Definitions, report: ReportCondition): void {
  if (!('reference' in node) || node.reference === undefined) return;
  const place = links.get(normalizeLabel(node.reference.label));
  if (place === undefined) {
    report(7, ['reference', 'label'],
      'no `definition` of the document has the key of this label: add the definition, or drop the `reference`');
    return;
  }
  // A definition whose fields are wrong has no target to compare with until they are right.
  if (!place.hasSoundFields) return;
  const { url, title = '' } = place.node as Definition;
  const advice = 'of the `definition` that the `reference` names: change the definition too, or drop the `reference`';
  if (node.url !== url) report(7, ['url'], `must be the \`url\` ${advice}`);
  if ((node.title ?? '') !== title) report(7, ['title'], `must be the \`title\` ${advice}`);
}

/** Condition 9. */
function checkContainer({ form, containerType = '', attrs }: Container, holder: Place | null, report: ReportCondition): void {
  if (form === 'alert') {
    if (!alertTypes.includes(containerType)) report(9, ['containerType'], `the type of an alert must be one of ${alertTypes.join(', ')}`);
    if (attrs !== undefined) report(9, ['attrs'], 'an alert has no attributes');
    return;
  }
  if (form === 'lined' && holder?.node.type !== 'document') report(9, [], 'a lined container must be a child of the document');
  const characters = Array.from(containerType, (character) => character.codePointAt(0)!);
  if (!characters.every(isTypeCharacter)) {
    report(9, ['containerType'], 'a type holds no whitespace, no control character and none of <>[]{}|\\`');
  } else if (form === 'lined' && !(characters.length > 0 && isLetter(characters[0]!))) {
    report(9, ['containerType'], 'the type of a lined container must begin with a letter');
  }
}

/** Condition 10, with the rules 1, 3 and 5 of a well-formed opener (§5.2). */
function checkMetadataSpan({ kind, attrs, children }: MetadataSpan, report: ReportCondition): void {
  if (kind === undefined && attrs === undefined) report(10, [], 'a metadata span must have a kind or attributes');
  const names = Object.keys(attrs ?? {});
  if (kind === undefined && attrs !== undefined && names.length === 0) report(10, ['attrs'], 'must hold an attribute');
  for (const name of names) {
    if (!isAttributeName(name)) report(10, ['attrs', name], 'must be named `lang`, `group`, `preview` or `data-…`');
    else if (name === 'preview' && (kind === undefined || kind === 'download')) {
      report(10, ['attrs', name], 'stands only beside the kind video, audio or embed');
    }
  }
  if (kind === 'download') {
    if (children.length !== 1 || children[0]!.type !== 'link') report(10, ['children'], 'a download must hold one link and nothing else');
  } else if (kind !== undefined) {
    report(10, ['kind'], `a metadata span of the kind ${kind} does not occur: it is an \`${kind}Block\``);
  }
}

/** Whether a reading can give `value` as it stands: it replaces NUL and lone surrogates, and a CR is a line ending. */
function canStandInText(value: string): boolean {
  return !/[\0\r]/.test(value) && firstLoneSurrogate(value) < 0;
}

/**
 * Condition 11: whether the lines of `value` are one HTML block (CommonMark §4.6), as the reader gives its value: the
 * conditions 1 to 5 end with the first line that has their end marker, 6 and 7 before a blank line.
 */
function isHtmlBlock(value: string): boolean {
  if (!value.endsWith('\n') || !canStandInText(value)) return false;
  const lines = value.slice(0, -1).split('\n');
  // At most 3 columns indent the first line. A tab among them reaches 1 to 4, by the place where the block stands.
  const indentation = /^ *\t? */.exec(lines[0]!)![0].length;
  const condition = indentation > 3 ? 0 : htmlStartCondition(lines[0]!.slice(indentation));
  if (condition === 0) return false;
  const close = reHtmlBlockClose[condition];
  if (close === undefined) return !lines.some((line) => /^[ \t]*$/.test(line));
  const end = lines.findIndex((line) => close.test(line));
  return end === -1 || end === lines.length - 1;
}
