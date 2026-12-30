/**
 * The links that stand bare (spec §6.2 rule 5), and the texts that would read as one (§6.3, the rows of `@`, `:` and
 * `.`). Both ask the reader's rules for extended autolinks (GFM §6.9): for an e-mail address in the text that
 * postprocessing finds it in, and for any other at its place in the written row, once every other escape is set.
 */

import {
  autolinkEnd,
  type EmailSearch,
  emailSearchFrom,
  findEmailLinks,
  mayStartWww,
  schemeAndDomain,
  searchEmailLink,
  withoutEscapedAts,
  wwwDomain,
} from '../reader/gfm/autolink.ts';
import { commonMarkFlanking } from '../reader/inlines.ts';
import type { Conflict } from './delimiters.ts';
import { angleAutolink, type LinkToken } from './row.ts';
import { type BareLink, Role, type SearchedText, type WrittenRow } from './written-row.ts';

/** What the end of an extended autolink leaves out, one by one: a mark, or an `&` with letters and a `;`. */
const reTrimmed = /[?!.,:*_~'");]|&[A-Za-z]+;/y;

/**
 * Escape the texts that would read as an extended autolink, and give what keeps the bare links from reading back that
 * do not: the choices that do not go together. A link that would not read back in any company is told at once, so that
 * the choices settle after a few conflicts, however many links stand beside each other.
 */
export function settleAutolinks(row: WrittenRow): Conflict[] {
  const { text, bareLinks } = row;
  const conflicts = addressConflicts(row);
  /** The brackets that are open at the cursor, each with the links in it: no `www.` or `://` link stands inside one. */
  const brackets: LinkToken[][] = [];
  /** The characters `=` and `+` that have an open run at the cursor (§4.2). */
  let openRuns = '';
  let nextLink = 0;
  for (let i = 0; i < text.length; i += 1) {
    const bare = bareLinks[nextLink];
    if (bare?.start === i) {
      nextLink += 1;
      const { link, end } = bare;
      if (link.form !== 'email') {
        const holder = brackets.at(-1);
        const other = holder === undefined ? obstacleAfter(row, bare, bareLinks[nextLink], openRuns) : undefined;
        if (other !== undefined) conflicts.push({ link, other });
        holder?.push(link);
        i = end - 1;
        continue;
      }
    }
    if (row.roleAt(i) === Role.fixed || row.bracketAt(i) !== 0 || row.isEscaped(i)) continue;
    const character = text.charAt(i);
    if (character === '[') {
      brackets.push([]);
    } else if (character === ']') {
      // The bracket would be escaped before the `[` of a link that stands bare here (§6.3).
      const following = bareLinks[nextLink];
      const other = following?.start === i + 1 && openerOf(following) === '[' ? following.link : null;
      for (const link of brackets.pop() ?? []) conflicts.push({ link, other });
    } else if (character === '=' || character === '+') {
      openRuns = afterRun(row, i, openRuns);
    } else if (character === ':' && brackets.length === 0 && schemeAndDomain(text, i) !== null) {
      row.escape(i);
    } else if (character === 'w' && brackets.length === 0 && startsWww(row, i)) {
      row.escape(i + 3);
    }
  }
  for (const link of brackets.flat()) conflicts.push({ link, other: null });
  for (const { link, start, end } of bareLinks) {
    // Only an e-mail address can hold an escape.
    const escape = row.firstEscape(start, end);
    if (escape !== -1) conflicts.push({ link, other: choiceBehind(row, escape, link) });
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

/** Whether the reader finds a run of 2 at `start`: a character that is escaped or ends a link begins none before it. */
function isRunOfTwo(row: WrittenRow, start: number): boolean {
  const before = start - 1;
  const continuesRun = row.text.charAt(before) === row.text.charAt(start) && !row.isEscaped(before) &&
    row.roleAt(before) !== Role.fixed;
  return !continuesRun && !row.isEscaped(start) && row.runEnd(start) === start + 2;
}

/** `openRuns` after the run of 2 `=` or `+` that starts at `start`; any other run of them is text. */
function afterRun(row: WrittenRow, start: number, openRuns: string): string {
  const { text } = row;
  const character = text.charAt(start);
  if (!isRunOfTwo(row, start)) return openRuns;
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
  const followsRun = (character === '=' || character === '+') && isRunOfTwo(row, run) &&
    row.roleAt(run) !== Role.fixed && !commonMarkFlanking(text, run, start).wordBound;
  // Asked first, since a name of many `www.` would be scanned again at each of them.
  return mayStartWww(text, start, followsRun) && wwwDomain(text, start) > 0;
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
  const stop = trimmedEnd(row, end, following?.start ?? text.length);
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

/** The end of what an extended autolink that ends at `start` would leave out, up to `limit`. */
function trimmedEnd(row: WrittenRow, start: number, limit: number): number {
  let end = start;
  while (end < limit && !row.isEscaped(end)) {
    reTrimmed.lastIndex = end;
    const trimmed = reTrimmed.exec(row.text);
    if (trimmed === null) break;
    end += trimmed[0].length;
  }
  return end;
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

/** The row of `@`. */
export function escapeAddresses(row: WrittenRow): void {
  for (const searched of row.searchedTexts) {
    const text = partAsRead(searched, 0, searched.value.length);
    for (const [offset, index] of searched.atSigns) {
      if (text.charAt(offset) !== '@') row.escape(index);
    }
  }
}

/**
 * The part [from, to) of a searched text as the reader looks for addresses in it (§4.7) when nothing stands beside it,
 * with its escapes. An escape can uncover another address, as that of the first `@` in `a@b.mailto:@c.de` gives the
 * `mailto:` to the second: so the `@` are decided again until the reader finds no address at one of a text.
 */
function partAsRead({ value, atSigns }: SearchedText, from: number, to: number): string {
  let text = value.slice(from, to);
  for (;;) {
    const found = addressesIn(text, (offset) => atSigns.has(from + offset));
    if (found.length === 0) return text;
    text = withoutEscapedAts(text, found);
  }
}

/**
 * The `@` in `text`, of those that `isOfText`, at which the reader finds an address: decided from the last to the first,
 * each beside the ones after it that are escaped by then. The search for an address ends at an escaped one, and goes on
 * at any other.
 */
function addressesIn(text: string, isOfText: (offset: number) => boolean): number[] {
  /** The reader's search as it comes to each `@`: what stands after that has no part in it. */
  const steps: { readonly at: number; readonly search: EmailSearch }[] = [];
  let next = emailSearchFrom(0);
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    steps.push({ at, search: next });
    next = searchEmailLink(text, at, next).next;
  }
  const found: number[] = [];
  let end = text.length;
  for (const { at, search } of steps.reverse()) {
    const isFound = isOfText(at) && searchEmailLink(text, at, search, end).link !== null;
    if (isFound) found.push(at);
    end = isFound ? at : text.length;
  }
  return found.reverse();
}

/** What keeps bare e-mail addresses from reading back: postprocessing does not find them in the texts around them. */
function addressConflicts(row: WrittenRow): Conflict[] {
  const conflicts: Conflict[] = [];
  for (const searched of row.searchedTexts) {
    const { value, addresses } = searched;
    if (addresses.length === 0) continue;
    const isFound = foundIn(partAsRead(searched, 0, value.length));
    for (const [index, address] of addresses.entries()) {
      const other = isFound(address, 0) ? undefined : rivalAddress(searched, index);
      if (other !== undefined) conflicts.push({ link: address.link, other });
    }
  }
  return conflicts;
}

/** Whether the reader finds an address in `text`, which begins at `from` of the text that the address stands in. */
function foundIn(text: string): (address: BareLink, from: number) => boolean {
  const found = new Map(findEmailLinks(text).map((link) => [link.start, link]));
  return ({ link, start, end }, from) => {
    const match = found.get(start - from);
    return match?.end === end - from && match.url === link.node.url;
  };
}

/**
 * The address beside the one at `index` that keeps it from reading back, or null when the texts beside it do. The texts
 * have other escapes without that address, so that the reader is asked about the part without it. Undefined when an
 * address before the two does, which has a conflict of its own: the first that is not found has nothing before to blame.
 */
function rivalAddress(searched: SearchedText, index: number): LinkToken | null | undefined {
  const { value, addresses } = searched;
  const address = addresses[index]!;
  const next = addresses[index + 1];
  const isFoundBetween = (from: number, to: number): boolean => foundIn(partAsRead(searched, from, to))(address, from);
  const end = next?.end ?? value.length;
  // Where the part begins that holds the address before this one, and the part that does not.
  const withPrevious = addresses[index - 2]?.end ?? 0;
  const withoutPrevious = addresses[index - 1]?.end ?? 0;
  if (index > 0 && isFoundBetween(withoutPrevious, end)) {
    return isFoundBetween(withPrevious, end) ? undefined : addresses[index - 1]!.link;
  }
  if (next === undefined) return null;
  return [withoutPrevious, withPrevious].some((from) => isFoundBetween(from, next.start)) ? next.link : null;
}
