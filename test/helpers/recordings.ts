/**
 * The recorded oracle readings of test/oracle/recordings, by set, and the inputs of each set from the files they come
 * from, which scripts/record-oracles.ts records.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { headingIdsOnly, withoutHeadingIds } from '../oracle/corpus-own-blocks.ts';
import { generator } from './generator.ts';
import { extractExamples } from './spec-examples.ts';

export interface Recording {
  readonly id: string;
  readonly source?: string;
  readonly sourceBase64?: string;
  /** cmark-gfm's XML of the input. */
  readonly cmarkGfm: string;
  /** commonmark.js's XML of the input. */
  readonly commonmarkJs: string;
}

export const recordingSets = ['commonmark-0.31.2', 'gfm-spec', 'gfm-extensions', 'gfm-regression', 'spec-examples',
  'corpus-realistic'] as const;

export type RecordingSet = (typeof recordingSets)[number];

export function readRecordings(set: RecordingSet): Recording[] {
  const path = join(import.meta.dirname, '../oracle/recordings', `${set}.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Recording[];
}

/** The recorded input as bytes. */
export function bytesOf(recording: Recording): Uint8Array {
  if (recording.source !== undefined) return new TextEncoder().encode(recording.source);
  if (recording.sourceBase64 === undefined) throw new Error(`recording ${recording.id} has no source`);
  return new Uint8Array(Buffer.from(recording.sourceBase64, 'base64'));
}

export interface RecordedInput {
  readonly id: string;
  readonly bytes: Uint8Array;
}

const root = join(import.meta.dirname, '../..');

function suiteInputs(file: string, prefix: string): RecordedInput[] {
  const examples = JSON.parse(readFileSync(join(root, 'test/compat/data', file), 'utf8')) as
    { markdown: string; example: number }[];
  return examples.map((example) => ({ id: `${prefix}-${example.example}`, bytes: new TextEncoder().encode(example.markdown) }));
}

/** The inputs of a set, in order, from the files they come from. */
export function recordedInputs(set: RecordingSet): RecordedInput[] {
  switch (set) {
    case 'commonmark-0.31.2': return suiteInputs('commonmark-0.31.2.json', 'cm');
    case 'gfm-spec': return suiteInputs('gfm-0.29.0.gfm.14-spec.json', 'gfm');
    case 'gfm-extensions': return suiteInputs('gfm-0.29.0.gfm.14-extensions.json', 'gfm-extensions');
    case 'gfm-regression': return suiteInputs('gfm-0.29.0.gfm.14-regression.json', 'gfm-regression');
    case 'spec-examples':
      return extractExamples(readFileSync(join(root, 'vendor/spec/spec.md'), 'utf8'))
        .map((example) => ({ id: example.id, bytes: example.source }));
    case 'corpus-realistic': {
      const directory = join(root, 'test/corpus-realistic');
      const files = readdirSync(directory).filter((name) => name.endsWith('.md') && name !== 'README.md').sort()
        .map((name) => ({ id: name, bytes: new Uint8Array(readFileSync(join(directory, name))) }));
      const stripped = headingIdsOnly.map((name) => ({
        id: `${name} without heading IDs`,
        bytes: new TextEncoder().encode(withoutHeadingIds(readFileSync(join(directory, name), 'utf8'))),
      }));
      return [...files, ...stripped];
    }
  }
}

/**
 * The profiles in which comrak 1.2.0, a reader of the same rules by another hand, reads the inline delimiters of spec
 * chapter 4. comrak reads a run of 1 `~` as Pandoc's subscript, not as §4.3 does, and applies the CJK-friendly
 * flanking of §4.5 to `==` and `++` as well, which §4.2 does not. So no input holds a run of 1 `~`; the profile `cjk`
 * (`*`, `_` and `~~` with CJK-friendly flanking) holds no `=` and no `+`, and the profile `highlight` (`==`, `++`,
 * `*` and `~~` with CommonMark's flanking) no character beyond U+00FF.
 */
export const comrakProfiles = ['cjk', 'highlight'] as const;

export type ComrakProfile = (typeof comrakProfiles)[number];

export interface ComrakInput {
  readonly id: string;
  readonly profile: ComrakProfile;
  readonly source: string;
}

export interface ComrakRecording extends ComrakInput {
  /** comrak's XML of the input. */
  readonly comrak: string;
}

export function readComrakRecordings(): ComrakRecording[] {
  const path = join(import.meta.dirname, '../oracle/recordings/comrak-delimiters.json');
  return JSON.parse(readFileSync(path, 'utf8')) as ComrakRecording[];
}

const singleTilde = /(?:^|[^~])~(?:[^~]|$)/u;

/** Whether a source stays inside a profile's alphabet. */
export function fitsComrakProfile(source: string, profile: ComrakProfile): boolean {
  if (singleTilde.test(source)) return false;
  if (profile === 'cjk') return !/[=+]/u.test(source);
  return [...source].every((character) => character.codePointAt(0)! <= 0xff);
}

// The text around and between delimiter runs. The text variation selector U+FE0E and the ideographic variation
// selector U+E0100 follow what stands before them; U+2018 U+FE01 is a CJK ambiguous punctuation sequence; U+1F600 is
// wide but an emoji presentation character.
const comrakText: Readonly<Record<ComrakProfile, readonly string[]>> = {
  cjk: ['a', 'b', '本', '한', '正', ' ', '(', ')', '.', '!', '，', '「', '」', '。', '\u{FE0E}', '\u{2018}\u{FE01}',
    '\u{E0100}', '\u{1F600}', '\nb'],
  highlight: ['a', 'b', 'C', '4', ' ', '(', ')', '.', '!', ',', '\nb'],
};

// A run of 1 `~` cannot arise: `~` comes only in pairs. `=`, `===`, `+` and `+++` are runs that stay text (§4.2);
// `==` and `++` come twice as often as the others.
const comrakDelimiters: Readonly<Record<ComrakProfile, readonly string[]>> = {
  cjk: ['*', '**', '***', '_', '__', '~~'],
  highlight: ['==', '==', '++', '++', '*', '**', '~~', '=', '===', '+', '+++'],
};

const comrakSeeds: Readonly<Record<ComrakProfile, number>> = { cjk: 20261221, highlight: 20261222 };

const generatedPerProfile = 1000;

// A line is a letter, so that no line opens a block, then pieces. A piece is text, or a pair: an opening run, pieces
// and a closing run, the same run three times in four and another one else, so that pairs match, nest and cross. The
// text beside each run varies, so that each flanking case comes up.
function generatedLines(profile: ComrakProfile): string[] {
  const next = generator(comrakSeeds[profile]);
  const pick = (choices: readonly string[]) => choices[next() % choices.length]!;
  const text = () => pick(comrakText[profile]) + (next() % 2 === 0 ? pick(comrakText[profile]) : '');
  const piece = (depth: number): string => {
    if (depth === 0 || next() % 3 === 0) return text();
    const opening = pick(comrakDelimiters[profile]);
    const closing = next() % 4 === 0 ? pick(comrakDelimiters[profile]) : opening;
    const inner = Array.from({ length: 1 + (next() % 2) }, () => piece(depth - 1)).join('');
    return `${opening}${inner}${closing}`;
  };
  return Array.from({ length: generatedPerProfile }, () => {
    const pieces = Array.from({ length: 1 + (next() % 3) }, () => `${text()}${piece(2)}`).join('');
    return `a${pieces}${text()}\n`;
  });
}

/** The examples of §4.1, §4.2 and §4.5 that fit a profile, then the generated lines of each profile, in order. */
export function comrakInputs(): ComrakInput[] {
  const examples = extractExamples(readFileSync(join(root, 'vendor/spec/spec.md'), 'utf8'))
    .filter((example) => ['4.1', '4.2', '4.5'].includes(example.section))
    .map((example) => ({ id: example.id, source: new TextDecoder().decode(example.source) }));
  return comrakProfiles.flatMap((profile) => [
    ...examples.filter((example) => fitsComrakProfile(example.source, profile))
      .map((example) => ({ id: `${profile}/${example.id}`, profile, source: example.source })),
    ...generatedLines(profile).map((source, index) => ({ id: `${profile}/generated-${index + 1}`, profile, source })),
  ]);
}
