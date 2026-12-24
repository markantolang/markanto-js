// Ported from commonmark.js 0.31.2, lib/common.js.
//
// Copyright (c) 2014, John MacFarlane
//
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
// following conditions are met:
//
//     * Redistributions of source code must retain the above copyright notice, this list of conditions and the
//       following disclaimer.
//
//     * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
//       following disclaimer in the documentation and/or other materials provided with the distribution.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
// INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
// SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
// SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
// WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE
// USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
//
// Changes from the original: `normalizeURI` and `escapeXml` are left out, because the tree keeps a URL as written
// after decoding (spec §7.1) and the reader renders nothing. Entities decode through the table in `data/` instead of
// the `entities` package, numeric references as CommonMark §2.5 says. Whitespace in a tag is spaces, tabs and line
// endings (CommonMark §6.6), not JavaScript's `\s`. `normalizeLabel` joins here from inlines.js, so that footnotes
// share it, and folds case by the Unicode 18.0.0 table (spec §2.4).

import names from '../../data/html-named-character-references-v0.1.0.json' with { type: 'json' };
import { foldCase } from './unicode.ts';

const C_BACKSLASH = 92;

export const ENTITY = '&(?:#x[a-f0-9]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});';

const WHITESPACE = '[ \\t\\n]';
const TAGNAME = '[A-Za-z][A-Za-z0-9-]*';
const ATTRIBUTENAME = '[a-zA-Z_:][a-zA-Z0-9:._-]*';
export const UNQUOTEDVALUE = "[^\"'=<>`\\x00-\\x20]+";
const SINGLEQUOTEDVALUE = "'[^']*'";
const DOUBLEQUOTEDVALUE = '"[^"]*"';
const ATTRIBUTEVALUE = '(?:' + UNQUOTEDVALUE + '|' + SINGLEQUOTEDVALUE + '|' + DOUBLEQUOTEDVALUE + ')';
/** An attribute: its name, and its value as written, with its quotes, if it has one, each in a group after `open`. */
function attributePattern(open: '(' | '(?:'): string {
  return WHITESPACE + '+' + open + ATTRIBUTENAME + ')(?:' + WHITESPACE + '*=' + WHITESPACE + '*' + open +
    ATTRIBUTEVALUE + '))?';
}
/** An attribute with two groups: its name, and its value if it has one. */
export const ATTRIBUTE_PARTS = attributePattern('(');
// Its groups do not capture: with captures to keep for each attribute, a regex engine gives up at a shorter tag.
export const OPENTAG = '<' + TAGNAME + '(?:' + attributePattern('(?:') + ')*' + WHITESPACE + '*/?>';
export const CLOSETAG = '</' + TAGNAME + WHITESPACE + '*[>]';

const reBackslashOrAmp = /[\\&]/;

export const ESCAPABLE = '[!"#$%&\'()*+,./:;<=>?@[\\\\\\]^_`{|}~-]';

const reEntityOrEscapedChar = new RegExp('\\\\' + ESCAPABLE + '|' + ENTITY, 'gi');

const reEntity = new RegExp(ENTITY, 'gi');

const namedReferences: Readonly<Record<string, string>> = names;

/** The text an entity or numeric character reference stands for, or the reference itself when it names nothing. */
export function decodeEntity(reference: string): string {
  const body = reference.slice(1, -1);
  if (body.charCodeAt(0) !== 0x23) return Object.hasOwn(namedReferences, body) ? namedReferences[body]! : reference;
  const hexadecimal = body.charCodeAt(1) === 0x78 || body.charCodeAt(1) === 0x58;
  const codePoint = Number.parseInt(body.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
  // CommonMark §2.5: an invalid code point, and U+0000, become U+FFFD.
  const valid = codePoint > 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff);
  return String.fromCodePoint(valid ? codePoint : 0xfffd);
}

function unescapeChar(s: string): string {
  return s.charCodeAt(0) === C_BACKSLASH ? s.charAt(1) : decodeEntity(s);
}

/** Replace entities and backslash escapes with literal characters. */
export function unescapeString(s: string): string {
  return reBackslashOrAmp.test(s) ? s.replace(reEntityOrEscapedChar, unescapeChar) : s;
}

/** Replace entities with the characters they stand for; a backslash stays, as in the value of an HTML attribute. */
export function decodeReferences(s: string): string {
  return s.replace(reEntity, decodeEntity);
}

const reLabelSpace = /[ \t\r\n]+/g;

/**
 * Normalise a link label without its brackets (CommonMark §4.7): fold case, strip leading and trailing spaces, tabs
 * and line endings, and collapse each inner run of them to one space.
 */
export function normalizeLabel(label: string): string {
  return foldCase(label).replace(reLabelSpace, ' ').replace(/^ | $/g, '');
}
