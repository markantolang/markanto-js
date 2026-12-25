/** Search the reader's counted work. Run in its own process so the reader loads after counting starts. */

import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { growthSources, judgeGrowth, shortenGrowth, sourceOf, nestedFootnotesUnderBlankLines } from
  '../test/helpers/growth-search.ts';
import type { Measure } from '../test/helpers/growth-search.ts';
import { nodesOf } from '../test/helpers/children.ts';
import { startWorkCounting } from '../test/helpers/measure-work.ts';

const DEFAULT_SEED = 11;
const DEFAULT_COUNT = 12_000;

/** Load the reader only after the inspector starts counting its blocks. */
export async function startReaderMeasurement(): Promise<{ measure: Measure; stop: () => Promise<void> }> {
  const counter = await startWorkCounting(new URL('../src/', import.meta.url));
  try {
    const { read, warningOrder } = await import('../src/reader/read.ts');
    return {
      async measure(source) {
        // Each non-root block needs at least one source character, or a marker that opens a list and its item.
        const { units, sorting, result } = await counter.measure(() => {
          const reading = read(source, { maxFrames: 2 * source.length + 1 });
          // The reader finds a range on demand.
          if (reading.status === 'ok') for (const node of nodesOf(reading.document)) reading.annotations.forNode(node);
          return reading;
        }, warningOrder);
        if (result.status !== 'ok') return 'resource';
        if (nestedFootnotesUnderBlankLines(source, result)) return 'excluded';
        return units - sorting;
      },
      stop: () => counter.stop(),
    };
  } catch (error) {
    await counter.stop();
    throw error;
  }
}

function integer(option: string, value: string, min: number, max: number): number {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(`${option} must be an integer from ${min} through ${max}`);
  }
  return number;
}

async function main(args: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: { count: { type: 'string', default: String(DEFAULT_COUNT) }, seed: { type: 'string', default: String(DEFAULT_SEED) } },
  });
  const count = integer('--count', values.count, 1, Number.MAX_SAFE_INTEGER);
  const seed = integer('--seed', values.seed, 0, 0x7fffffff);
  const { measure, stop } = await startReaderMeasurement();
  const tested = new Set<string>();
  const reported = new Set<string>();
  let resource = 0;
  let excluded = 0;
  let growing = 0;
  try {
    for (const shape of growthSources(seed)) {
      // The input at one and two repetitions identifies the series even when two shapes spell it alike.
      const input = JSON.stringify([sourceOf(shape, 1), sourceOf(shape, 2)]);
      if (tested.has(input)) continue;
      tested.add(input);
      const result = await judgeGrowth(shape, measure);
      if (result.status === 'resource') resource += 1;
      if (result.status === 'excluded') excluded += 1;
      if (result.status === 'growth') {
        growing += 1;
        const shorter = await shortenGrowth(shape, result, measure);
        const key = JSON.stringify([sourceOf(shorter.shape, 1), sourceOf(shorter.shape, 2)]);
        if (!reported.has(key)) {
          reported.add(key);
          const costs = shorter.judgment.samples.map(({ length, perCharacter }) => `${length} chars ${perCharacter.toFixed(2)}`);
          console.log(`growth-search seed ${seed}, source ${tested.size}: ${JSON.stringify(shorter.shape)}`);
          console.log(`  work per character: ${costs.join(', ')}`);
        }
      }
      if (tested.size === count) break;
    }
  } finally {
    await stop();
  }
  console.log(`growth-search seed ${seed}: ${tested.size} sources, ${growing} with growth (${reported.size} after shortening), ` +
    `${resource} could not be judged (resource limit), ${excluded} excluded (nested footnotes under blank lines)`);
  return growing === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`growth-search: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
