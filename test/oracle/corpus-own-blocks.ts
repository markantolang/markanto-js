/**
 * The files of test/corpus-realistic/ that leave the oracle comparison (decision 4 of build 2a): each reads with one
 * of Markanto's own blocks of spec chapter 3, which cmark-gfm reads as CommonMark, so that its tree differs. For each
 * file, the warnings it reads with, as `code line`, in the order of the reading.
 *
 * The oracle test checks that each file holds such a block and reads with these warnings, and that a file which reads
 * as cmark-gfm again goes back to the comparison; test/spec/range-properties.test.ts checks its ranges.
 */

export const corpusOwnBlocks: Readonly<Record<string, readonly string[]>> = {
  // Heading IDs.
  'aenderungsprotokoll.md': [],
  // Heading IDs and math blocks.
  'forschungsbericht-lang.md': [],
  // Heading IDs and a fenced container.
  'glossar-mit-querverweisen.md': [],
  // Heading IDs and a fenced container.
  'handbuch-mehrseitig-teil-1.md': [],
  // Heading IDs.
  'handbuch-mehrseitig-teil-2.md': [],
  // Heading IDs and a fenced container.
  'konferenz-programm.md': [],
  // Heading IDs and fenced containers.
  'produktkatalog-mit-galerien.md': [],
  // Heading IDs.
  'referenzlinks-und-fussnoten.md': [],
  // Heading IDs and a fenced container that a block-ID line names.
  'reisebericht-mit-galerie.md': [],
  // Heading IDs.
  'rezept-mit-medien.md': [],
  // Heading IDs.
  'technische-doku.md': [],
  // Heading IDs and a math block.
  'wissenschaftlicher-artikel.md': [],
};

/**
 * The files above whose only own block is a heading's line-end ID. Each comes back into the comparison once more, as
 * its source without those IDs (`withoutHeadingIds`), so that cmark-gfm checks the rest of its reading.
 */
export const headingIdsOnly: readonly string[] = [
  'aenderungsprotokoll.md',
  'handbuch-mehrseitig-teil-2.md',
  'referenzlinks-und-fussnoten.md',
  'rezept-mit-medien.md',
  'technische-doku.md',
];

/** A source without the line-end IDs of its ATX headings: `## Title {#id}` becomes `## Title`. */
export function withoutHeadingIds(source: string): string {
  return source.replace(/^(#{1,6} .*?) \{#[\w-]+\}$/gm, '$1');
}
