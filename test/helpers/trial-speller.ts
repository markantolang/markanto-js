/**
 * The canonical spelling of a small paragraph by its definition (spec §6.2 rule 3, §6.4 rule 5): every way to write its
 * constructs, in the order of the specification, is given to the reader, and the first that reads back is canonical.
 * This needs a reading for each candidate, so that it fits small paragraphs only; the writer decides without one
 * (`src/writer/delimiters.ts`), and shares nothing with this helper.
 *
 * The texts of a candidate are written with each of their delimiter characters escaped: whether an escape is needed is
 * no question of the spelling, since a backslash and the character it escapes are both punctuation.
 */

import { isDeepStrictEqual } from 'node:util';

import type { Document, Inline } from '../../src/ast.ts';
import { parse } from '../../src/index.ts';

export type Wrapper = 'emphasis' | 'strong' | 'strikethrough' | 'mark' | 'insert';

/** One construct's spelling: its delimiter, and how far the references at its opener and at its closer reach. */
export interface TrialSpelling {
  readonly delimiter: string;
  readonly opener: number;
  readonly closer: number;
}

const plainDelimiters: Readonly<Record<Wrapper, readonly string[]>> = {
  emphasis: ['*', '_'],
  strong: ['**', '__'],
  strikethrough: ['~~'],
  mark: ['=='],
  insert: ['++'],
};

/** What stands in the paragraph: a character of a text, a line ending, or one side of a construct. */
type Part =
  | { readonly kind: 'character'; readonly character: string }
  | { readonly kind: 'lineEnding' }
  | { readonly kind: 'side'; readonly construct: number; readonly isOpener: boolean };

/** The parts of a paragraph, and the types of its constructs in the order in which they open. */
interface Paragraph {
  readonly parts: readonly Part[];
  readonly constructs: readonly Wrapper[];
}

function partsOf(nodes: readonly Inline[]): Paragraph {
  const parts: Part[] = [];
  const constructs: Wrapper[] = [];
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
          const construct = constructs.length;
          constructs.push(node.type);
          parts.push({ kind: 'side', construct, isOpener: true });
          visit(node.children);
          parts.push({ kind: 'side', construct, isOpener: false });
          break;
        }
        default:
          throw new Error(`the trial speller writes no ${node.type}`);
      }
    }
  };
  visit(nodes);
  return { parts, constructs };
}

function isWhitespace(character: string): boolean {
  return /^[\t\n\f\r\p{Zs}]$/u.test(character);
}

function reference(character: string): string {
  return `&#x${character.codePointAt(0)!.toString(16).toUpperCase()};`;
}

/** The text of a paragraph with one spelling for each construct. */
function spell({ parts }: Paragraph, spellings: readonly TrialSpelling[]): string {
  // §6.4 rule 5: 1. whitespace directly inside a delimiter; 2. the character directly outside it.
  const referred = new Set<number>();
  for (const [index, part] of parts.entries()) {
    if (part.kind !== 'side') continue;
    const { opener, closer } = spellings[part.construct]!;
    const reach = part.isOpener ? opener : closer;
    const inside = part.isOpener ? index + 1 : index - 1;
    const outside = part.isOpener ? index - 1 : index + 1;
    const within = parts[inside];
    if (reach >= 1 && within?.kind === 'character' && isWhitespace(within.character)) referred.add(inside);
    if (reach >= 2) referred.add(outside);
  }
  return parts.map((part, index) => {
    if (part.kind === 'lineEnding') return '\n';
    if (part.kind === 'side') return spellings[part.construct]!.delimiter;
    const { character } = part;
    if (referred.has(index) && character !== '\n') return reference(character);
    // §6.4 rule 1: a space at the start or the end of a line of text.
    const isEdge = [parts[index - 1], parts[index + 1]].some((beside) => beside === undefined || beside.kind === 'lineEnding');
    if ((character === ' ' || character === '\t') && isEdge) return reference(character);
    return '*_~=+'.includes(character) ? '\\' + character : character;
  }).join('');
}

/** §6.2 rule 3: `*` before `_`, both without references before both with them; an opener's reach before a closer's. */
function spellingsOf(type: Wrapper): TrialSpelling[] {
  const plain = plainDelimiters[type].map((delimiter) => ({ delimiter, opener: 0, closer: 0 }));
  const referring = plainDelimiters[type].flatMap((delimiter) =>
    [0, 1, 2].flatMap((opener) => [0, 1, 2].map((closer) => ({ delimiter, opener, closer }))));
  return [...plain, ...referring.filter(({ opener, closer }) => opener + closer > 0)];
}

/**
 * The first spelling of the constructs of `children` that reads back, in the order in which they open, or null when
 * there is none. An outer construct opens before the ones inside it and an earlier one before a later, so that the
 * first construct changes slowest.
 */
export function firstSpelling(children: readonly Inline[]): TrialSpelling[] | null {
  const paragraph = partsOf(children);
  const document: Document = { type: 'document', children: [{ type: 'paragraph', children: [...children] }] };
  const candidates = paragraph.constructs.map(spellingsOf);
  const tried = new Set<string>();
  const chosen = candidates.map(() => 0);
  for (;;) {
    const spellings = chosen.map((index, construct) => candidates[construct]![index]!);
    const source = spell(paragraph, spellings);
    // A spelling whose references stand where another's do writes the same text.
    if (!tried.has(source)) {
      tried.add(source);
      const reading = parse(source);
      if (reading.status === 'ok' && isDeepStrictEqual(reading.document, document)) return spellings;
    }
    let last = chosen.length - 1;
    while (last >= 0 && chosen[last] === candidates[last]!.length - 1) last -= 1;
    if (last < 0) return null;
    chosen[last]! += 1;
    chosen.fill(0, last + 1);
  }
}

/** The text of `children` with `spellings`, each delimiter character of a text escaped. */
export function spelled(children: readonly Inline[], spellings: readonly TrialSpelling[]): string {
  return spell(partsOf(children), spellings);
}
