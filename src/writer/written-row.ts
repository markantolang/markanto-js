/**
 * The writing of a row without the escapes of spec §6.3, with what each of its characters is: the escapes are decided
 * on it by their places, and then set in one pass.
 */

import { scanFormula } from '../reader/own/inline-math.ts';
import type { Delimiters } from './delimiters.ts';
import { angleAutolink, bracketTail, type Choice, type LinkToken, type OpenReference, type Row } from './row.ts';
import { characterReference, codeSpan, INDENTATION, isAsciiPunctuation, isSpaceOrTab } from './strings.ts';

/** What a character of the written row is. */
export const Role = {
  /** A character of a text. */
  text: 0,
  /** One of an e-mail address that stands bare: the reader reads it as text first (§1.5 step 1). */
  address: 1,
  /** One of a delimiter that opens or closes a construct. */
  opener: 2,
  closer: 3,
  /** Any other: it reads as it is. */
  fixed: 4,
} as const;

export type Role = (typeof Role)[keyof typeof Role];

const C_NEWLINE = 10;
const C_CARRIAGE_RETURN = 13;
const C_BACKSLASH = 92;

/**
 * What stands before a character: nothing of its own; the backslash that an escape sets, or one that the row has; or
 * the 4 spaces that the first character of a line takes (§6.1 rule 2).
 */
const NONE = 0;
const SET = 1;
const OWN = 2;
const INDENTED = 3;
/** A backslash in a bare link: it escapes nothing there, but the scans of §4.3 and §4.4 skip the character. */
const SKIPPED = 4;

export interface BareLink {
  readonly link: LinkToken;
  readonly start: number;
  readonly end: number;
}

/** Texts and bare addresses that stand side by side: the reader looks for e-mail addresses in them as in one text. */
export interface SearchedText {
  /** What they read as. */
  value: string;
  /** The bare addresses, by their places in `value`. */
  readonly addresses: BareLink[];
  /** The place in the row of each `@` that a backslash can escape, by its offset in `value`. */
  readonly atSigns: Map<number, number>;
}

/** A run at `position` that a construct or a bare link writes, and whether a run of a text beside it would join it. */
export interface ChosenPartner {
  readonly position: number;
  readonly joins: boolean;
}

/** A shortcut or a footnote reference of the row. */
export interface WrittenReference {
  readonly type: OpenReference['type'];
  readonly start: number;
  readonly end: number;
}

function isDigit(character: string): boolean {
  return character >= '0' && character <= '9';
}

export class WrittenRow {
  /** The row without its escapes. */
  readonly text: string;
  readonly bareLinks: BareLink[] = [];
  readonly references: WrittenReference[] = [];
  readonly searchedTexts: SearchedText[] = [];
  /** The partners that choices of the row write, by the start of the run that is escaped for them alone (§6.3). */
  readonly partners = new Map<number, ChosenPartner>();
  private readonly roles: Uint8Array;
  /** The number of the innermost brackets around each character, or 0 outside of all. */
  private readonly brackets: Uint32Array;
  /** The choice that writes each character of a delimiter and of a bare address. */
  private readonly owners = new Map<number, Choice>();
  private readonly marks: Uint8Array;

