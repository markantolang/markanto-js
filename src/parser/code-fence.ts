import { isAsciiBlankCode, isUnicodeWhitespace } from './inline/unicode.ts';
import type { InlineWork } from './inline/work.ts';

export function codeLanguageProblem(lang: string | undefined, work?: InlineWork): string | null {
  if (lang === undefined) return null;
  work?.step(lang.length);
  // Client trees can put either value in CodeBlock.lang. The reader handles empty info and math fences separately.
  if (!lang.length || lang === 'math') return 'invalid code language';
  for (const char of lang) {
    if (char === '`') return 'remove the backtick from the code fence language';
    const code = char.codePointAt(0)!;
    if (isUnicodeWhitespace(code)) {
      const point = code.toString(16).toUpperCase().padStart(4, '0');
      return `U+${point} in the code fence language: separate language and meta with an ASCII space`;
    }
  }
  return null;
}

export function validCodeMeta(lang: string | undefined, meta: string | undefined, work?: InlineWork): boolean {
  if (meta === undefined) return true;
  work?.step(meta.length);
  return lang !== undefined && meta.length > 0 && !/[`\r\n]/u.test(meta) &&
    !isAsciiBlankCode(meta.charCodeAt(0)) && !isAsciiBlankCode(meta.charCodeAt(meta.length - 1));
}
