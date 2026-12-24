/**
 * The links that stand bare (spec §6.2 rule 5), and the texts that would read as one (§6.3, the rows of `:` and `.`).
 * Both ask the reader's rules for extended autolinks (GFM §6.9) at their place in the written row, once every other
 * escape is set.
 */

import { autolinkEnd, findEmailLinks, mayStartWww, schemeAndDomain, wwwDomain } from '../reader/gfm/autolink.ts';
import { commonMarkFlanking, reEmailAutolink } from '../reader/inlines.ts';
import type { Conflict, Delimiters } from './delimiters.ts';
import { angleAutolink, type LinkToken, type Row, type TextToken } from './row.ts';
import { type BareLink, Role, type WrittenRow } from './written-row.ts';

/** The characters that the end of an extended autolink leaves out, as long as only such ones follow. */
const TRIMMED = '?!.,:*_~\'")`;';

/**
 * Escape the texts that would read as an extended autolink, and give what keeps the bare links from reading back that
 * do not: the choices that do not go together. A link that would not read back in any company is told at once, so that
 * the choices settle after a few conflicts, however many links stand beside each other.
 */
export function settleAutolinks(row: WrittenRow, { tokens }: Row, delimiters: Delimiters): Conflict[] {
  const { text, bareLinks } = row;
  const conflicts = addressConflicts(tokens, delimiters);
  /** The brackets that are open at the cursor, each with the links in it: no `www.` or `://` link stands inside one. */
  const brackets: LinkToken[][] = [];
  /** The last `<` of a text, until an address follows it. */
  let angle = -1;
  /** The characters `=` and `+` that have an open run at the cursor (§4.2). */
  let openRuns = '';
  let nextLink = 0;
  for (let i = 0; i < text.length; i += 1) {
    const bare = bareLinks[nextLink];
    if (bare?.start === i) {
      nextLink += 1;
      const { link, end } = bare;
      if (link.form === 'email') {
        if (angle !== -1 && startsAngleAutolink(text, angle)) conflicts.push({ link, other: null });
        angle = -1;
      } else {
        const holder = brackets.at(-1);
        const other = holder === undefined ? obstacleAfter(row, bare, bareLinks[nextLink], openRuns) : undefined;
        if (other !== undefined) conflicts.push({ link, other });
        holder?.push(link);
        i = end - 1;
        continue;
      }
    }
    if (row.isEscaped(i)) {
      // A backslash is no character of an address.
      angle = -1;
      continue;
    }
    const role = row.roleAt(i);
    if (role === Role.fixed || role === Role.bracketed) continue;
    const character = text.charAt(i);
    if (character === '[') {
      brackets.push([]);
    } else if (character === ']') {
      // The bracket would be escaped before the `[` of a link that stands bare here (§6.3).
      const following = bareLinks[nextLink];
      const other = following?.start === i + 1 && openerOf(following) === '[' ? following.link : null;
      for (const link of brackets.pop() ?? []) conflicts.push({ link, other });
    } else if (character === '<') {
      angle = i;
    } else if (character === '=' || character === '+') {
      openRuns = afterRun(row, i, openRuns);
    } else if (character === ':' && brackets.length === 0 && schemeAndDomain(text, i) !== null) {
      row.escape(i);
    } else if (character === 'w' && brackets.length === 0 && startsWww(row, i)) {
      row.escape(i + 3);
    }
  }
  for (const link of brackets.flat()) conflicts.push({ link, other: null });
  for (const bare of bareLinks) {
    const escape = escapeWithin(row, bare);
    if (escape !== -1) conflicts.push({ link: bare.link, other: choiceBehind(row, escape, bare.link) });
  }
  return conflicts;
}

/** The choice behind the escape or the delimiter at `index`, beside `link` or in it, or null when it is a text. */
function choiceBehind(row: WrittenRow, index: number, link: LinkToken): Conflict['other'] {
  const partner = row.partners.get(index);
  const choice = row.choiceAt(partner?.position ?? index);
  // Each construct after the link that is written with the character would be such a partner.
  const isOneOfMany = choice?.kind === 'wrapper' && choice.order > link.order && partner?.joins === false;
  return isOneOfMany ? row.text.charAt(index) : choice;
}

/** The first escape in the text of a bare link, or -1: only an e-mail address can hold one. */
function escapeWithin(row: WrittenRow, { start, end }: BareLink): number {
  for (let i = start; i < end; i += 1) {
    if (row.isEscaped(i)) return i;
  }
  return -1;
}

/** Whether the `<` at `start` begins an e-mail autolink (CommonMark §6.5). */
function startsAngleAutolink(text: string, start: number): boolean {
  reEmailAutolink.lastIndex = start;
  return reEmailAutolink.test(text);
}

/** `openRuns` after the run of 2 `=` or `+` that starts at `start`; any other run of them is text. */
function afterRun(row: WrittenRow, start: number, openRuns: string): string {
  const { text } = row;
  const character = text.charAt(start);
  const continuesRun = text.charAt(start - 1) === character && !row.isEscaped(start);
  if (continuesRun || row.runEnd(start) !== start + 2) return openRuns;
  const { left, right, wordBound } = commonMarkFlanking(text, start, start + 2);
  if (!left && !right) return openRuns;
  const others = openRuns.replace(character, '');
  return left && !wordBound ? others + character : others;
}

