// The sources of the tests of the independent references of build 2a: every source of a few forms of lines, and the
// container prefixes and line endings of generated sources.

/**
 * Every source of 1 to `size` lines of `forms` that `keep` keeps, its lines ending in LF, CR LF and CR in turn, source
 * by source. `keep` sees the source with LF line endings.
 */
export function* everySource(
  forms: readonly string[],
  size: number,
  keep: (source: string) => boolean = () => true,
): Generator<string> {
  const endings = ['\n', '\r\n', '\r'];
  let sources = [''];
  let count = 0;
  for (let length = 1; length <= size; length += 1) {
    sources = sources.flatMap((prefix) => forms.map((form) => (length === 1 ? form : `${prefix}\n${form}`)))
      .filter(keep);
    for (const source of sources) yield source.replaceAll('\n', endings[(count += 1) % 3]!);
  }
}

/**
 * Up to 3 container prefixes of `prefixes`, so that a line stays below 4 columns of indentation where its prefixes
 * continue, or fail to continue, those of the line before with its list markers as spaces. So indentation comes first
 * only of spaces; after `>` or `> ` only of spaces, or with a tab right after a first `>` or `> `, a tab whose columns
 * depend on where it stands. And a marker before a tab does not come after `>`, whose optional space a continuation
 * line's spaces would give 1 column.
 */
export function generatedPrefixes(prefixes: readonly string[], next: () => number): string[] {
  const tokens: string[] = [];
  for (let count = next() % 4; count > 0; count -= 1) {
    const token = prefixes[next() % prefixes.length]!;
    const after = tokens[tokens.length - 1];
    const afterQuote = after === '>' || after === '> ';
    const indentation = token.includes('\t') ? afterQuote && tokens.length === 1 : after === undefined || afterQuote;
    if (/^[ \t]/u.test(token) && !indentation) continue;
    if (/^[-:]\t/u.test(token) && tokens.includes('>')) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * `lines` as a source, each line ending in LF, CR LF or CR as `next` picks, and the last one in none half the time.
 * An empty line after a CR ends in CR LF or CR, as an LF would make one line ending of the two.
 */
export function withLineEndings(lines: readonly string[], next: () => number): string {
  const endings = ['\n', '\r\n', '\r'];
  let source = '';
  for (const line of lines) {
    const ending = endings[next() % 3]!;
    source += line + (ending === '\n' && line === '' && source.endsWith('\r') ? '\r\n' : ending);
  }
  return next() % 2 === 0 ? source : source.replace(/(?:\r\n|\r|\n)$/u, '');
}
