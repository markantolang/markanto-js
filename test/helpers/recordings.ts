/** The recorded oracle readings of test/oracle/recordings, by set. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

export function readRecordings(set: (typeof recordingSets)[number]): Recording[] {
  const path = join(import.meta.dirname, '../oracle/recordings', `${set}.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Recording[];
}

/** The recorded input as bytes. */
export function bytesOf(recording: Recording): Uint8Array {
  if (recording.source !== undefined) return new TextEncoder().encode(recording.source);
  if (recording.sourceBase64 === undefined) throw new Error(`recording ${recording.id} has no source`);
  return new Uint8Array(Buffer.from(recording.sourceBase64, 'base64'));
}