/** Whether a `www.` link starts at `start` for the reader, also after a run of 2 `=` or `+` (§4.2). */
function startsWww(row: WrittenRow, start: number): boolean {
  const { text } = row;
  const run = start - 2;
  const character = text.charAt(start - 1);
  const followsRun = (character === '=' || character === '+') && run >= 0 && !row.isEscaped(run + 1) &&
    row.runEnd(run) === start && (text.charAt(run - 1) !== character || row.isEscaped(run)) &&
    row.roleAt(run) !== Role.fixed && !commonMarkFlanking(text, run, start).wordBound;
  return wwwDomain(text, start) > 0 && mayStartWww(text, start, followsRun);
}

/** The character that a link begins with when it does not stand bare. */
function openerOf({ link }: BareLink): string {
  return angleAutolink(link.node) === null ? '[' : '<';
}

/**
 * The choice that keeps a bare `www.` or `://` link from ending where it does: the bare link `following`, or one behind
 * an escape or a delimiter; null when it is none. Undefined when the link reads back.
 */
function obstacleAfter(row: WrittenRow, { link, end }: BareLink, following: BareLink | undefined,
  openRuns: string): Conflict['other'] | undefined {
  const { text } = row;
  const limit = following?.start ?? text.length;
  let stop = end;
  while (stop < limit && TRIMMED.includes(text.charAt(stop)) && !row.isEscaped(stop)) stop += 1;
  // The reader does not look at the last character of the text for a domain (`check_domain`).
  const after = text.slice(end, stop) + (stop < text.length ? ' ' : '');
  // A `_` directly after a domain would belong to it.
  if (!readsBare(link, '', after, openRuns)) return choiceBehind(row, end, link);
  if (!row.isEscaped(stop) && ['', ' ', '\t', '\n', '<'].includes(text.charAt(stop))) return undefined;
  if (following !== undefined) {
    // If the link after it did not stand bare, its own `<` would end this one, or a `<` that needs no escape then.
    const between = text.slice(stop, following.start);
    if (between === '<' || between === (openerOf(following) === '<' ? '' : '<!')) return following.link;
  }
  return choiceBehind(row, stop, link);
}

/** Whether the reader finds a `www.` or `://` link between `before` and `after`: with the rules of §4.2 and without. */
export function readsBare({ text, form }: LinkToken, before: string, after: string, openRuns: string): boolean {
  const written = before + text + after;
  const start = before.length;
  const end = start + text.length;
  if (form === 'www') {
    const length = mayStartWww(written, start, false) ? wwwDomain(written, start) : 0;
    return length > 0 && ['', openRuns].every((runs) => autolinkEnd(written, start, length, runs) === end);
  }
  const colon = written.indexOf(':', start);
  const found = schemeAndDomain(written, colon);
  return found?.start === start &&
    ['', openRuns].every((runs) => autolinkEnd(written, colon, found.length, runs) === end);
}

/** An e-mail address that stands bare, in the text that postprocessing finds it in (§1.5 step 1). */
interface Address {
  readonly link: LinkToken;
  readonly start: number;
  readonly end: number;
}

/** What keeps bare e-mail addresses from reading back: postprocessing does not find them in the texts around them. */
function addressConflicts(tokens: Row['tokens'], delimiters: Delimiters): Conflict[] {
  const conflicts: Conflict[] = [];
  /** The texts and addresses that follow each other up to the cursor. */
  let joined = '';
  let addresses: Address[] = [];
  const settle = (): void => {
    const isFound = addresses.length === 0 ? undefined : foundIn(joined);
    for (const [index, address] of addresses.entries()) {
      if (!isFound?.(address, 0)) conflicts.push({ link: address.link, other: rivalAddress(joined, addresses, index) });
    }
    joined = '';
    addresses = [];
  };
  for (const token of tokens) {
    const isAddress = token.kind === 'link' && token.form === 'email' && delimiters.isBare(token);
    if (token.kind !== 'text' && !isAddress) {
      settle();
      continue;
    }
    const start = joined.length;
    joined += isAddress ? token.text : (token as TextToken).value;
    if (isAddress) addresses.push({ link: token, start, end: joined.length });
  }
  settle();
  return conflicts;
}

/** Whether the reader finds an address in `text`, which begins at `from` of the text that the address stands in. */
function foundIn(text: string): (address: Address, from: number) => boolean {
  const found = new Map(findEmailLinks(text).map((link) => [link.start, link]));
  return ({ link, start, end }, from) => {
    const match = found.get(start - from);
    return match?.end === end - from && match.url === link.node.url;
  };
}

/** The address beside the one at `index` that keeps it from reading back, or null when the texts beside it do. */
function rivalAddress(text: string, addresses: readonly Address[], index: number): LinkToken | null {
  const address = addresses[index]!;
  const previous = addresses[index - 1];
  const next = addresses[index + 1];
  const from = previous?.end ?? 0;
  const isFoundUpTo = (end: number | undefined): boolean => foundIn(text.slice(from, end))(address, from);
  if (!isFoundUpTo(next?.start)) return null;
  return next !== undefined && !isFoundUpTo(next.end) ? next.link : previous?.link ?? null;
}
