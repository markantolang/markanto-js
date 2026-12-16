import { InternalRangeError } from './internal-range-error.ts';
import { DEFAULT_MAX_FRAMES, type ResourceBudget } from '../ast.ts';

/** The limits of one reading, with the defaults filled in. */
export interface Limits {
  readonly maxNodes: number;
  readonly maxFrames: number;
  readonly maxSourceBytes: number;
}

/** A limit the caller gave, or the default; a limit that is no number of 0 or more is the caller's error. */
function limit(budget: ResourceBudget, name: keyof ResourceBudget, fallback: number): number {
  const value: unknown = budget[name];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0) {
    throw new TypeError(`the resource limit ${name} must be a number of 0 or more, not ${String(value)}`);
  }
  return value;
}

export function limitsOf(budget: ResourceBudget = {}): Limits {
  return {
    maxNodes: limit(budget, 'maxNodes', Infinity),
    maxFrames: limit(budget, 'maxFrames', DEFAULT_MAX_FRAMES),
    maxSourceBytes: limit(budget, 'maxSourceBytes', Infinity),
  };
}

export class ResourceExceeded extends Error {}

/** A budget that ran out, or a string, typed array or traversal allocation that the host refused. */
export function isResourceFailure(error: unknown): error is Error {
  if (error instanceof InternalRangeError) return false;
  return error instanceof ResourceExceeded || error instanceof RangeError ||
    error instanceof Error && error.name === 'OutOfMemoryError';
}

/** Such a failure is an operational result. Every other error is thrown on. */
export function resourceFailure(error: unknown) {
  if (!isResourceFailure(error)) throw error;
  return { status: 'resource', message: error.message } as const;
}
