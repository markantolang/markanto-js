/**
 * The row of an inline content: its nodes as the tokens that stand side by side in the written text. What a token
 * writes is fixed, but for the delimiters of the constructs of spec §6.2 rule 3, the texts beside them (§6.4 rule 5),
 * and the links that may stand bare (§6.2 rule 5): these are the choices of the row, in the order of the document.
 */

import type { Image, Inline, Link, Reference } from '../ast.ts';
import { normalizeLabel } from '../reader/common.ts';
import { reAutolink, reEmailAutolink } from '../reader/inlines.ts';
import {
  codeSpan,
  destinationAndTitle,
  isSpaceOrTab,
  metadataOpener,
  raisedOrLowered,
} from './strings.ts';

export interface TextToken {
  readonly kind: 'text';
  readonly value: string;
  /** In the children of a link or in an image's `alt`, where §6.3 escapes every bracket. */
  readonly bracketed: boolean;
  /** Whether its first and its last character are written as references wherever its neighbours stand (§6.4 1, 2). */
  refersFirst: boolean;
  refersLast: boolean;
}

/** What reads the same wherever it stands: atoms, line endings, and the brackets and tags around children. */
export interface FixedToken {
  readonly kind: 'fixed';
  readonly source: string;
  /** The reference that ends with it, if text after that could belong to it. */
  readonly reference?: OpenReference;
}

/** A shortcut or a footnote reference, which a `(`, a `[` or a `:` directly after it would change (§6.3). */
export interface OpenReference {
  readonly type: 'link' | 'image' | 'footnote';
  /** The token that begins it. */
  readonly from: number;
}

/** An inline formula, whose form depends on the character after it (§4.4). */
export interface FormulaToken {
  readonly kind: 'formula';
  readonly value: string;
}

export type WrapperType = 'emphasis' | 'strong' | 'strikethrough' | 'mark' | 'insert';

/** A construct of §6.2 rule 3: its two delimiters stand around the tokens of its children. */
export interface Wrapper {
  readonly kind: 'wrapper';
  readonly type: WrapperType;
  /** Its place among the choices of the row. */
  readonly order: number;
  /** The tokens of its delimiters. */
  readonly open: number;
  close: number;
  /** The wrapper around it, unless a bracket stands between the two: delimiters pair within one bracket. */
  readonly outer: Wrapper | null;
}

export interface DelimiterToken {
  readonly kind: 'delimiter';
  readonly wrapper: Wrapper;
  readonly closes: boolean;
}

/** How the reader finds a bare link: at its `www.`, at the `:` of its scheme, or at the `@` of an e-mail address. */
export type BareForm = 'www' | 'scheme' | 'email';

/** A link that may stand bare. */
export interface LinkToken {
  readonly kind: 'link';
  readonly node: Link;
  readonly text: string;
  readonly form: BareForm;
  readonly order: number;
  /** Its place among the tokens. */
  readonly index: number;
  /** Its number among the links of the row that could stand bare. */
  readonly candidate: number;
}

export type Token = TextToken | FixedToken | FormulaToken | DelimiterToken | LinkToken;

export type Choice = Wrapper | LinkToken;

export interface Row {
  readonly tokens: readonly Token[];
  readonly choices: readonly Choice[];
}

/** The definitions that bind (§3.4), by their key. */
export type Definitions = ReadonlyMap<string, { readonly url: string; readonly title?: string }>;

/** The text of a link that names its own target, when it has neither a title nor a `reference`. */
function autolinkText({ title, reference, children }: Link): string | null {
  const [only] = children;
  if (reference !== undefined || (title ?? '') !== '' || children.length !== 1 || only!.type !== 'text') return null;
  return only!.value;
}

