/**
 * The seam of the steps that find where an error starts. Such a step cannot change a verdict, so it counts its work
 * on a counter without a limit, and no other step of a check has one. While `run` executes, the step of these
 * counters with the number `refused` throws as a host does that refuses an allocation.
 */
import { InlineWork } from '../../src/parser/inline/work.ts';

/** The result of `run`, and the number of steps that the counters without a limit took. */
export function withRefusedFinding<T>(refused: number, run: () => T): { readonly result: T; readonly steps: number } {
  const step = InlineWork.prototype.step;
  let steps = 0;
  InlineWork.prototype.step = function (this: InlineWork, count?: number): void {
    if (this.limit === Infinity) {
      steps += 1;
      if (steps === refused) throw new RangeError('the host refuses this step');
    }
    step.call(this, count);
  };
  try {
    const result = run();
    return { result, steps };
  } finally {
    InlineWork.prototype.step = step;
  }
}
