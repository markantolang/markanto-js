/** A small deterministic generator of numbers below 2^31, so that a failure repeats. */
export function generator(seed: number): () => number {
  let state = seed;
  return () => {
    // The low 31 bits of the product, exact: a product of two numbers would lose them past 2^53, and the numbers
    // would soon repeat.
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state;
  };
}
