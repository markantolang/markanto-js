/**
 * How the choices of a row are made (spec §6.2 rules 3 and 5, §6.4 rule 5): the delimiter of each construct, the texts
 * beside it that are written as character references, and whether a link stands bare.
 *
 * The choices are made in the order of the document, so that an outer construct chooses before the ones inside it and
 * an earlier one before a later, each the first of its spellings that reads back. A delimiter run is decided once every
 * token in it and beside it is: then the reader's own rules say whether it can open and close, and which runs pair. A
 * run that does not read back blames the choices it depends on, and the last of them takes its next spelling; when it
 * has none left, the blame goes on to the choice before. So the row takes the first writing, in this order, that reads
 * back, and a choice is made again only when it had a part in the fault.
 *
 * The texts of the row take no part: §6.3 escapes a run in a text that could pair, and a backslash before a character
 * of a run is punctuation as the character is. Whether a bare link ends where it should depends on those escapes: it
 * shows only in the written row, which gives the choices that do not go together (`avoid`).
 */

import { cjkFriendlyFlanking } from '../reader/own/flanking.ts';
import type { FlankingRule } from '../reader/extensions.ts';
import {
  canPair,
  commonMarkFlanking,
  type DelimiterRun,
  isOddMatch,
  scanDelims,
} from '../reader/inlines.ts';
import { isTextVariationSelector, isUnicodeWhitespace } from '../reader/unicode.ts';
import { ResourceExceeded } from '../shared/resource.ts';
import { readsBare } from './bare-links.ts';
import type { Choice, DelimiterToken, LinkToken, Row, TextToken, Token, Wrapper, WrapperType } from './row.ts';

/**
 * How much of the texts beside a delimiter is written as character references (§6.4 rule 5): nothing, the whitespace
 * directly inside it, or that and the character directly outside it.
 */
type Reach = 0 | 1 | 2;

/** One way to write a construct. */
export interface Spelling {
  readonly delimiter: string;
  readonly opener: Reach;
  readonly closer: Reach;
}

/** The delimiters of a construct in the order in which they are tried. */
const delimitersOf: Readonly<Record<WrapperType, readonly string[]>> = {
  emphasis: ['*', '_'],
  strong: ['**', '__'],
  strikethrough: ['~~'],
  mark: ['=='],
  insert: ['++'],
};

const flankingOf: Readonly<Record<string, FlankingRule>> = {
  '*': cjkFriendlyFlanking,
  '_': cjkFriendlyFlanking,
  '~': cjkFriendlyFlanking,
  '=': commonMarkFlanking,
  '+': commonMarkFlanking,
};

/**
 * The most delimiters that the writer looks at in a row of n choices, 1000·(n + 150): about a tenth of a second for a
 * few choices, and linear for many. A tree with a writing can come to it and gets none: there are rows of 10 choices
 * that find theirs after more than 300,000 looks.
 */
const MAX_LOOKS_PER_CHOICE = 1000;
const SPARE_CHOICES = 150;

/**
 * Choices that do not go together: that `link` stands bare, and that the link `other` does, that the construct `other`
 * is written with the character it has now, or that any construct after the link is written with the character `other`.
 * Null is a link that does not read back bare whatever the others are.
 *
 * A conflict is kept for good, so it names only what keeps the link from reading back as the row stands: one with a
 * choice that has no part in it would lead through a row that is never written, and to conflicts that hold only there.
 */
export interface Conflict {
  readonly link: LinkToken;
  readonly other: Choice | string | null;
}

/** A conflict as the later of its choices has it: written as `own`, it does not go with `order` written as `other`. */
interface Rival {
  readonly own: string | null;
  readonly order: number;
  readonly other: string | null;
}

/** A choice while the row is decided. */
interface Decision {
  /** The spellings of a construct in their order; a link has two, bare and not. */
  readonly spellings: readonly Spelling[] | null;
  readonly count: number;
  /** The spelling that is tried, or -1 while the choice is open. */
  tried: number;
  /** A number of its own for each trial, so that a run knows whether the trials it was decided with still stand. */
  trial: number;
  /** The earlier choices that had a part in a fault of the spellings tried so far. */
  readonly blamed: Set<number>;
}

