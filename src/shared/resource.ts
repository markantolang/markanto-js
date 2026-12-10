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

/** A budget that ran out, or a string, typed array or traversal allocation that the host refused. */
export function isResourceFailure(error: unknown): error is Error {
  if (error instanceof InternalRangeError) return false;
  return error instanceof ResourceExceeded || error instanceof RangeError ||
    error instanceof Error && error.name === 'OutOfMemoryError';
}

/** Such a failure is an operational result. Every other error is thrown on. */
export function resourceFailure(error: unknown) {
  if (!isResourceFailure(error)) throw error;
  return { status: 'resource', diagnostics: [diagnostic('resource', 'error', { message: error.message })] } as const;
}