  constructor(row: Row, delimiters: Delimiters) {
    const parts: string[] = [];
    const stretches: { readonly length: number; readonly role: Role; readonly bracket: number }[] = [];
    /** The place of each token. */
    const starts: number[] = [];
    let length = 0;
    /** The number of the brackets at the cursor, those around it, and the last number given. */
    let bracket = 0;
    const around: number[] = [];
    let lastBracket = 0;
    const put = (source: string, role: Role): void => {
      parts.push(source);
      stretches.push({ length: source.length, role, bracket });
      length += source.length;
    };
    const openBracket = (source: string): void => {
      put(source, Role.fixed);
      around.push(bracket);
      lastBracket += 1;
      bracket = lastBracket;
    };
    const closeBracket = (source: string): void => {
      bracket = around.pop()!;
      put(source, Role.fixed);
    };
    const putChosen = (source: string, role: Role, choice: Choice): void => {
      for (let i = 0; i < source.length; i += 1) this.owners.set(length + i, choice);
      put(source, role);
    };
    /** What the token at the cursor goes on with, if the reader looks for e-mail addresses in it. */
    let searched: SearchedText | null = null;
    for (const [index, token] of row.tokens.entries()) {
      starts.push(length);
      const isAddress = token.kind === 'link' && token.form === 'email' && delimiters.isBare(token);
      if (!isAddress && !(token.kind === 'text' && token.isSearched)) {
        searched = null;
      } else if (searched === null) {
        searched = { value: '', addresses: [], atSigns: new Map() };
        this.searchedTexts.push(searched);
      }
      switch (token.kind) {
        case 'fixed': {
          const { reference } = token;
          if (token.bracket === 'opens') openBracket(token.source);
          else if (token.bracket === 'closes') closeBracket(token.source);
          else put(token.source, Role.fixed);
          if (reference !== undefined) {
            this.references.push({ type: reference.type, start: starts[reference.from]!, end: length });
          }
          break;
        }
        case 'formula':
          put(formulaBefore(token.value, firstCharacter(row, delimiters, index + 1)), Role.fixed);
          break;
        case 'delimiter':
          putChosen(delimiters.spellingOf(token.wrapper).delimiter, token.closes ? Role.closer : Role.opener,
            token.wrapper);
          break;
        case 'link':
          if (delimiters.isBare(token)) {
            this.bareLinks.push({ link: token, start: length, end: length + token.text.length });
            if (searched !== null) {
              const start = searched.value.length;
              searched.value += token.text;
              searched.addresses.push({ link: token, start, end: searched.value.length });
              putChosen(token.text, Role.address, token);
            } else {
              put(token.text, Role.fixed);
            }
          } else {
            const angle = angleAutolink(token.node);
            if (angle === null) {
              openBracket('[');
              put(token.text, Role.text);
              closeBracket(bracketTail(token.node, undefined));
            } else {
              put(angle, Role.fixed);
            }
          }
          break;
        case 'text': {
          const refersFirst = delimiters.refers(index, 'first');
          for (const { value, isReference } of piecesOf(token.value, refersFirst, delimiters.refers(index, 'last'))) {
            if (isReference) {
              put(characterReference(value.codePointAt(0)!), Role.fixed);
            } else {
              for (let at = value.indexOf('@'); at !== -1; at = value.indexOf('@', at + 1)) {
                searched?.atSigns.set(searched.value.length + at, length + at);
              }
              put(value, Role.text);
            }
            if (searched !== null) searched.value += value;
          }
          break;
        }
      }
    }
    this.text = parts.join('');
    this.roles = new Uint8Array(length);
    this.brackets = new Uint32Array(length);
    this.marks = new Uint8Array(length);
    let start = 0;
    for (const stretch of stretches) {
      this.roles.fill(stretch.role, start, start + stretch.length);
      this.brackets.fill(stretch.bracket, start, start + stretch.length);
      start += stretch.length;
    }
    // A backslash of a fixed string and the character after it belong together, unless that is a line ending.
    let nextLink = 0;
    for (let i = 0; i + 1 < length; i += 1) {
      while (nextLink < this.bareLinks.length && this.bareLinks[nextLink]!.end <= i) nextLink += 1;
      if (this.roles[i] !== Role.fixed || this.text.charCodeAt(i) !== C_BACKSLASH) continue;
      const link = this.bareLinks[nextLink];
      if (link === undefined || i < link.start) {
        if (this.text.charCodeAt(i + 1) !== C_NEWLINE) this.marks[i + 1] = OWN;
      } else if (i + 1 < link.end) {
        this.marks[i + 1] = SKIPPED;
      }
      i += 1;
    }
  }

  /** The construct or the bare address that writes the character at `index`, or null for any other. */
  choiceAt(index: number): Choice | null {
    return this.owners.get(index) ?? null;
  }

  roleAt(index: number): Role | undefined {
    return this.roles[index] as Role | undefined;
  }

  /** The number of the link, image or footnote reference in whose brackets the character at `index` stands, or 0. */
  bracketAt(index: number): number {
    return this.brackets[index]!;
  }

  /** Whether the character at `index` is of a text, so that a backslash can escape it. */
  isText(index: number): boolean {
    return this.roles[index] === Role.text;
  }

