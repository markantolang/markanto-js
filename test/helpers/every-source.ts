/** Every recorded, enumerated and seeded input of the tests: what a property of all readings is checked over. */

import {
  attributionSources, blockIdSources, colonFenceSources, definitionListSources, linedContainerSources,
} from './block-reference-sources.ts';
import { delimiterSources, metadataSources } from './inline-reference-sources.ts';
import { pieceSources } from './piece-sources.ts';
import { readComrakRecordings, recordedInputs, recordingSets } from './recordings.ts';

export function* everySource(): Iterable<string | Uint8Array> {
  for (const set of recordingSets) for (const { bytes } of recordedInputs(set)) yield bytes;
  for (const { source } of readComrakRecordings()) yield source;
  for (const { enumerated, seeded } of [delimiterSources(), metadataSources()]) {
    yield* enumerated;
    yield* seeded;
  }
  yield* attributionSources();
  yield* blockIdSources();
  yield* colonFenceSources();
  yield* definitionListSources();
  yield* linedContainerSources();
  yield* pieceSources();
}
