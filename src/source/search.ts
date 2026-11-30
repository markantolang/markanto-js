/** First occurrence in [start, end). Native string searches cannot take an end offset. */
export function findInSlice(text: string, needle: string, start: number, end: number): number {
  const local = text.slice(start, end).indexOf(needle);
  return local < 0 ? -1 : start + local;
}
