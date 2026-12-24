/**
 * The links that stand bare (spec §6.2 rule 5), and the texts that would read as one (§6.3, the rows of `:` and `.`).
 * Both ask the reader's rules for extended autolinks (GFM §6.9) at their place in the written row, once every other
 * escape is set.
 */

import { autolinkEnd, findEmailLinks, mayStartWww, schemeAndDomain, wwwDomain } from '../reader/gfm/autolink.ts';
import { commonMarkFlanking } from '../reader/inlines.ts';
import { angleAutolink, type LinkToken, type Row, type TextToken } from './row.ts';
import { type BareLink, Role, type WrittenRow } from './written-row.ts';

/** The characters that the end of an extended autolink leaves out, as long as only such ones follow. */
const TRIMMED = '?!.,:*_~\'")`;';

/**
 * Escape the texts that would read as an extended autolink, and give the candidates that do not read back bare. Of two
 * links that touch, or that only characters stand between which the end of a bare link leaves out, the earlier one
 * stands bare, before the `<` or `[` of the later.
 */
export function settleAutolinks(row: WrittenRow, { tokens }: Row, isBare: (link: LinkToken) => boolean): Set<number> {
  const { text, bareLinks } = row;
  const failed = addressesNotFound(tokens, isBare);
  /** The brackets that are open at the cursor: no `www.` or `://` link stands inside one. */
  let brackets = 0;
  /** The characters `=` and `+` that have an open run at the cursor (§4.2). */
  let openRuns = '';
  let nextLink = 0;
  for (let i = 0; i < text.length; i += 1) {
    const bare = bareLinks[nextLink];
    if (bare?.start === i) {
      nextLink += 1;
      const { link, end } = bare;
      const previous = bareLinks[nextLink - 2];
      const touchesPrevious = previous?.end === i;
      if (touchesPrevious && previous.link.form === 'email') {
        if (hasEscape(row, previous)) failed.add(previous.link.candidate);
        if (!failed.has(previous.link.candidate)) failed.add(link.candidate);
      }
      if (link.form !== 'email') {
        const trimmedEnd = endOfTrimmed(row, end);
        const following = bareLinks[nextLink]?.start === trimmedEnd ? bareLinks[nextLink] : undefined;
        if (!failed.has(link.candidate)) {
          const before = touchesPrevious ? '>' : text.slice(Math.max(0, i - 2), i);
          const next = following === undefined ? characterAfter(row, trimmedEnd) : openerOf(following);
          const isRead = brackets === 0 && readsBare(link, before, text.slice(end, trimmedEnd), next, openRuns);
          if (!isRead) failed.add(link.candidate);
          else if (following !== undefined) failed.add(following.link.candidate);
        }
        i = end - 1;
        continue;
      }
    }
    const role = row.roleAt(i);
    if (role === Role.fixed || role === Role.bracketed || row.isEscaped(i)) continue;
    const character = text.charAt(i);
    if (character === '[') brackets += 1;
    else if (character === ']') brackets = Math.max(0, brackets - 1);
    else if (character === '=' || character === '+') openRuns = afterRun(row, i, openRuns);
    else if (character === ':' && brackets === 0 && schemeAndDomain(text, i) !== null) row.escape(i);
    else if (character === 'w' && brackets === 0 && startsWww(row, i)) row.escape(i + 3);
  }
  for (const bare of bareLinks) {
    if (hasEscape(row, bare)) failed.add(bare.link.candidate);
  }
  return failed;
}

/** Whether the text of an e-mail address needs an escape; no other bare link has one. */
function hasEscape(row: WrittenRow, { link, start, end }: BareLink): boolean {
  if (link.form !== 'email') return false;
  for (let i = start; i < end; i += 1) {
    if (row.isEscaped(i)) return true;
  }
  return false;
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

/** The end of the characters from `start` on that the end of a bare link leaves out. */
function endOfTrimmed(row: WrittenRow, start: number): number {
  let end = start;
  while (end < row.text.length && TRIMMED.includes(row.text.charAt(end)) && !row.isEscaped(end)) end += 1;
  return end;
}

/** The character of the written text at `index`, or the empty text at its end. */
function characterAfter(row: WrittenRow, index: number): string {
  return row.isEscaped(index) ? '\\' : row.text.charAt(index);
}

/**
 * Whether the reader finds a `www.` or `://` link between `before` and what follows it, the characters `trimmed` that
 * its end leaves out and the character `next`: with the rules of §4.2 and without them.
 */
function readsBare({ text, form }: LinkToken, before: string, trimmed: string, next: string,
  openRuns: string): boolean {
  if (!['', ' ', '\t', '\n', '<'].includes(next)) return false;
  const written = before + text + trimmed + next;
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

/** The e-mail addresses that postprocessing does not find in the texts around them (§1.5 step 1), as candidates. */
function addressesNotFound(tokens: Row['tokens'], isBare: (link: LinkToken) => boolean): Set<number> {
  const failed = new Set<number>();
  /** The texts and addresses that follow each other up to the cursor, and where each address stands in them. */
  let joined: string[] = [];
  let length = 0;
  let expected: { readonly link: LinkToken; readonly start: number }[] = [];
  const settle = (): void => {
    if (expected.length > 0) {
      const found = new Map(findEmailLinks(joined.join('')).map((link) => [link.start, link]));
      for (const { link, start } of expected) {
        const match = found.get(start);
        if (match?.end !== start + link.text.length || match.url !== link.node.url) failed.add(link.candidate);
      }
    }
    joined = [];
    length = 0;
    expected = [];
  };
  for (const [index, token] of tokens.entries()) {
    const isAddress = token.kind === 'link' && token.form === 'email' && isBare(token);
    const previous = expected.at(-1)?.link;
    if (isAddress && previous !== undefined && tokens[index - 1] === previous) {
      settle();
      if (!failed.has(previous.candidate)) {
        failed.add(token.candidate);
        continue;
      }
    }
    if (token.kind !== 'text' && !isAddress) {
      settle();
      continue;
    }
    if (isAddress) expected.push({ link: token, start: length });
    const value = isAddress ? token.text : (token as TextToken).value;
    joined.push(value);
    length += value.length;
  }
  settle();
  return failed;
}
