/** MSD radix order. Each pass reads the next code unit of keys still
 * sharing a prefix. Only the distinct codes (a fixed alphabet) need sorting. */
export function asciiOrder(keys: string[]): string[] {
  if (keys.length < 2) return keys;
  const pending = [{ group: keys, offset: 0 }];
  const ordered: string[] = [];
  while (pending.length > 0) {
    const { group, offset } = pending.pop()!;
    if (group.length === 1) {
      ordered.push(group[0]!);
      continue;
    }
    const buckets = new Map<number, string[]>();
    for (const id of group) {
      if (offset === id.length) {
        ordered.push(id); // A complete key precedes every extension of it.
        continue;
      }
      const code = id.charCodeAt(offset);
      const bucket = buckets.get(code);
      if (bucket === undefined) buckets.set(code, [id]);
      else bucket.push(id);
    }
    for (const code of [...buckets.keys()].sort((a, b) => b - a)) {
      pending.push({ group: buckets.get(code)!, offset: offset + 1 });
    }
  }
  return ordered;
}