/** §6.2 rule 5: the form in which a link could stand bare, by its text alone. */
function bareFormOf(link: Link): BareForm | null {
  const text = autolinkText(link);
  if (text === null) return null;
  if (link.url === text) {
    if (/^(?:https?|ftp):\/\//i.test(text)) return 'scheme';
    return /^(?:mailto|xmpp):/.test(text) ? 'email' : null;
  }
  if (link.url === 'http://' + text && text.startsWith('www.')) return 'www';
  return link.url === 'mailto:' + text ? 'email' : null;
}

function matchesInFull(re: RegExp, text: string): boolean {
  re.lastIndex = 0;
  return re.exec(text)?.[0] === text;
}

/** §6.2 rule 5: the link between `<` and `>`, where that reads as the same link (CommonMark §6.5). */
export function angleAutolink(link: Link): string | null {
  const text = autolinkText(link);
  if (text === null) return null;
  const written = `<${text}>`;
  const isRead = link.url === text ? matchesInFull(reAutolink, written)
    : link.url === 'mailto:' + text && matchesInFull(reEmailAutolink, written);
  return isRead ? written : null;
}

/** The `reference` of a link or image whose definition gives its URL and title (§6.2 rule 6); otherwise null. */
function boundReference({ url, title, reference }: Link | Image, definitions: Definitions): Reference | null {
  if (reference === undefined) return null;
  const definition = definitions.get(normalizeLabel(reference.label));
  const isBound = definition !== undefined && definition.url === url && (definition.title ?? '') === (title ?? '');
  return isBound ? reference : null;
}

/** What follows the children of a link, or the `alt` of an image. */
export function bracketTail({ url, title }: Link | Image, reference: Reference | null): string {
  return reference === null ? `](${destinationAndTitle(url, title, ')')})` : `][${reference.label}]`;
}

/** A list of nodes that the row is being built from. */
interface Frame {
  readonly nodes: readonly Inline[];
  index: number;
  readonly outer: Wrapper | null;
  readonly bracketed: boolean;
  readonly inLink: boolean;
  /** The token after the nodes, if they stand in a node. */
  readonly end: Token | null;
}

function fixed(source: string): FixedToken {
  return { kind: 'fixed', source };
}

/** The row of `nodes`; `notBare` are the candidates that were found not to read back bare (§6.2 rule 5). */
export function rowOf(nodes: readonly Inline[], definitions: Definitions, notBare: ReadonlySet<number>): Row {
  const tokens: Token[] = [];
  const choices: Choice[] = [];
  let candidates = 0;
  const stack: Frame[] = [{ nodes, index: 0, outer: null, bracketed: false, inLink: false, end: null }];
  const put = (source: string): void => {
    tokens.push(fixed(source));
  };
  const text = (value: string, bracketed: boolean): TextToken =>
    ({ kind: 'text', value, bracketed, refersFirst: false, refersLast: false });
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    const node = frame.nodes[frame.index];
    if (node === undefined) {
      if (frame.end !== null) {
        if (frame.end.kind === 'delimiter') frame.end.wrapper.close = tokens.length;
        tokens.push(frame.end);
      }
      stack.pop();
      continue;
    }
    frame.index += 1;
    const { outer, bracketed, inLink } = frame;
    switch (node.type) {
      case 'text':
        tokens.push(text(node.value, bracketed));
        break;
      case 'softBreak':
        put('\n');
        break;
      case 'hardBreak':
        put('\\\n');
        break;
      case 'codeSpan':
        put(codeSpan(node.value));
        break;
      case 'superscript':
        put(raisedOrLowered(node.value, '^'));
        break;
      case 'subscript':
        put(raisedOrLowered(node.value, '~'));
        break;
      case 'inlineMath':
        tokens.push({ kind: 'formula', value: node.value });
        break;
      case 'htmlInline':
        put(node.value);
        break;
      case 'footnoteReference': {
        const reference: OpenReference = { type: 'footnote', from: tokens.length };
        tokens.push(fixed('[^'), text(node.label, bracketed), { kind: 'fixed', source: ']', reference });
        break;
      }
      case 'metadataSpan':
        put(metadataOpener(node));
        stack.push({ nodes: node.children, index: 0, outer, bracketed, inLink, end: fixed('</m>') });
        break;
      case 'emphasis':
      case 'strong':
      case 'strikethrough':
      case 'mark':
      case 'insert': {
        const wrapper: Wrapper =
          { kind: 'wrapper', type: node.type, order: choices.length, open: tokens.length, close: -1, outer };
        choices.push(wrapper);
        tokens.push({ kind: 'delimiter', wrapper, closes: false });
        const end: Token = { kind: 'delimiter', wrapper, closes: true };
        stack.push({ nodes: node.children, index: 0, outer: wrapper, bracketed, inLink, end });
        break;
      }
      case 'link':
      case 'image': {
        const reference = boundReference(node, definitions);
        const bang = node.type === 'image' ? '!' : '';
        // The label of a shortcut or collapsed reference is its text as written (§3.4).
        if (reference?.kind === 'collapsed') {
          put(`${bang}[${reference.label}][]`);
          break;
        }
        if (reference?.kind === 'shortcut') {
          const source = `${bang}[${reference.label}]`;
          tokens.push({ kind: 'fixed', source, reference: { type: node.type, from: tokens.length } });
          break;
        }
        if (node.type === 'link') {
          const form = inLink ? null : bareFormOf(node);
          // Inside brackets only the e-mail addresses that postprocessing finds stand bare (§1.5 step 1).
          if (form !== null && (form === 'email' || !bracketed)) {
            const candidate = candidates;
            candidates += 1;
            if (!notBare.has(candidate)) {
              const places = { order: choices.length, index: tokens.length, candidate };
              const link: LinkToken = { kind: 'link', node, text: autolinkText(node)!, form, ...places };
              choices.push(link);
              tokens.push(link);
              break;
            }
          }
          const angle = angleAutolink(node);
          if (angle !== null) {
            put(angle);
            break;
          }
        }
        put(bang + '[');
        stack.push({
          nodes: node.type === 'image' ? node.alt : node.children,
          index: 0,
          outer: null,
          bracketed: true,
          inLink: inLink || node.type === 'link',
          end: fixed(bracketTail(node, reference)),
        });
        break;
      }
    }
  }
  referLineEdges(tokens);
  return { tokens, choices };
}

function endsLine(token: Token | undefined): boolean {
  return token === undefined || (token.kind === 'fixed' && token.source === '\n');
}

function startsLine(token: Token | undefined): boolean {
  return token === undefined || (token.kind === 'fixed' && token.source.endsWith('\n'));
}

/** §6.4 rule 1: a space or tab at the start of a line of text, or at its end before a line ending. */
function referLineEdges(tokens: readonly Token[]): void {
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'text') continue;
    token.refersFirst = startsLine(tokens[index - 1]) && isSpaceOrTab(token.value.charCodeAt(0));
    token.refersLast = endsLine(tokens[index + 1]) && isSpaceOrTab(token.value.charCodeAt(token.value.length - 1));
  }
}
