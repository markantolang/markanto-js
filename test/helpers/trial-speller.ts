/**
 * The canonical spelling of a small paragraph by its definition (spec §6.2 rules 3 and 5, §6.4 rule 5): every way to
 * write its constructs and links, in the order of the specification, is given to the reader, and the first that reads
 * back is canonical.
 * This needs a reading for each candidate, so that it fits small paragraphs only; the writer decides without one
 * (`src/writer/delimiters.ts`), and shares nothing with this helper.
 *
 * The texts of a candidate are written with each of their delimiter characters escaped: whether an escape is needed is
 * no question of the spelling, since a backslash and the character it escapes are both punctuation. Beside a link that
 * stands bare it is one, as the link goes on through a backslash: a paragraph with links has no such character in a
 * text here, and no `]`, which would make an escape of a `[` before it a question too.
 */

import { isDeepStrictEqual } from 'node:util';

import type { Document, Inline, Link } from '../../src/ast.ts';
import { parse } from '../../src/index.ts';
import { inlineContents, inlinesIn } from '../../src/reader/walk.ts';

export type Wrapper = 'emphasis' | 'strong' | 'strikethrough' | 'mark' | 'insert';

/** One construct's spelling: its delimiter, and how far the references at its opener and at its closer reach. */
export interface TrialSpelling {
  readonly delimiter: string;
  readonly opener: number;
  readonly closer: number;
}

/** How a link is written (§6.2 rule 5): as its text, that between `<` and `>`, or with brackets. */
export type LinkForm = 'bare' | 'angle' | 'brackets';

/** How each construct and each link of a paragraph is written, in the order in which they begin. */
export type Spellings = readonly (TrialSpelling | LinkForm)[];

const plainDelimiters: Readonly<Record<Wrapper, readonly string[]>> = {
  emphasis: ['*', '_'],
  strong: ['**', '__'],
  strikethrough: ['~~'],
  mark: ['=='],
  insert: ['++'],
};

/** What stands in the paragraph: a character of a text, a line ending, one side of a construct, or a link. */
type Part =
  | { readonly kind: 'character'; readonly character: string }
  | { readonly kind: 'lineEnding' }
  | { readonly kind: 'side'; readonly choice: number; readonly isOpener: boolean }
  | { readonly kind: 'link'; readonly choice: number; readonly url: string; readonly text: string };

/** The parts of a paragraph, and its constructs and links in the order in which they begin. */
interface Paragraph {
  readonly parts: readonly Part[];
  readonly choices: readonly (Wrapper | Link)[];
}

/** The text of a link that holds nothing else. */
function textOf({ children: [text] }: Link): string {
  if (text?.type !== 'text') throw new Error('the trial speller writes links of one text');
  return text.value;
}

function partsOf(nodes: readonly Inline[]): Paragraph {
  const parts: Part[] = [];
  const choices: (Wrapper | Link)[] = [];
  const visit = (siblings: readonly Inline[]): void => {
    for (const node of siblings) {
      switch (node.type) {
        case 'text':
          for (const character of node.value) parts.push({ kind: 'character', character });
          break;
        case 'softBreak':
          parts.push({ kind: 'lineEnding' });
          break;
        case 'emphasis':
        case 'strong':
        case 'strikethrough':
        case 'mark':
        case 'insert': {
          const choice = choices.length;
          choices.push(node.type);
          parts.push({ kind: 'side', choice, isOpener: true });
          visit(node.children);
          parts.push({ kind: 'side', choice, isOpener: false });
          break;
        }
        case 'link':
          parts.push({ kind: 'link', choice: choices.length, url: node.url, text: textOf(node) });
          choices.push(node);
          break;
        default:
          throw new Error(`the trial speller writes no ${node.type}`);
      }
    }
  };
  visit(nodes);
  return { parts, choices };
}

function isWhitespace(character: string): boolean {
  return /^[\t\n\f\r\p{Zs}]$/u.test(character);
}

function reference(character: string): string {
  return `&#x${character.codePointAt(0)!.toString(16).toUpperCase()};`;
}

