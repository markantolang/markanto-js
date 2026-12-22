/**
 * The files of test/corpus-realistic/ that leave the oracle comparison: each reads with one of Markanto's own
 * constructs of spec chapters 3 to 5, which cmark-gfm reads as CommonMark, so that its tree differs. For each file, the
 * warnings it reads with, as `code line`, in the order of the reading.
 *
 * The oracle test checks that each file holds such a construct and reads with these warnings, and that a file which
 * reads as cmark-gfm again goes back to the comparison; test/spec/range-properties.test.ts checks its ranges.
 */

export const corpusOwnBlocks: Readonly<Record<string, readonly string[]>> = {
  // Heading IDs.
  'aenderungsprotokoll.md': [],
  // Heading IDs, math blocks and inline math.
  'forschungsbericht-lang.md': [],
  // Heading IDs, a fenced container, metadata spans and inline math.
  'glossar-mit-querverweisen.md': [],
  // Heading IDs and a fenced container.
  'handbuch-mehrseitig-teil-1.md': [],
  // Heading IDs.
  'handbuch-mehrseitig-teil-2.md': [],
  // Heading IDs, a fenced container, metadata spans and a video.
  'konferenz-programm.md': [],
  // An image block.
  'legacy-import-commonmark-stil.md': [],
  // Heading IDs, fenced containers, image blocks and an audio.
  'produktkatalog-mit-galerien.md': [],
  // Heading IDs.
  'referenzlinks-und-fussnoten.md': [],
  // Heading IDs, a fenced container that a block-ID line names, image blocks and a video.
  'reisebericht-mit-galerie.md': [],
  // Heading IDs, image blocks, a metadata span, an audio and a video; without the IDs, the others stay.
  'rezept-mit-medien.md': [],
  'rezept-mit-medien.md without heading IDs': [],
  // Heading IDs.
  'technische-doku.md': [],
  // Heading IDs, a math block and inline math.
  'wissenschaftlicher-artikel.md': [],
};

/**
 * The files above whose only own block of spec chapter 3 is a heading's line-end ID. Each comes back into the comparison
 * once more, as its source without those IDs (`withoutHeadingIds`), so that cmark-gfm checks the rest of its reading;
 * one that also holds inlines or resources of chapters 4 and 5 leaves it again, with an entry of its own above.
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
