import { InternalRangeError } from './internal-range-error.ts';
import { DEFAULT_MAX_MATRIX_SLOTS, DEFAULT_MAX_PREFIX_UNITS, DEFAULT_MAX_TOTAL_MATRIX_SLOTS, HARD_MAX_MATRIX_SLOTS, type ResourceBudget } from '../ast.ts';
import { diagnostic } from '../diagnostics.ts';

function limit(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function requestedMatrixSlots(budget?: ResourceBudget): number {
  return limit(budget?.maxMatrixSlots, DEFAULT_MAX_MATRIX_SLOTS);
}

export function matrixSlotLimit(budget?: ResourceBudget): number {
  return Math.min(requestedMatrixSlots(budget), HARD_MAX_MATRIX_SLOTS);
}

export function totalMatrixLimit(budget?: ResourceBudget): number {
  return limit(budget?.maxTotalMatrixSlots, Math.max(DEFAULT_MAX_TOTAL_MATRIX_SLOTS, requestedMatrixSlots(budget)));
}

export function prefixLimit(budget?: ResourceBudget): number {
  return limit(budget?.maxPrefixUnits, DEFAULT_MAX_PREFIX_UNITS);
}

export class ResourceExceeded extends Error {}

export function checkMatrixSlots(largest: number, total: number, perGridLimit: number, totalLimit: number): void {
  if (largest > perGridLimit) {
    throw new ResourceExceeded(perGridLimit === HARD_MAX_MATRIX_SLOTS
      ? 'Grid exceeds the hard ceiling for maxMatrixSlots' : 'Grid exceeds maxMatrixSlots');
  }
  if (total > totalLimit) throw new ResourceExceeded('Grid exceeds maxTotalMatrixSlots');
}

/** A refused string, typed array or traversal allocation is an operational failure. */
export function resourceFailure(error: unknown) {
  if (error instanceof InternalRangeError) throw error;
  if (!(error instanceof ResourceExceeded || error instanceof RangeError ||
    error instanceof Error && error.name === 'OutOfMemoryError')) throw error;
  return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: error.message })] } as const;
}

/**
 * The result of a step that a verdict does not wait for, or undefined when the host refuses the step. The verdict
 * stands either way. An implementation fault still throws.
 */
export function attempt<T>(step: () => T): T | undefined {
  try {
    return step();
  } catch (error) {
    resourceFailure(error);
    return undefined;
  }
}