/** Whether an `&` before `next` begins a character reference: one that the reader takes for a character. */
function beginsReference(next: string): boolean {
  const source = '&' + (/^#?[A-Za-z0-9]+;/.exec(next)?.[0] ?? '');
  const reading = parse(source);
  return reading.status === 'ok' && !isDeepStrictEqual(reading.document, paragraphOf([{ type: 'text', value: source }]));
}

const linkAs: Readonly<Record<LinkForm, (text: string, url: string) => string>> = {
  bare: (text) => text,
  angle: (text) => `<${text}>`,
  brackets: (text, url) => `[${text}](${url})`,
};

/** The text of a paragraph with one spelling for each construct and each link. */
function spell({ parts }: Paragraph, spellings: Spellings): string {
  // §6.4 rule 5: 1. whitespace directly inside a delimiter; 2. the character directly outside it.
  const referred = new Set<number>();
  for (const [index, part] of parts.entries()) {
    if (part.kind !== 'side') continue;
    const { opener, closer } = spellings[part.choice] as TrialSpelling;
    const reach = part.isOpener ? opener : closer;
    const inside = part.isOpener ? index + 1 : index - 1;
    const outside = part.isOpener ? index - 1 : index + 1;
    const within = parts[inside];
    if (reach >= 1 && within?.kind === 'character' && isWhitespace(within.character)) referred.add(inside);
    if (reach >= 2) referred.add(outside);
  }
  // From the end, since a `!` or `<` of a text is escaped by what follows it (§6.3).
  let written = '';
  for (const [index, part] of [...parts.entries()].reverse()) written = writePart(part, index, written) + written;
  return written;

  function writePart(part: Part, index: number, next: string): string {
    if (part.kind === 'lineEnding') return '\n';
    if (part.kind === 'side') return (spellings[part.choice] as TrialSpelling).delimiter;
    if (part.kind === 'link') return linkAs[spellings[part.choice] as LinkForm](part.text, part.url);
    const { character } = part;
    if (referred.has(index) && character !== '\n') return reference(character);
    // §6.4 rule 1: a space at the start or the end of a line of text.
    const isEdge = [parts[index - 1], parts[index + 1]].some((beside) => beside === undefined || beside.kind === 'lineEnding');
    if ((character === ' ' || character === '\t') && isEdge) return reference(character);
    const isEscaped = '*_~=+'.includes(character) || (character === '<' && /^[A-Za-z/!?]/.test(next)) ||
      (character === '!' && next.startsWith('[') && parts[index + 1]!.kind === 'link') ||
      (character === '&' && beginsReference(next));
    return isEscaped ? '\\' + character : character;
  }
}

/** §6.2 rule 3: `*` before `_`, both without references before both with them; an opener's reach before a closer's. */
function spellingsOf(type: Wrapper): TrialSpelling[] {
  const plain = plainDelimiters[type].map((delimiter) => ({ delimiter, opener: 0, closer: 0 }));
  const referring = plainDelimiters[type].flatMap((delimiter) =>
    [0, 1, 2].flatMap((opener) => [0, 1, 2].map((closer) => ({ delimiter, opener, closer }))));
  return [...plain, ...referring.filter(({ opener, closer }) => opener + closer > 0)];
}

/** The forms of a link: bare, or the one that it has where it does not stand bare. */
function formsOf(link: Link): LinkForm[] {
  const reading = parse(linkAs.angle(textOf(link), link.url));
  const isAngle = reading.status === 'ok' && isDeepStrictEqual(reading.document, paragraphOf([link]));
  return ['bare', isAngle ? 'angle' : 'brackets'];
}

function paragraphOf(children: readonly Inline[]): Document {
  return { type: 'document', children: [{ type: 'paragraph', children: [...children] }] };
}

/** The targets of the links in `nodes`, in the order of the source. */
function targetsOf(nodes: readonly Inline[]): string[] {
  return nodes.flatMap((node) => node.type === 'link' ? [node.url] : targetsOf(inlinesIn(node) ?? []));
}

/**
 * Whether each link keeps its target for a reader without the rules of §4.2: a `==` or `++` is no delimiter to it, but
 * two characters as the `%%` here, which reads as a text with those rules as well. The ones in a link are no delimiters
 * to either reader and stay.
 */
function keepsTargets(paragraph: Paragraph, spellings: Spellings, children: readonly Inline[]): boolean {
  const targets = targetsOf(children);
  if (targets.length === 0) return true;
  const withoutRules = spellings.map((spelling) =>
    typeof spelling !== 'string' && ['==', '++'].includes(spelling.delimiter) ? { ...spelling, delimiter: '%%' } : spelling);
  const reading = parse(spell(paragraph, withoutRules));
  return reading.status === 'ok' && isDeepStrictEqual(targetsOf(inlineContents(reading.document).flat()), targets);
}

/**
 * The first spelling of the constructs and the links of `children` that reads back, in the order in which they begin,
 * or null when there is none. An outer construct begins before what is inside it and an earlier one before a later, so
 * that the first of them changes slowest.
 */
export function firstSpelling(children: readonly Inline[]): Spellings | null {
  const paragraph = partsOf(children);
  const document = paragraphOf(children);
  const candidates = paragraph.choices.map((choice) => (typeof choice === 'string' ? spellingsOf(choice) : formsOf(choice)));
  const tried = new Set<string>();
  const chosen = candidates.map(() => 0);
  for (;;) {
    const spellings = chosen.map((index, choice) => candidates[choice]![index]!);
    const source = spell(paragraph, spellings);
    // A spelling whose references stand where another's do writes the same text.
    if (!tried.has(source)) {
      tried.add(source);
      const reading = parse(source);
      const readsBack = reading.status === 'ok' && isDeepStrictEqual(reading.document, document);
      if (readsBack && keepsTargets(paragraph, spellings, children)) return spellings;
    }
    let last = chosen.length - 1;
    while (last >= 0 && chosen[last] === candidates[last]!.length - 1) last -= 1;
    if (last < 0) return null;
    chosen[last]! += 1;
    chosen.fill(0, last + 1);
  }
}

/** The text of `children` with `spellings`, each delimiter character of a text escaped. */
export function spelled(children: readonly Inline[], spellings: Spellings): string {
  return spell(partsOf(children), spellings);
}
