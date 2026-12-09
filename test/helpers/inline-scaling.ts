import assert from 'node:assert/strict';
import { parse } from '../../src/index.ts';
import { measureInlineWork, measureWork } from './measure-work.ts';

const STEPS_PER_UNIT = 32;
const FIXED_STEPS = 256;
const PROBES_PER_STEP = 32;

export function measuredScan<T>(run: () => T) {
  const probes = measureWork(() => measureInlineWork(run));
  assert.ok(probes.units <= PROBES_PER_STEP * probes.result.units,
    `${probes.units} native probes for ${probes.result.units} counted steps`);
  return probes.result;
}

/** The growth assertion is independent of the implementation's resource policy. */
export function measuredParse(source: string, options: Parameters<typeof parse>[1] = {}) {
  return measuredReading(source, () => parse(source, options));
}

/** The ceiling of `measuredParse` for any operation that reads `source`. */
export function measuredReading<T extends { readonly status: string }>(source: string, read: () => T) {
  const sample = measuredScan(read);
  assert.notEqual(sample.result.status, 'resource', source.slice(0, 100));
  assert.ok(sample.units <= STEPS_PER_UNIT * source.length + FIXED_STEPS,
    `${sample.units} steps for ${source.length} units: ${source.slice(0, 80)}`);
  return sample;
}

/** A fixed setup allowance cannot hide a marginal parse cost above the ceiling. */
export function assertParseGrowth(samples: { length: number; units: number }[], name: string): void {
  for (let i = 1; i < samples.length; i += 1) {
    const before = samples[i - 1]!;
    const after = samples[i]!;
    assert.ok(after.units - before.units <= STEPS_PER_UNIT * (after.length - before.length),
      `${name}: ${JSON.stringify(samples)}`);
  }
}
