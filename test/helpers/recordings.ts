/**
 * The recorded oracle readings of test/oracle/recordings, by set, and the inputs of each set from the files they come
 * from, which scripts/record-oracles.ts records.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

const gfmElements = /<(?:table|strikethrough|tasklist|<unknown>)[ >]/u;
const linkCount = (xml: string) => xml.match(/<link[ >]/gu)?.length ?? 0;

/**
 * Whether cmark-gfm's reading holds a construct of a GFM extension, which commonmark.js does not read: an element of
 * its own, or an extended autolink, a `link` element that commonmark.js's reading lacks.
 */
export function holdsGfmConstruct(recording: Recording): boolean {
  return gfmElements.test(recording.cmarkGfm) || linkCount(recording.cmarkGfm) > linkCount(recording.commonmarkJs);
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
      return readdirSync(directory).filter((name) => name.endsWith('.md') && name !== 'README.md').sort()
        .map((name) => ({ id: name, bytes: new Uint8Array(readFileSync(join(directory, name))) }));
    }
  }
}