/** A maximal row of delimiters of one character that touch, with every choice it depends on made. */
interface Run {
  readonly character: string;
  /** Its tokens, [first, end). */
  readonly first: number;
  readonly end: number;
  readonly length: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  readonly wordBound: boolean;
  /** Whether the reader would join a token beside it to it. */
  readonly isJoined: boolean;
  /** The choices it depends on, the last of them, and its trial. */
  readonly choices: ReadonlySet<number>;
  readonly last: number;
  readonly trial: number;
}

/** The first or the last two characters of a text. */
function charactersAt(value: string, edge: 'first' | 'last'): string[] {
  // Two characters take at most four code units; a surrogate pair that the cut opens is none of the two.
  return edge === 'first' ? Array.from(value.slice(0, 4)).slice(0, 2) : Array.from(value.slice(-4)).slice(-2);
}

function edgeOf(value: string, edge: 'first' | 'last'): number {
  return charactersAt(value, edge).at(edge === 'first' ? 0 : -1)!.codePointAt(0)!;
}

function isLineEnding(character: string): boolean {
  return character === '\n' || character === '\r';
}

/** A run of `character` between two texts, as the reader sees it. */
function flankedRun(before: string, character: string, after: string): DelimiterRun {
  // A text that goes on with the character escapes it there.
  const subject = before + character + (after.startsWith(character) ? '\\' : after);
  return scanDelims(subject, before.length, flankingOf[character]!);
}

function latestOf(choices: ReadonlySet<number>): number {
  let latest = -1;
  for (const order of choices) latest = Math.max(latest, order);
  return latest;
}

export function addTo<K, V>(lists: Map<K, V[]>, key: K, value: V): void {
  const list = lists.get(key);
  if (list === undefined) lists.set(key, [value]);
  else list.push(value);
}

export class Delimiters {
  private readonly tokens: readonly Token[];
  private readonly choices: readonly Choice[];
  private readonly decisions: Decision[] = [];
  /** The run last found at each delimiter token. */
  private readonly runs: (Run | undefined)[] = [];
  /**
   * For each delimiter of an emphasis or strong emphasis, the token inside it where the ones that touch it end: a run
   * can go that far.
   */
  private readonly innerEnds: number[] = [];
  /** The conflicts of each choice with one before it, or with itself. */
  private readonly rivals = new Map<number, Rival[]>();
  /** The links that do not stand bare before a construct that is written with the character. */
  private readonly barring = new Map<string, number[]>();
  private hasWriting = true;
  private trials = 0;
  private looks = 0;

  constructor({ tokens, choices }: Row) {
    this.tokens = tokens;
    this.choices = choices;
    for (const choice of choices) {
      const spellings = choice.kind === 'wrapper' ? this.spellingsOf(choice) : null;
      this.decisions.push({ spellings, count: spellings?.length ?? 2, tried: -1, trial: 0, blamed: new Set() });
    }
    this.findInnerEnds();
    this.decide();
  }