  /** Whether a backslash that belongs to the character at `index` stands before it. */
  isEscaped(index: number): boolean {
    return this.marks[index] === SET || this.marks[index] === OWN;
  }

  /** Whether a scan for the end of a superscript, a subscript or a formula skips the character at `index`. */
  isSkipped(index: number): boolean {
    return this.isEscaped(index) || this.marks[index] === SKIPPED;
  }

  /** The first character from `start` to `end` that is escaped, or -1. */
  firstEscape(start: number, end: number): number {
    for (let i = start; i < end; i += 1) {
      if (this.isEscaped(i)) return i;
    }
    return -1;
  }

  escape(index: number): void {
    this.marks[index] = SET;
  }

  /** Keep the line that begins at `index` from beginning a block. */
  indent(index: number): void {
    this.marks[index] = INDENTED;
  }

  /** The end of the run of the character at `start` as the reader sees it: no backslash stands within it. */
  runEnd(start: number): number {
    const code = this.text.charCodeAt(start);
    let end = start + 1;
    while (this.text.charCodeAt(end) === code && !this.isEscaped(end)) end += 1;
    return end;
  }

  /**
   * The written text of [from, to) with its escapes. A `\` of a text is written `\\` where the written text follows it
   * with an ASCII punctuation character or a line ending (§6.3); `next` is the character after the row.
   */
  source(from: number, to: number, next: string): string {
    const { text, marks } = this;
    const parts: string[] = [];
    let start = from;
    for (let i = from; i < to; i += 1) {
      const isSet = marks[i] === SET || (text.charCodeAt(i) === C_BACKSLASH && this.isText(i) &&
        (marks[i + 1] === SET || escapesNext(i + 1 < text.length ? text.charCodeAt(i + 1) : next.charCodeAt(0))));
      if (!isSet && marks[i] !== INDENTED) continue;
      parts.push(text.slice(start, i), isSet ? '\\' : INDENTATION);
      start = i;
    }
    parts.push(text.slice(start, to));
    return parts.join('');
  }
}

/** Whether a `\` would escape the character after it, or make a hard break of a line ending. */
function escapesNext(next: number): boolean {
  return next === C_NEWLINE || isAsciiPunctuation(next);
}

/** §4.4: the dollar form where it reads as the same formula before the character `next`, or the code form. */
function formulaBefore(value: string, next: string): string {
  const readsInDollars = value !== '' && !isSpaceOrTab(value.charCodeAt(0)) &&
    !isSpaceOrTab(value.charCodeAt(value.length - 1)) &&
    scanFormula(value + '$', 0, 1, '\n`') === value.length && !isDigit(next);
  return readsInDollars ? `$${value}$` : `$${codeSpan(value)}$`;
}

/** The first character that the token at `index` writes, as far as a formula before it asks for it. */
function firstCharacter({ tokens }: Row, delimiters: Delimiters, index: number): string {
  const token = tokens[index];
  if (token?.kind === 'text' && !delimiters.refers(index, 'first')) return token.value.charAt(0);
  return token?.kind === 'link' && delimiters.isBare(token) ? token.text.charAt(0) : '';
}

interface TextPiece {
  readonly value: string;
  /** Whether it is one character that is written as a reference. */
  readonly isReference: boolean;
}

/** §6.2 rule 1: the characters of a text, with the character references of §6.4 rules 1, 3 and 5. */
function piecesOf(value: string, refersFirst: boolean, refersLast: boolean): TextPiece[] {
  const pieces: TextPiece[] = [];
  let from = 0;
  for (let i = 0; i < value.length;) {
    const codePoint = value.codePointAt(i)!;
    const end = i + (codePoint > 0xffff ? 2 : 1);
    const isReference = codePoint === C_NEWLINE || codePoint === C_CARRIAGE_RETURN || (i === 0 && refersFirst) ||
      (end === value.length && refersLast);
    if (isReference) {
      if (from < i) pieces.push({ value: value.slice(from, i), isReference: false });
      pieces.push({ value: value.slice(i, end), isReference });
      from = end;
    }
    i = end;
  }
  if (from < value.length) pieces.push({ value: value.slice(from), isReference: false });
  return pieces;
}
