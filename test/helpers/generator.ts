/** A small deterministic generator of numbers below 2^31, so that a failure repeats. */
export function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state;
  };
}
