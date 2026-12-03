/** Independently readable cells whose brackets would compete if a delimiter kept the list open. */
const cells = [
  '[', '\\[', '[[', ']', '](u)', '](bad', '[a](u)', '![x](v)', '[\\[a\\](u)](v)',
  '^]^', '~[~', '^]^a^[^', '~](u)~', '*^]^~](u)~*^[^(u)', '[\\^n]~](u)~', 'https://x.org/a[',
];

export function* bracketRows(width: number): Generator<string> {
  const separator = '| ' + '--- | '.repeat(width).trimEnd() + '\n';
  function* append(prefix: string, remaining: number): Generator<string> {
    if (remaining === 0) yield prefix + '\n' + separator;
    else for (const cell of cells) yield* append(prefix + ' ' + cell + ' |', remaining - 1);
  }
  yield* append('|', width);
}

/** Pairs of cells with punctuation on either side of a literal pipe. Use quoted attributes,
 * angle destinations and two-backtick code fences. Track which runs yield the intended two columns. */
export function* pipeRows(): Generator<{ source: string; valid: boolean }> {
  const cells: { spelling: string; valid: boolean }[] = [];
  const add = (spelling: string, valid: boolean): void => { cells.push({ spelling, valid }); };
  const neighbours = ['', '`', '<', '\\', '$'];
  for (const left of neighbours) for (const right of neighbours) {
    const value = 'a' + left + '|' + right + 'b';
    const literal = value.replace('|', '\\|');
    const escaped = value.replaceAll('\\', '\\\\').replace('|', '\\|');
    add(escaped.replaceAll('`', '\\`').replaceAll('<', '\\<'), true);
    add('``' + literal + '``', left !== '\\');
    add('[x](<' + escaped.replaceAll('<', '\\<') + '>)', true);
    add('[x](u "' + escaped + '")', true);
    add('<m data-x="' + escaped + '">x</m>', true);
  }
  for (let count = 1; count <= 4; count++) {
    const value = 'a' + '\\'.repeat(count) + '|b';
    // Even runs add a column. Of the odd runs, a literal carrier can hold only the single escape.
    for (const spelling of [value, '[x' + value + '](u)', '![' + value + '](u)', '<m lang=en>' + value + '</m>',
      '[x](' + value + ')', '[x](u "' + value + '")',
      '<m data-x="' + value + '"><i><m data-y="' + value + '">x</m></i></m>']) add(spelling, count % 2 === 1);
    for (const spelling of ['`' + value + '`', '$`' + value + '`$', '^' + value + '^', '~' + value + '~',
      '<https://x.org/' + value + '>', 'https://x.org/' + value, '<m data-x=' + value + '>x</m>']) add(spelling, count === 1);
  }
  for (const left of cells) for (const right of cells) {
    yield { source: '| ' + left.spelling + ' | ' + right.spelling + ' |\n| --- | --- |\n', valid: left.valid && right.valid };
  }
}
