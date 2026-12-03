/**
 * What both example forms of the pilot share: the record an executable example is read into, and the line scan that
 * finds the marked fences of a specification.
 *
 * An executable example is a fenced code block with the info token `markanto-example`. The two forms differ only in
 * the body of that fence: `dot-form.ts` reads source, a line with `.`, and an outcome; `json-form.ts` reads one JSON
 * record in the shape of a conformance fixture.
 *
 * The scan reads lines and needs no Markanto parser, as the extractor of CommonMark's `spec.txt` needs no Markdown
 * parser: an implementation that cannot read the whole specification yet can still run its examples. It relies on
 * the specification being canonical Markanto (the dogfood check): backtick fences only, a closing fence exactly as
 * long and as far indented as its opener.
 */

export const EXAMPLE_INFO_TOKEN = 'markanto-example';

/** A diagnostic as the specification states it (7.8): two independent axes, no wording. */
export interface DiagnosticKind {
  readonly category: string;
  readonly severity: string;
}

/** What one mode does with the source, in the shape a conformance fixture states it. */
export type ModeExpectation =
  | { readonly valid: true; readonly canonical: string; readonly diagnostics?: readonly DiagnosticKind[] }
  | { readonly valid: false; readonly diagnostics: readonly DiagnosticKind[] };

export interface SpecExample {
  /** The id of the conformance fixture that holds this example's semantic AST. */
  readonly id: string;
  /** The number of the nearest numbered heading above the fence, or that heading's text where it has no number. */
  readonly section: string;
  /** One-based lines of the opening and of the closing fence. */
  readonly firstLine: number;
  readonly lastLine: number;
  readonly source: string;
  readonly expect: { readonly normal: ModeExpectation; readonly strict: ModeExpectation };
  /** Only the JSON form carries the tree; the dot form leaves it to the fixture. */
  readonly semanticAst?: unknown;
}

export interface ExampleFence {
  readonly section: string;
  readonly firstLine: number;
  readonly lastLine: number;
  /** The lines between the opening and the closing fence. */
  readonly body: readonly string[];
}

/** Says where a malformed example stands, in the words a failed example uses. */
export function malformed(fence: ExampleFence, message: string): Error {
  return new Error(`example in section ${fence.section}, lines ${fence.firstLine}-${fence.lastLine}: ${message}`);
}

/** Every `markanto-example` fence of a specification, in order. Other fences are skipped whole. */
export function exampleFences(specSource: string): ExampleFence[] {
  const lines = specSource.split('\n');
  const fences: ExampleFence[] = [];
  let section = '';
  let lineIndex = 0;
  while (lineIndex < lines.length) {
    const line = lines[lineIndex]!;
    const heading = /^#{1,6} (.+)$/.exec(line);
    // `## 7. Parser …` names section 7, `#### 10.5.1 Direct link …` section 10.5.1, as scripts/audit-corpus.mjs reads them.
    if (heading) section = /^(\d+(?:\.\d+)*[a-z]?)\.?\s/.exec(heading[1]!)?.[1] ?? heading[1]!;
    // An info string holds no backtick (2.4): a line with a later backtick opens an inline code span, not a fence.
    const opener = /^( *)(`{3,})([^`]*)$/.exec(line);
    if (!opener) {
      lineIndex += 1;
      continue;
    }
    const closer = opener[1]! + opener[2]!;
    const closerIndex = lines.indexOf(closer, lineIndex + 1);
    if (closerIndex < 0) throw new Error(`line ${lineIndex + 1}: the fence is not closed`);
    if (opener[3] === EXAMPLE_INFO_TOKEN) {
      if (opener[1] !== '') throw new Error(`line ${lineIndex + 1}: a ${EXAMPLE_INFO_TOKEN} fence starts at column 0`);
      fences.push({ section, firstLine: lineIndex + 1, lastLine: closerIndex + 1, body: lines.slice(lineIndex + 1, closerIndex) });
    }
    lineIndex = closerIndex + 1;
  }
  return fences;
}

/** Reads every marked example of a specification with one form's reader. An id names one example. */
export function readExamples(specSource: string, readExample: (fence: ExampleFence) => SpecExample): SpecExample[] {
  const examples = exampleFences(specSource).map(readExample);
  const seen = new Map<string, SpecExample>();
  for (const example of examples) {
    const earlier = seen.get(example.id);
    if (earlier) throw new Error(`example id ${example.id} stands twice: lines ${earlier.firstLine} and ${example.firstLine}`);
    seen.set(example.id, example);
  }
  return examples;
}
