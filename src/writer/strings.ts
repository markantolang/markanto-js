/**
 * The strings of a writing that are no text of a paragraph: destinations and titles (spec §6.2 rules 7 and 8), info
 * strings (§6.1 rule 5), container headers (§3.2, §3.3, §3.8), the tags of metadata spans (§5.2), code spans (§6.2 rule
 * 4), and superscripts, subscripts and formulas (§4.3, §4.4).
 */

import type { Container, MetadataSpan } from '../ast.ts';
import { decodeEntity, ENTITY, normalizeLabel, UNQUOTEDVALUE } from '../reader/common.ts';
import { isTypeCharacter } from '../reader/own/fenced-containers.ts';

const C_TAB = 9;
const C_NEWLINE = 10;
const C_CARRIAGE_RETURN = 13;
const C_SPACE = 32;
const C_AMPERSAND = 38;
const C_OPEN_PAREN = 40;
const C_CLOSE_PAREN = 41;
const C_BACKSLASH = 92;
const C_BACKTICK = 96;

const reReferenceHere = new RegExp(ENTITY, 'iy');

/** What keeps a line of a paragraph from beginning a block (§6.1 rules 2 and 10). */
export const INDENTATION = '    ';

/** A value of a tag's attribute that stands without quotes (CommonMark §6.6). */
const reBareTagValue = new RegExp('^' + UNQUOTEDVALUE + '$');

