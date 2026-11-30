/**
 * Fenced bodies for the Grid probes: marker lines among lines that open, close or hide a backtick. Half of the
 * bodies are random lines (mostly invalid), half are built from segments that are valid by construction, glued by a
 * marker, a blank line or nothing, and then changed in one place. Every body holds a marker line. Seeded.
 */
import { chooser } from './container-fragments.ts';
import { separatorKind } from './grid-oracle.ts';

export function* gridBodies(count: number, seed: number): Generator<string[]> {
  const { random, pick } = chooser(seed);

  /** Pieces that open, close or hide a backtick, or that the inline reader reads past a line end. */
  const pieces = [
    'a', 'b c', '`', '``', '`x`', '`x', 'y`', '``x', 'y``', '\\`', '\\\\`', '` `',
    '[a](u "`")', '[a](u \'`\')', '[a](<u`v>)', '![a](u "`")', '[a `x`](u)', '[a `x](u)', '[a', 'b](u)', '[a `x', 'y` b](u)', '](u)', '[',
    '<m lang=en>x', '</m>', '<m lang="`">x</m>', '<m lang=en>`x', 'y`</m>', '<m download>[a](u "`")</m>', '<m download>[a `x', 'y`](u)</m>',
    '<i>x', '</i>', '<b>`x', 'y`</b>', '<http://x/`y>', 'http://x/`y', '^a`b^', '~a`b~', '^a', 'b^', '$`a`$', '$`a', 'b`$', '$`a`b`$',
    '[^n]', '[^n`]', '&nbsp;', '&#96;', '*x', 'y*', '**x', 'y**', '--x', 'y--', '==x', 'y==', '~~x', 'y~~', '\\', 'x\\', 'x  ', '|', 'a | b',
  ];
  /** Whole lines: the markers, and the starts of the blocks a cell can hold. */
  const lines = [
    '--', '--', '--', '==', '==', '::', '-- ', '--  ', '==\t', '^', '<', '', '', ' ', '===', '---', '- - -', '***',
    '# h', '# h `x', '- i', '- i `x', '  y` z', '  - n', '  ```', '  --', '1. i', ': d', '- [ ] t', '-x', '-', '> q', '> q `x', '> y`', '>> r', '-- who', '-- `x',
    '```', '```js', '~~~', '````', '<!-- c -->', '<!--', '-->', '<!-- `', '| a |', '| - |', '| a | b |', '| - | - |', '| `x | y` |', 'a | `b',
    '![a](u)', '![a](u)\\', '*c*', '*c `x*', '<m video>[a](u)</m>', '<m video>[a](u)', '![a `x](u)', '![a', '\tp', '    p `x',
  ];
  function line(): string {
    if (random() < 0.4) return pick(lines);
    const parts = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(pieces));
    return parts.join(random() < 0.7 ? ' ' : '');
  }

  const marker = (): string => pick(['--', '--', '==', '::', '-- ', '==  ', '--\t']);
  /** Segments of text lines, which join their neighbours into one paragraph, and of whole blocks. `M` is a marker line. */
  const segments: readonly (readonly string[])[] = [
    ['a'], ['a b', 'c'], ['a `x', 'M', 'y` b'], ['a ``x', 'M', '`', 'M', 'y`` b'], ['[a `x', 'M', 'y`](u)'], ['[a', 'M', 'b](u)'],
    ['<m lang=en>a `x', 'M', 'y` b</m>'], ['<i>a `x', 'M', 'y`</i>'], ['[a](u "`")', 'M', 'b `x`'], ['`x` [a](u "`")', 'M', '[b](v "`")'],
    ['$`a`b`$', 'M', 'c $`d`e`$'], ['^a`b^', 'M', 'c ^d`e^'], ['<http://x/`y>', 'M', '<http://z/`w>'], ['http://x/`y', 'M', 'http://z/`w'],
    ['a \\`', 'M', 'b \\`'], ['a `x  ', 'M', 'y`'], ['a `x\\', 'M', 'y`'], ['`x', 'M', 'y` `z', 'M', 'w`'], ['a `x', '| h | `', '| - |', 'M', 'y`'],
    ['*a `x', 'M', 'y` b*'], ['**a', 'M', 'b**'], ['a `x', 'M', '', 'y`'], ['`x', 'M', 'y`'], ['`x', 'M', 'M', 'y`'], ['a `x', '===', 'y`'],
    ['[a `x', 'M', 'y` b', 'M', 'c](u)'], ['<m lang=en>![a `x', 'M', 'y`](u)</m>'], ['<m download>[a `x', 'M', 'y`](u)</m>'],
    ['a `x', '- i', 'M', 'y`'], ['a `x', '> q', 'M', 'y`'], ['a `x', '# h', 'M', 'y`'], ['a `x', '![b](v)', 'M', 'y`'], ['a `x', '```', 'M', '```', 'y`'],
    ['![a `x', 'M', 'y`](u)'], ['![a](u)\\', '*c `x', 'M', 'y`*'], ['a `x', '    M', 'y`'], ['a `x', ' y` `z', 'M', 'w`'], ['&nbsp;`x', 'M', 'y`&nbsp;'],
    ['# h'], ['# h `x`'], ['# h `x', 'M', 'y`'], ['- i', '  j'], ['- i `x', '  y`'], ['- i', '', '  p `x`'], ['- i', '  ```', '  --', '  ```'], ['- a', '- b'],
    ['- i `x', 'M', '  y`'], ['- i', '  `x', 'M', 'y`'], ['1. a', '   b'], [': d'], ['- i', '  - n `x', 'M', 'y`'], ['- i', '  ```', 'M', '  ```'], ['- i', '  <!--', 'M', '  -->'],
    ['> q'], ['> q `x', '> y`'], ['> q', '-- who'], ['> q', '-- `w`'], ['> q `x', 'M', '> y`'], ['> q', '-- `w', 'M', 'y`'], ['> q', '--  ', 'x'], ['> q', '`x', 'M', 'y`'],
    ['```', 'M', '```'], ['```', 'x', '```'], ['~~~', 'M', '`', '~~~'], ['<!--', 'M', '-->'], ['<!-- ` -->'], ['```math', 'M', '```'], ['```', '`x', '```', 'M', 'y`'],
    ['| a |', '| - |', '| `x` |'], ['| a | b |', '| - | - |', '| c | d |'], ['| a |', '| - |', '| `x |', 'M', '| y` |'], ['| a |', '| - |', '`x | b', 'M', 'y`'],
    ['a `x', '| h |', '| - |', '| y` |'], ['| `a |', '| - |', 'M', 'b`'],
    ['![a](u)'], ['![a](u)\\', '*c*'], ['<m video>[a](u)</m>'], ['![a `x`](u)'], ['![a](u "`")', 'M', '![b](v "`")'], ['<m video>[a](u "`")</m>', 'M', 'b `c`'],
  ];
  const glue = ['M', 'M', 'M', '', ''];

  function structured(): string[] {
    const body: string[] = [];
    const parts = 1 + Math.floor(random() * 4);
    for (let part = 0; part < parts; part += 1) {
      if (part > 0) body.push(...(random() < 0.8 ? [pick(glue)] : []));
      body.push(...pick(segments));
    }
    const change = random();
    if (change < 0.15) body.splice(Math.floor(random() * body.length), 1);
    else if (change < 0.3) body.splice(Math.floor(random() * (body.length + 1)), 0, line());
    else if (change < 0.4) {
      const from = Math.floor(random() * body.length);
      const [moved] = body.splice(from, 1);
      body.splice(Math.floor(random() * (body.length + 1)), 0, moved!);
    } else if (change < 0.5) {
      const at = Math.floor(random() * body.length);
      body[at] = body[at]! + pick(['  ', '\\', ' `', ' x', '\t', ' |']);
    }
    return body.map(text => text === 'M' ? marker() : text === '    M' ? '    ' + marker() : text);
  }

  for (let i = 0; i < count; i += 1) {
    const body = i % 2 ? structured() : Array.from({ length: 2 + Math.floor(random() * 6) }, line);
    if (body.length < 2) continue;
    if (!body.some(text => separatorKind(text) !== null)) body[1 + Math.floor(random() * (body.length - 1))] = pick(['--', '==', '::']);
    yield body;
  }
}