  private findInnerEnds(): void {
    const { tokens, innerEnds } = this;
    const isInner = (token: Token | undefined, closes: boolean): boolean =>
      token?.kind === 'delimiter' && token.closes === closes && delimitersOf[token.wrapper.type].length > 1;
    for (let i = 0; i < tokens.length; i += 1) {
      if (isInner(tokens[i], true)) innerEnds[i] = isInner(tokens[i - 1], true) ? innerEnds[i - 1]! : i - 1;
    }
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      if (isInner(tokens[i], false)) innerEnds[i] = isInner(tokens[i + 1], false) ? innerEnds[i + 1]! : i + 1;
    }
  }

  /** Make the choices again without `conflicts`; false when there are none, or no writing at all (§6.4 rule 5). */
  avoid(conflicts: readonly Conflict[]): boolean {
    if (conflicts.length === 0 || !this.hasWriting) return false;
    for (const { link, other } of conflicts) {
      if (typeof other === 'string') {
        addTo(this.barring, other, link.order);
        continue;
      }
      const [earlier, later] = other !== null && other.order > link.order ? [link, other] : [other ?? link, link];
      addTo(this.rivals, later.order, { own: this.wayOf(later), order: earlier.order, other: this.wayOf(earlier) });
    }
    for (const decision of this.decisions) this.reopen(decision);
    this.decide();
    return true;
  }

  /** How a choice is made, as far as conflicts ask for it: the character of a construct, or whether a link is bare. */
  private wayOf(choice: Choice): string | null {
    if (choice.kind === 'wrapper') return this.characterOf(choice);
    return this.isBare(choice) ? 'bare' : null;
  }

  /** The spelling chosen for a construct. */
  spellingOf(wrapper: Wrapper): Spelling {
    const { spellings, tried } = this.decisions[wrapper.order]!;
    return spellings![tried]!;
  }

  isBare(link: LinkToken): boolean {
    return this.decisions[link.order]!.tried === 0;
  }

  /** Whether the first or the last character of the text at `index` is written as a reference. */
  refers(index: number, edge: 'first' | 'last'): boolean {
    const text = this.tokens[index] as TextToken;
    if (edge === 'first' ? text.refersFirst : text.refersLast) return true;
    const beside = this.tokens[edge === 'first' ? index - 1 : index + 1];
    if (beside?.kind !== 'delimiter' || this.decisions[beside.wrapper.order]!.tried < 0) return false;
    const reach = this.reachOf(beside);
    // The text stands inside a delimiter that opens before it or closes after it.
    if (beside.closes === (edge === 'last')) return reach > 0 && isUnicodeWhitespace(edgeOf(text.value, edge));
    return reach === 2;
  }

  private reachOf({ wrapper, closes }: DelimiterToken): Reach {
    const spelling = this.spellingOf(wrapper);
    return closes ? spelling.closer : spelling.opener;
  }

  /** The spellings of a construct in the order of §6.2 rule 3: first without references, then with them. */
  private spellingsOf(wrapper: Wrapper): Spelling[] {
    const delimiters = delimitersOf[wrapper.type];
    const spellings: Spelling[] = delimiters.map((delimiter) => ({ delimiter, opener: 0, closer: 0 }));
    const openers = this.reachesOf(wrapper.open, false);
    const closers = this.reachesOf(wrapper.close, true);
    for (const delimiter of delimiters) {
      for (const opener of openers) {
        for (const closer of closers) {
          if (opener > 0 || closer > 0) spellings.push({ delimiter, opener, closer });
        }
      }
    }
    return spellings;
  }

  /** The reaches of the delimiter at `index` that each write another text beside it. */
  private reachesOf(index: number, closes: boolean): Reach[] {
    const before = this.tokens[index - 1];
    const after = this.tokens[index + 1];
    const reaches: Reach[] = [0];
    const inside = closes ? before : after;
    const outside = closes ? after : before;
    const insideEdge = closes ? 'last' : 'first';
    if (inside?.kind === 'text' && isUnicodeWhitespace(edgeOf(inside.value, insideEdge))) reaches.push(1);
    if (outside?.kind === 'text') reaches.push(2);
    return reaches;
  }

  private decide(): void {
    const { decisions } = this;
    let current = 0;
    while (current < decisions.length) {
      const decision = decisions[current]!;
      decision.tried += 1;
      if (decision.tried === decision.count) {
        const back = latestOf(decision.blamed);
        if (back < 0) {
          this.takeFirstSpellings();
          return;
        }
        const { blamed } = decisions[back]!;
        for (const order of decision.blamed) {
          if (order !== back) blamed.add(order);
        }
        for (let order = back + 1; order <= current; order += 1) this.reopen(decisions[order]!);
        current = back;
        continue;
      }
      this.trials += 1;
      this.look(1);
      decision.trial = this.trials;
      const fault = this.faultOf(current);
      if (fault === null) {
        current += 1;
        continue;
      }
      for (const order of fault) {
        if (order !== current) decision.blamed.add(order);
      }
    }
  }

  private look(count: number): void {
    this.looks += count;
    if (this.looks > MAX_LOOKS_PER_CHOICE * (this.decisions.length + SPARE_CHOICES)) {
      throw new ResourceExceeded('the delimiters of a paragraph take more work than the writer does for its length');
    }
  }

  private reopen(decision: Decision): void {
    decision.tried = -1;
    decision.trial = 0;
    decision.blamed.clear();
  }

  /** §6.4 rule 6: no writing reads back; the first spellings show the reading where the tree differs. */
  private takeFirstSpellings(): void {
    this.hasWriting = false;
    for (const decision of this.decisions) decision.tried = 0;
  }

  private isOpen(order: number): boolean {
    return this.decisions[order]!.tried < 0;
  }

  private characterOf(wrapper: Wrapper): string {
    return this.spellingOf(wrapper).delimiter[0]!;
  }

  /** The choices that a fault of the choice `order` depends on, or null when all that it decides reads back. */
  private faultOf(order: number): ReadonlySet<number> | null {
    const choice = this.choices[order]!;
    const rival = this.rivalOf(choice);
    if (rival !== null) return new Set([rival]);
    if (choice.kind === 'link') return this.faultBefore(choice) ?? this.faultNear(choice.index, order);
    const { outer } = choice;
    if (outer !== null && this.makesStrong(outer, choice)) return new Set([outer.order]);
    return this.faultOutside(choice.open) ?? this.faultOutside(choice.close) ??
      this.faultNear(choice.open, order) ?? this.faultNear(choice.close, order);
  }

  /** The choice, itself or an earlier one, that does not go together with how `choice` is written, or null. */
  private rivalOf(choice: Choice): number | null {
    const way = this.wayOf(choice);
    if (way === null) return null;
    const rival = this.rivals.get(choice.order)?.find(({ own, order, other }) =>
      own === way && this.wayOf(this.choices[order]!) === other);
    if (rival !== undefined) return rival.order;
    return this.barring.get(way)?.find((link) => this.wayOf(this.choices[link]!) === 'bare') ?? null;
  }

  /**
   * The fault of a bare link that does not begin after what stands before it. The written row would show the fault of a
   * `www.` or `://` link before it as well, but only one of many such links in a row each time.
   */
  private faultBefore(link: LinkToken): ReadonlySet<number> | null {
    if (!this.isBare(link)) return null;
    const { tokens } = this;
    const token = tokens[link.index - 1];
    // Only whitespace or a `<` ends such a link.
    const previous = token?.kind === 'text' && !/[\s<]/.test(token.value) ? tokens[link.index - 2] : token;
    const goesOn = previous?.kind === 'link' && previous.form !== 'email' && this.isBare(previous);
    if (goesOn) return new Set([previous.order]);
    if (link.form === 'email') return null;
    const choices = new Set([link.order]);
    const before = this.beside(link.index - 1, 'last', '', choices)!;
    return readsBare(link, before, '', '') ? null : choices;
  }

  /**
   * The fault of a delimiter that cannot open or close beside what stands outside it, whatever the choices inside it
   * will be: its run ends there at another delimiter or a reference, both punctuation, or at the token after the last
   * delimiter that can belong to it.
   */
  private faultOutside(index: number): ReadonlySet<number> | null {
    const { wrapper, closes } = this.tokens[index] as DelimiterToken;
    const character = this.characterOf(wrapper);
    const innerEnd = this.innerEnds[index];
    const outsideIndex = closes ? index + 1 : index - 1;
    // Only a run that others may join waits for them, and the outermost of them is judged for all.
    if (innerEnd === undefined || this.tokens[outsideIndex]?.kind === 'delimiter') return null;
    const choices = new Set<number>();
    const outside = this.beside(outsideIndex, closes ? 'first' : 'last', character, choices);
    const inner = this.tokens[innerEnd]!;
    if (outside === null || inner.kind === 'link') return null;
    const plain = inner.kind === 'text' ? charactersAt(inner.value, closes ? 'last' : 'first').join('')
      : this.beside(innerEnd, closes ? 'last' : 'first', character, choices)!;
    const reads = [plain, '&'].some((inside) => {
      const before = closes ? inside : outside;
      const run = flankedRun(before, character, closes ? outside : inside);
      return closes ? run.canClose : run.canOpen;
    });
    return reads ? null : choices;
  }

  /**
   * An emphasis that touches the delimiters around it at both ends, of its own character: the reader takes two of each
   * run and reads strong emphasis. Where it touches them at one end only, one delimiter is left at the other, or the
   * construct that opens there finds the outer one open (`faultIn`).
   */
  private makesStrong(outer: Wrapper, inner: Wrapper): boolean {
    return inner.type === 'emphasis' && outer.open === inner.open - 1 && outer.close === inner.close + 1 &&
      this.characterOf(outer) === this.characterOf(inner);
  }

  /** The fault of a run that the choice `order` decides: one it stands in, or beside, or a character away from. */
  private faultNear(index: number, order: number): ReadonlySet<number> | null {
    for (let i = Math.max(0, index - 2); i <= index + 2; i += 1) {
      const run = this.runAt(i);
      if (run === null) continue;
      const fault = run.last === order ? this.faultIn(run) : null;
      if (fault !== null) return fault;
      i = Math.max(i, run.end - 1);
    }
    return null;
  }

  /** The choices that the fault of a decided run depends on, or null when its delimiters read back as meant. */
  private faultIn(run: Run): ReadonlySet<number> | null {
    const isDouble = run.character !== '*' && run.character !== '_';
    if (run.isJoined || (isDouble && run.length !== 2)) return run.choices;
    let opener: Wrapper | null = null;
    for (let i = run.first; i < run.end; i += 1) {
      const { wrapper, closes } = this.tokens[i] as DelimiterToken;
      if (!(closes ? run.canClose : run.canOpen)) return run.choices;
      if (!closes) opener ??= wrapper;
      const other = this.runAt(closes ? wrapper.open : wrapper.close);
      if (other === null) continue;
      const reads = closes ? this.canMeet(other, wrapper.open, run, i) : this.canMeet(run, i, other, wrapper.close);
      if (!reads) return new Set([...run.choices, ...other.choices]);
    }
    if (opener === null || !run.canClose) return null;
    // A run that can close as well must find no opener around it to close.
    for (let outer = opener.outer; outer !== null; outer = outer.outer) {
      if (this.characterOf(outer) !== run.character) continue;
      const other = this.runAt(outer.open)!;
      if (this.canMeet(other, outer.open, run, run.first)) return new Set([...run.choices, ...other.choices]);
    }
    return null;
  }

  /** Whether the run of an opener and the run of a closer can pair, by the tokens where they stand. */
  private canMeet(openers: Run, open: number, closers: Run, close: number): boolean {
    const { length, canClose, wordBound } = openers;
    const opener = { origdelims: length, canClose, wordBound, position: 0 };
    if (isOddMatch(opener, { origdelims: closers.length, canOpen: closers.canOpen })) return false;
    if (!openers.wordBound && !closers.wordBound) return true;
    // Every token but a text holds punctuation or whitespace, and so does a reference.
    const between = this.tokens[open + 1]!;
    if (close !== open + 2 || between.kind !== 'text') return false;
    if (this.refers(open + 1, 'first') || this.refers(open + 1, 'last')) return false;
    const position = openers.length + between.value.length;
    const subject = openers.character.repeat(openers.length) + between.value;
    return canPair(subject, opener, { wordBound: closers.wordBound, position, previous: opener });
  }

  /** The run that the token at `index` stands in, or null when a choice it depends on is open. */
  private runAt(index: number): Run | null {
    const token = this.tokens[index];
    if (token?.kind !== 'delimiter' || this.isOpen(token.wrapper.order)) return null;
    const known = this.runs[index];
    if (known !== undefined && this.decisions[known.last]!.trial === known.trial) return known;

    const character = this.characterOf(token.wrapper);
    const choices = new Set([token.wrapper.order]);
    // The side where a run grows while constructs open inside one another comes first, so that an open choice shows
    // there at once.
    let first = index;
    let end = index + 1;
    for (const goesLeft of [token.closes, !token.closes]) {
      for (;;) {
        const joins = this.joins(goesLeft ? first - 1 : end, character, choices);
        if (joins === null) return null;
        if (!joins) break;
        if (goesLeft) first -= 1;
        else end += 1;
      }
    }
    const before = this.beside(first - 1, 'last', character, choices);
    const after = before === null ? null : this.beside(end, 'first', character, choices);
    if (before === null || after === null) return null;

    let length = 0;
    for (let i = first; i < end; i += 1) {
      const { wrapper } = this.tokens[i] as DelimiterToken;
      length += this.spellingOf(wrapper).delimiter.length;
    }
    this.look(end - first);
    const { canOpen, canClose, wordBound } = flankedRun(before, character, after);
    const isJoined = this.isAtom(first - 1) && before.endsWith(character) ||
      this.isAtom(end) && after.startsWith(character);
    const last = latestOf(choices);
    const { trial } = this.decisions[last]!;
    const run: Run = { character, first, end, length, canOpen, canClose, wordBound, isJoined, choices, last, trial };
    for (let i = first; i < end; i += 1) this.runs[i] = run;
    return run;
  }

  private isAtom(index: number): boolean {
    return this.tokens[index]?.kind === 'fixed';
  }

  /** Whether the token at `index` belongs to a run of `character` beside it; null while that is open. */
  private joins(index: number, character: string, choices: Set<number>): boolean | null {
    const token = this.tokens[index];
    if (token?.kind !== 'delimiter') return false;
    const { type, order } = token.wrapper;
    if (!delimitersOf[type].some((delimiter) => delimiter.startsWith(character))) return false;
    if (this.isOpen(order)) return null;
    choices.add(order);
    return this.characterOf(token.wrapper) === character;
  }

  /**
   * The characters that stand beside a run: one, and the one before it when it is a variation selector (§4.5). Null
   * while a choice they depend on is open.
   */
  private beside(index: number, edge: 'first' | 'last', character: string, choices: Set<number>): string | null {
    const token = this.tokens[index];
    if (token === undefined) return '';
    switch (token.kind) {
      case 'fixed':
        return charactersAt(token.source, edge).join('');
      case 'formula':
        return '$';
      case 'delimiter':
        // A delimiter that `joins` found to be of another character, or one beyond a text: punctuation, whichever.
        return delimitersOf[token.wrapper.type].at(-1)![0]!;
      case 'link':
        if (this.isOpen(token.order)) return null;
        choices.add(token.order);
        return this.isBare(token) ? charactersAt(token.text, edge).join('') : '<';
      case 'text':
        return this.textBeside(index, edge, character, choices);
    }
  }

  private textBeside(index: number, edge: 'first' | 'last', character: string, choices: Set<number>): string | null {
    const { value } = this.tokens[index] as TextToken;
    const characters = charactersAt(value, edge);
    const isWhole = characters.join('') === value;
    if (isWhole) {
      // The delimiter at the other side of a text this short may write it as a reference.
      const beyond = this.tokens[edge === 'first' ? index + 1 : index - 1];
      if (beyond?.kind === 'delimiter') {
        if (this.isOpen(beyond.wrapper.order)) return null;
        choices.add(beyond.wrapper.order);
      }
    }
    const written = characters.map((each, at) => {
      const isFirst = at === 0 && (edge === 'first' || isWhole);
      const isLast = at === characters.length - 1 && (edge === 'last' || isWhole);
      const refers = isLineEnding(each) || (isFirst && this.refers(index, 'first')) ||
        (isLast && this.refers(index, 'last'));
      return refers ? (edge === 'first' ? '&' : ';') : each;
    });
    const text = written.join('');
    const isOneCharacter = isWhole && characters.length === 1;
    if (edge === 'first' || !isOneCharacter || !isTextVariationSelector(text.charCodeAt(0))) return text;
    // A variation selector alone in its text stands after the token before it.
    const before = this.beside(index - 1, 'last', character, choices);
    return before === null ? null : before + text;
  }
}