/** A value of a brace group's field that stands without quotes (§3.2 "Definition", 3). */
const reBareFieldValue = /^[^ \t"'=]+$/;

export function isSpaceOrTab(code: number): boolean {
  return code === C_SPACE || code === C_TAB;
}

/** CommonMark §2.1: an ASCII punctuation character, which a backslash escapes. */
export function isAsciiPunctuation(code: number): boolean {
  return (code >= 33 && code <= 47) || (code >= 58 && code <= 64) || (code >= 91 && code <= 96) ||
    (code >= 123 && code <= 126);
}

/**
 * A link label for a comparison that no backslash escape changes: whether another character of a text is escaped is
 * decided after its brackets, and may depend on them.
 */
export function looseKey(label: string): string {
  return normalizeLabel(label.replaceAll(/\\([!-/:-@[-`{-~])/g, '$1'));
}

/** §6.4 rule 7. */
export function characterReference(codePoint: number): string {
  return `&#x${codePoint.toString(16).toUpperCase()};`;
}

/** Whether the `&` at `at` begins a character reference (CommonMark §2.5), one that stands for a character. */
export function beginsReference(text: string, at: number): boolean {
  reReferenceHere.lastIndex = at;
  const match = reReferenceHere.exec(text);
  return match !== null && decodeEntity(match[0]) !== match[0];
}

/** How the characters of a string are written that would read otherwise. */
interface StringRules {
  /** The characters that a backslash escapes wherever they stand. */
  readonly escaped: string;
  /** What an `&` that begins a character reference is written as. */
  readonly ampersand: '&amp;' | '\\&';
  /** Whether a space or tab at the start or the end is written as a character reference (§6.4 rule 4). */
  readonly keepsEdges: boolean;
  /** The character that the written text puts after the string. */
  readonly next: string;
}

/** `value` with its escapes: each `\` before an ASCII punctuation character is written `\\`. */
function writeString(value: string, { escaped, ampersand, keepsEdges, next }: StringRules): string {
  const isReferred = (at: number): boolean => {
    const code = value.charCodeAt(at);
    if (code === C_NEWLINE || code === C_CARRIAGE_RETURN) return true; // §6.4 rule 3
    return keepsEdges && isSpaceOrTab(code) && (at === 0 || at === value.length - 1);
  };
  const parts: string[] = [];
  let from = 0;
  const put = (at: number, written: string): void => {
    parts.push(value.slice(from, at), written);
    from = at + 1;
  };
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (isReferred(i)) {
      put(i, characterReference(code));
    } else if (code === C_BACKSLASH) {
      const following = i + 1 < value.length ? value.charCodeAt(i + 1) : next.charCodeAt(0);
      if (isAsciiPunctuation(following) || isReferred(i + 1)) put(i, '\\\\');
    } else if (code === C_AMPERSAND) {
      if (beginsReference(value, i)) put(i, ampersand);
    } else if (escaped.includes(value[i]!)) {
      put(i, '\\' + value[i]!);
    }
  }
  parts.push(value.slice(from));
  return parts.join('');
}

/** The longest run of the character `code` in `text`. */
export function longestRun(text: string, code: number): number {
  let longest = 0;
  let length = 0;
  for (let i = 0; i < text.length; i += 1) {
    length = text.charCodeAt(i) === code ? length + 1 : 0;
    if (length > longest) longest = length;
  }
  return longest;
}

/** The parentheses that a destination without angle brackets may nest in the reader. */
const MAX_NESTED_PARENTHESES = 32;

/** §6.2 rule 7: whether a destination stands without angle brackets. */
function isBareDestination(url: string): boolean {
  if (url === '' || url.startsWith('<')) return false;
  let open = 0;
  for (let i = 0; i < url.length; i += 1) {
    const code = url.charCodeAt(i);
    if (code <= C_SPACE || code === 0x7f) return false;
    if (code === C_OPEN_PAREN) open += 1;
    else if (code === C_CLOSE_PAREN) open -= 1;
    if (open < 0 || open > MAX_NESTED_PARENTHESES) return false;
  }
  return open === 0;
}

/** §6.2 rules 7 and 8: a destination, and a space and the title if there is one, before the character `next`. */
export function destinationAndTitle(url: string, title: string | undefined, next: string): string {
  const hasTitle = title !== undefined && title !== '';
  const rules: StringRules = { escaped: '', ampersand: '&amp;', keepsEdges: false, next: hasTitle ? ' ' : next };
  const destination = isBareDestination(url)
    ? writeString(url, rules)
    : `<${writeString(url, { ...rules, escaped: '<>', next: '>' })}>`;
  return hasTitle ? `${destination} "${writeString(title, { ...rules, escaped: '"', next: '"' })}"` : destination;
}

/** §6.1 rule 5: a fenced code block's opening and closing fence, with the info string after the first. */
export function codeFences(info: string, value: string): { readonly opening: string; readonly closing: string } {
  const character = info.includes('`') ? '~' : '`';
  const closing = character.repeat(Math.max(3, longestRun(value, character.charCodeAt(0)) + 1));
  const written = writeString(info, { escaped: '', ampersand: '&amp;', keepsEdges: true, next: '\n' });
  return { opening: closing + (written.startsWith(character) ? ' ' : '') + written, closing };
}

/** §6.2 rule 4: the fewest backticks such that the content holds no run of that length, around the content. */
export function codeSpan(value: string): string {
  const lengths = new Set<number>();
  for (let i = 0; i < value.length; i += 1) {
    const start = i;
    while (value.charCodeAt(i) === C_BACKTICK) i += 1;
    if (i > start) lengths.add(i - start);
  }
  let length = 1;
  while (lengths.has(length)) length += 1;
  const fence = '`'.repeat(length);
  const isPadded = value.startsWith('`') || value.endsWith('`') ||
    (value.startsWith(' ') && value.endsWith(' ') && /[^ ]/.test(value));
  return isPadded ? `${fence} ${value} ${fence}` : fence + value + fence;
}

/** §4.3: a superscript or subscript between its markers. */
export function raisedOrLowered(value: string, marker: '^' | '~'): string {
  const parts = [marker as string];
  for (const character of value) {
    parts.push(character === ' ' || character === '\\' || character === marker ? '\\' + character : character);
  }
  parts.push(marker);
  return parts.join('');
}

/** The title of a header, before the character `next`; `escaped` are the characters it always escapes. */
function headerTitle(title: string, escaped: string, next: string): string {
  return writeString(title, { escaped, ampersand: '\\&', keepsEdges: true, next });
}

/** §3.2 rule 4: the brace group of a container, or the empty text. */
function braceGroup({ id, attrs }: Container): string {
  const fields = id === undefined ? [] : ['#' + id];
  for (const [key, value] of Object.entries(attrs ?? {})) {
    fields.push(`${key}=${reBareFieldValue.test(value) ? value : `"${value.replace(/[\\"]/g, '\\$&')}"`}`);
  }
  return fields.length === 0 ? '' : `{${fields.join(' ')}}`;
}

/** §3.2 rules 1 to 4: the parts of a container's header, each after 1 space. */
export function containerHeader(container: Container): string {
  const { containerType, title } = container;
  const group = braceGroup(container);
  const parts: string[] = [];
  if (containerType !== undefined) parts.push(containerType);
  if (title !== undefined && title !== '') {
    const written = headerTitle(title, '{', group === '' ? '\n' : ' ');
    // 3. A title without a type before it must not read as one.
    const readsAsType = containerType === undefined && isTypeCharacter(written.codePointAt(0)!);
    parts.push(readsAsType ? '\\' + written : written);
  }
  if (group !== '') parts.push(group);
  return parts.join(' ');
}

/** §3.8 rule 1: the first line of an alert. */
export function alertMarkerLine({ containerType, title }: Container): string {
  const marker = `[!${containerType!.toUpperCase()}]`;
  return title === undefined || title === '' ? marker : `${marker} ${headerTitle(title, '', '\n')}`;
}

/** The value of a tag's attribute with the references §5.2 and §6.4 rule 3 ask for. */
function tagValue(value: string): string {
  return value.replace(/[&\n\r]/g, (character, at: number) => {
    if (character !== '&') return characterReference(character.charCodeAt(0));
    return beginsReference(value, at) ? '&amp;' : character;
  });
}

/** §5.2: the opening tag of a metadata span; the `</m>` follows its children. */
export function metadataOpener({ kind, attrs }: Pick<MetadataSpan, 'kind' | 'attrs'>): string {
  const parts = ['<m'];
  if (kind !== undefined) parts.push(kind);
  const fields = Object.entries(attrs ?? {});
  for (const [index, [name, value]] of fields.entries()) {
    const written = tagValue(value);
    // A `/` before the `>` would close the tag itself.
    const isBare = reBareTagValue.test(value) && !(index === fields.length - 1 && value.endsWith('/'));
    if (isBare) parts.push(`${name}=${written}`);
    else if (!value.includes('"')) parts.push(`${name}="${written}"`);
    else if (!value.includes("'")) parts.push(`${name}='${written}'`);
    else parts.push(`${name}="${written.replaceAll('"', '&quot;')}"`);
  }
  return parts.join(' ') + '>';
}
