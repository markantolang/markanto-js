// The reader's inlines in the form of the independent references' readings (test/helpers/reference-lines.ts).
import type { Inline } from '../../src/index.ts';

/** Inlines as a reference's reading writes them: a text as JSON, a break by its name, a link as `[children](url)`. */
export function writeReaderInlines(inlines: readonly Inline[]): string {
  return inlines.map((inline) => {
    if (inline.type === 'text') return JSON.stringify(inline.value);
    if (inline.type === 'softBreak' || inline.type === 'hardBreak') return inline.type;
    if (inline.type === 'link') return `[${writeReaderInlines(inline.children)}](${inline.url})`;
    throw new Error(`a ${inline.type} stands outside the references' domains`);
  }).join(' ');
}
