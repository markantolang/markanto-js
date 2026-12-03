/** A caller or implementation violated an index or capacity invariant. */
export class InternalRangeError extends RangeError {
  override readonly name = 'InternalRangeError';
}
