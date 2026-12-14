import { isAsciiBlankCode, isUnicodeWhitespace } from '../parser/inline/unicode.ts';
import type { InlineWork } from '../parser/inline/work.ts';

export function validCodeLanguage(lang: string | undefined, work?: InlineWork): boolean {
  if (lang === undefined) return true;
  work?.step(lang.length);
  if (!lang.length || lang === 'math') return false;
  for (const char of lang) {
    if (char === '`' || isUnicodeWhitespace(char.codePointAt(0)!)) return false;
  }
  return true;
}

export function validCodeMeta(lang: string | undefined, meta: string | undefined, work?: InlineWork): boolean {
  if (meta === undefined) return true;
  work?.step(meta.length);
  return lang !== undefined && lang !== 'math' && meta.length > 0 && !/[`\r\n]/u.test(meta) &&
    !isAsciiBlankCode(meta.charCodeAt(0)) && !isAsciiBlankCode(meta.charCodeAt(meta.length - 1));
}
