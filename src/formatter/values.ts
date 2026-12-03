import type { InlineWork } from '../parser/inline/work.ts';
import { asciiOrder } from '../shared/ascii-order.ts';
import { bareAttributeCharacter, canonicalAttributes, validDestinationValue, type AttributeContext, type MKind, type ParsedAttributes } from '../parser/resources.ts';
import { scanEntity } from '../parser/inline/entities.ts';
import { isUnicodeWhitespace } from '../parser/inline/unicode.ts';

export function formatMOpen(kind: MKind | null, attrs: ParsedAttributes, context: AttributeContext, work: InlineWork, tableCell = false): string | null {
  if (!canonicalAttributes(context, attrs, work)) return null;
  const tokens: Array<{ key: string; value: string }> = [];
  if (attrs.group !== undefined) tokens.push({ key: 'group', value: attrs.group });
  if (attrs.lang !== undefined) tokens.push({ key: 'lang', value: attrs.lang });
  if (attrs.preview !== undefined) tokens.push({ key: 'preview', value: attrs.preview });
  if (attrs.dataAttrs !== undefined) {
    const keys = asciiOrder(Object.keys(attrs.dataAttrs));
    work.step(keys.length);
    for (const key of keys) {
      work.step(key.length);
      tokens.push({ key: `data-${key}`, value: attrs.dataAttrs[key]! });
    }
  }
  const rendered = tokens.map(({ key, value }) => `${key}=${encodeCellPipes(formatAttributeValue(value, work), tableCell)}`);
  const suffix = rendered.join(' ');
  return `<m${kind === null ? '' : ` ${kind}`}${suffix.length === 0 ? '' : ` ${suffix}`}>`;
}

function formatAttributeValue(value: string, work: InlineWork): string {
  work.step(value.length);
  if (value.length > 0 && [...value].every(c => bareAttributeCharacter(c.codePointAt(0)!))) return value;
  let output = '';
  work.step(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]!;
    output += character === '"' || character === '\\' ? `\\${character}` : character;
  }
  return `"${output}"`;
}

export function longestBacktickRun(value: string, work: InlineWork): number {
  work.step(value.length);
  let longest = 0;
  let current = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 0x60) {
      current += 1;
      if (current > longest) longest = current;
    } else current = 0;
  }
  return longest;
}

export function formatTitle(title: string | undefined, inTableCell: boolean | undefined, work: InlineWork): string {
  if (title === undefined) return '';
  work.step(title.length);
  let output = '';
  for (let index = 0; index < title.length; index += 1) {
    const character = title[index]!;
    const escape = character === '\\' || character === '"' ||
      character === '&' && scanEntity(title, index, title.length, work).kind === 'decoded' ||
      (inTableCell && character === '|');
    output += escape ? `\\${character}` : character;
  }
  return ` "${output}"`;
}
export function boundaryBacktickLeft(value: string, work: InlineWork): boolean {
  let i = 0;
  while (value.charCodeAt(i) === 0x20) i += 1;
  work.step(i);
  return value.charCodeAt(i) === 0x60;
}
export function boundaryBacktickRight(value: string, work: InlineWork): boolean {
  let i = value.length;
  while (value.charCodeAt(i - 1) === 0x20) i -= 1;
  work.step(value.length - i);
  return value.charCodeAt(i - 1) === 0x60;
}
export function formatDestination(value: string, inTableCell: boolean | undefined, work: InlineWork): string | null {
  work.step(2 * value.length);
  if (value.length === 0) return '<>';
  if (!validDestinationValue(value, work)) return null;
  let balance = 0;
  let balanced = true;
  let needsAngle = false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    // `<` and any Unicode whitespace (ASCII space, tab, NBSP, …) force the
    // angle form: the bare-destination scanner stops at every whitespace
    // character, so a bare surface would not round-trip (spec §10.5.1).
    if (code === 0x3c || isUnicodeWhitespace(code)) needsAngle = true;
    if (code === 0x28) balance += 1;
    else if (code === 0x29) { balance -= 1; if (balance < 0) balanced = false; }
  }
  if (balance !== 0) balanced = false;
  needsAngle ||= !balanced;
  let output = '';
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]!;
    const escape = character === '\\' ||
      character === '&' && scanEntity(value, index, value.length, work).kind === 'decoded' ||
      (needsAngle ? character === '<' || character === '>' : false) ||
      (inTableCell && character === '|');
    output += escape ? `\\${character}` : character;
  }
  return needsAngle ? `<${output}>` : output;
}

export function validOptionalTitle(value: string | undefined, work: InlineWork): boolean {
  return value === undefined || validDestinationValue(value, work);
}

export function encodeCellPipes(value: string, inTableCell: boolean): string {
  return inTableCell ? value.split('|').join('\\|') : value;
}
