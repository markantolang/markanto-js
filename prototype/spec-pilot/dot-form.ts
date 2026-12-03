/**
 * The extractor for the dot form, after the examples of CommonMark's `spec.txt` (source, a line with `.`, the
 * expected output), with what Markanto has to state instead of HTML: what both modes do.
 *
 *   ```markanto-example
 *   inline.label.wrapper-hides-close      the id
 *   [a <i>b] c</i> d](u)                  the source, one line or several
 *   .
 *   normal mode only, written:            the outcome
 *   [a *b\] c* d](u)                      the canonical bytes, where the outcome has any
 *   ```
 *
 * One outcome line states both modes, because the specification ties them together: strict mode accepts exactly
 * canonical Markanto (7.2), and it rejects every other accepted surface as `noncanonical`/`error` (7.8).
 *
 *   canonical                     both modes accept the source, and the formatter writes it as it stands
 *   normal mode only, written:    normal mode accepts it and the formatter writes the lines that follow;
 *                                 strict mode rejects it as noncanonical/error
 *   <category> error              both modes reject it with that diagnostic, as in `syntax error`
 *
 * Source and written bytes are the lines as they stand, each ended by one LF. The form therefore cannot hold a line
 * that is exactly `.`, bytes that do not end in LF, or a CR; `writeDotExample` says so for a record it cannot state.
 */
import { isDeepStrictEqual } from 'node:util';

import { EXAMPLE_INFO_TOKEN, malformed, readExamples } from './examples.ts';
import type { ExampleFence, ModeExpectation, SpecExample } from './examples.ts';

const SEPARATOR = '.';
const CANONICAL = 'canonical';
const NORMAL_MODE_ONLY = 'normal mode only, written:';
const ERROR = /^([a-z]+) error$/;

export function extractDotExamples(specSource: string): SpecExample[] {
  return readExamples(specSource, readDotExample);
}

function readDotExample(fence: ExampleFence): SpecExample {
  const [id, ...rest] = fence.body;
  if (id === undefined || !/^\S+$/.test(id)) throw malformed(fence, 'the first line is the example id, one word');
  const separators = rest.filter((line) => line === SEPARATOR).length;
  if (separators !== 1) throw malformed(fence, `one line with \`.\` separates source and outcome, found ${separators}`);
  const separatorIndex = rest.indexOf(SEPARATOR);
  const sourceLines = rest.slice(0, separatorIndex);
  if (sourceLines.length === 0) throw malformed(fence, 'no source line before the `.`');
  const [outcome, ...writtenLines] = rest.slice(separatorIndex + 1);
  if (outcome === undefined) throw malformed(fence, 'no outcome line after the `.`');
  const source = linesToBytes(sourceLines);
  return {
    id,
    section: fence.section,
    firstLine: fence.firstLine,
    lastLine: fence.lastLine,
    source,
    expect: readOutcome(fence, source, outcome, writtenLines),
  };
}

function readOutcome(fence: ExampleFence, source: string, outcome: string, writtenLines: readonly string[]): SpecExample['expect'] {
  if (outcome === NORMAL_MODE_ONLY) {
    if (writtenLines.length === 0) throw malformed(fence, `no written line after \`${NORMAL_MODE_ONLY}\``);
    return {
      normal: { valid: true, canonical: linesToBytes(writtenLines) },
      strict: { valid: false, diagnostics: [{ category: 'noncanonical', severity: 'error' }] },
    };
  }
  if (writtenLines.length > 0) throw malformed(fence, `only \`${NORMAL_MODE_ONLY}\` is followed by lines`);
  if (outcome === CANONICAL) {
    const accepted: ModeExpectation = { valid: true, canonical: source };
    return { normal: accepted, strict: accepted };
  }
  const error = ERROR.exec(outcome);
  if (!error) throw malformed(fence, `unknown outcome \`${outcome}\``);
  const rejected: ModeExpectation = { valid: false, diagnostics: [{ category: error[1]!, severity: 'error' }] };
  return { normal: rejected, strict: rejected };
}

function linesToBytes(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join('');
}

/** The fence that states a record in the dot form, or the reason why the form cannot state it. */
export function writeDotExample(record: Pick<SpecExample, 'id' | 'source' | 'expect'>): { readonly fence: string } | { readonly reason: string } {
  const { normal, strict } = record.expect;
  const outcome = outcomeLine(record.source, normal, strict);
  if (outcome === undefined) {
    const warned = normal.valid && (normal.diagnostics ?? []).length > 0;
    return { reason: warned ? 'a warning for an accepted source, which no outcome line states' : 'an outcome that no outcome line states' };
  }
  const written = outcome === NORMAL_MODE_ONLY && normal.valid ? [normal.canonical] : [];
  for (const bytes of [record.source, ...written]) {
    if (bytes.includes('\r') || !isUtf8Text(bytes)) return { reason: 'a CR or a lone surrogate, which no line of a specification holds' };
    if (!bytes.endsWith('\n')) return { reason: 'bytes that do not end in LF' };
    if (bytesToLines(bytes).includes(SEPARATOR)) return { reason: 'a line that is exactly `.`' };
  }
  const body = [record.id, ...bytesToLines(record.source), SEPARATOR, outcome, ...written.flatMap(bytesToLines)];
  // The shortest fence that is longer than every backtick run of its content, as canonical Markanto writes it (2.4).
  const longestRun = Math.max(0, ...(body.join('\n').match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return { fence: `${fence}${EXAMPLE_INFO_TOKEN}\n${linesToBytes(body)}${fence}\n` };
}

/** The outcome line that states both modes of a record, where one of the three does. */
function outcomeLine(source: string, normal: ModeExpectation, strict: ModeExpectation): string | undefined {
  const accepts = (mode: ModeExpectation, canonical: string): boolean => mode.valid && mode.canonical === canonical && (mode.diagnostics ?? []).length === 0;
  const rejects = (mode: ModeExpectation, category: string): boolean =>
    !mode.valid && isDeepStrictEqual(mode.diagnostics, [{ category, severity: 'error' }]);
  if (accepts(normal, source) && accepts(strict, source)) return CANONICAL;
  if (normal.valid && accepts(normal, normal.canonical) && rejects(strict, 'noncanonical')) return NORMAL_MODE_ONLY;
  const category = normal.diagnostics?.[0]?.category ?? '';
  const line = `${category} error`;
  return rejects(normal, category) && rejects(strict, category) && ERROR.test(line) ? line : undefined;
}

function bytesToLines(bytes: string): string[] {
  return bytes.slice(0, -1).split('\n');
}

/** Whether UTF-8 holds the text as it is: a lone surrogate does not survive the encoding. */
function isUtf8Text(text: string): boolean {
  return new TextDecoder().decode(new TextEncoder().encode(text)) === text;
}
