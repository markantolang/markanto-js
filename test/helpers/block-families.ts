/** Complete constructions near the target size. Staircase depth grows with its square root. */
export function blockFamilies(size: number): Record<string, string> {
  function repeat(unit: string, budget = size): string {
    return unit.repeat(Math.floor(budget / unit.length));
  }
  function staircase(row: (depth: number) => string, budget = size): string {
    let source = '';
    for (let depth = 0; ; depth += 1) {
      const line = row(depth);
      if (source.length + line.length > budget) return source;
      source += line;
    }
  }
  const listRow = (depth: number) => '  '.repeat(depth) + '- x\n';
  const halfList = staircase(listRow, size / 2);
  const indent = '  '.repeat(halfList.split('\n').length - 1);
  const descending: string[] = [];
  const open: string[] = [];
  const close: string[] = [];
  let total = 0;
  for (let length = 3; total + 2 * length + 8 < size; length += 1) {
    const fence = ':'.repeat(length);
    open.push(fence + ' a\n#\n');
    close.push(fence + '\n');
    total += 2 * length + 6;
  }
  for (let length = 3, used = 0; used + length < size; length += 1) {
    descending.push('_'.repeat(length) + '\n');
    used += length + 1;
  }
  const compactDepth = Math.floor(size / 40);
  const gridRow = 'a\n--\nb\n';
  const wideRow = 'a\n' + repeat('--\na\n', size / 2 - 12);
  const prefix = repeat('prose ', size / 2) + '\n\n';
  const comment = repeat('x\n');
  const footnotes = staircase(i => `p[^f${i}]\n{#p${i}}\n\n[^f${i}]: note\n\n`);
  const alternating = repeat(':::: A\n::: B\n', size / 2);
  const closers = ':::\n::::\n';
  const gridCells = 'first\n' + repeat('--\nx\n', size / 2);
  const malformedSpans = alternating + 'first\n--\n<\n' + repeat('==\n^\n--\nx\n', size / 2) + closers;
  const fences = Array.from({ length: Math.floor(Math.sqrt(size / 6)) }, (_, i) => ':'.repeat(i + 3));
  const balanced = Math.floor(size / ('::: A\n' + '--\nx\n' + ':::\n').length);
  return {
    list: staircase(listRow),
    blanks: halfList + '\n'.repeat(size - halfList.length - indent.length - 2) + indent + 'p\n',
    payload: halfList + '\n' + indent + 'x'.repeat(size - halfList.length - indent.length - 2) + '\n',
    compactContinuation: '- '.repeat(compactDepth) + 'x\n' + ' '.repeat(compactDepth * 2) +
      '9'.repeat(size - compactDepth * 4) + 'x\n',
    columns: '1. A\n' + repeat('  - B\n   - C\n    - D\n'),
    quote: staircase(d => '> '.repeat(d + 1) + 'x\n'),
    mixed: staircase(d => '>   '.repeat(d) + '> - x\n' + '>   '.repeat(d) + '>\n'),
    literal: halfList + '\n' + indent + '```\n' + repeat(indent + '\t- x\n', size / 2 - 2 * indent.length - 10) + indent + '```\n',
    nested: 'Outer\n___\n\n' + repeat('::: Box\nx\n:::\n\n') + '___\n',
    siblings: repeat('Box\n___\n\nx\n___\n\n'),
    shortFence: '____\n\n' + repeat('a\n___\n\n') + '____\n',
    unclosed: repeat('::: a\n'),
    decreasing: descending.reverse().join(''),
    sharedCloser: repeat('::: A\n') + '--\n:::\n',
    sharedGridCells: repeat('::: A\n', size / 2) + 'first\n' + repeat('--\nx\n', size / 2) + ':::\n',
    interleavedGridCells: repeat('::: A\nx\n--\n') + 'last\n:::\n',
    sharedGridSpans: repeat('::: A\n', size / 2) + 'first\n--\ny\n' + repeat('==\n^\n--\n^\n', size / 2) + ':::\n',
    gridRecovery: open.reverse().join('') + '--\ncell\n' + close.join(''),
    altMalformedSpans: malformedSpans,
    altMalformedRagged: alternating + 'a\n--\nb\n==\n' + gridCells + closers,
    altValidGrid: alternating + gridCells + closers,
    altHeadingErrors: repeat(':::: A\n#\n::: B\n#\n', size / 2) + gridCells + closers,
    interleavedAlt: repeat(':::: A\nx\n--\n::: B\nx\n--\n') + 'last\n' + closers,
    increasingClosers: fences.map(f => f + ' A\n').join('') + gridCells + fences.map(f => f + '\n').join(''),
    balancedSameLength: '::: A\n'.repeat(balanced) + 'first\n' + '--\nx\n'.repeat(balanced) + ':::\n'.repeat(balanced),
    linedWrappingAlt: 'Outer\n___\n\n' + malformedSpans + '___\n',
    tall: '::: G\n' + gridRow + repeat('==\n' + gridRow, size - 17) + ':::\n',
    wide: '::: G\n' + wideRow + '==\n' + wideRow + ':::\n',
    prose: repeat('a\n'),
    pipe: repeat('a\n') + '|\n',
    comment: '<!--\n' + comment + '-->\n',
    unclosedComment: '<!--\n' + comment,
    containerComment: '::: Box\n<!--\n' + comment + '-->\n:::\n',
    gridComment: '::: G\nx\n--\n<!--\n' + comment + '-->\n:::\n',
    listComment: '- a\n\n  <!--\n' + repeat('  x\n') + '  -->\n',
    unclosedListComment: '- a\n\n  <!--\n' + repeat('  x\n'),
    unclosedContainerComment: '::: Box\n<!--\n' + comment + ':::\n',
    unclosedGridComment: '::: G\nx\n--\n<!--\n' + comment + ':::\n',
    metadata: prefix + repeat('<m lang=en>x\ny</m>\n\n', size - prefix.length),
    firstLine: repeat('-- - ', size / 2) + 'a  \n' + repeat(' b  \n___  \n b  \n___  \n', size / 2),
    footnotes,
  };
}
