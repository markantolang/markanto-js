import type { InlineWork } from './work.ts';

/** In literal content a cell decodes each backslash-pipe once, from the left (§12.3). */
export function decodeCellPipes(value: string, work: InlineWork): string {
  work.step(value.length);
  return value.replaceAll('\\|', '|');
}

/** These inline values preserve literal backslashes. In a row there is no way
 * to put one directly before a pipe without changing the cut (§12.3). */
export function cellLiteralProblem(type: string, value: string): string | null {
  if (!value.includes('\\|')) return null;
  let name: string;
  switch (type) {
    case 'inlineCode': name = 'code span'; break;
    case 'inlineMath': name = 'math span'; break;
    case 'autolink': name = 'autolink'; break;
    case 'sup': name = 'superscript'; break;
    case 'sub': name = 'subscript'; break;
    default: return null;
  }
  return `a backslash directly before a pipe has no spelling in a table cell's ${name}`;
}
