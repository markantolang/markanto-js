/**
 * Lines placed where the end of a container, of a Grid cell and of a list item is decided (§2.7.3, §2.7.7, §15.1
 * step 1): a closer or a separator beside what can hold it as content. Every generator is seeded.
 */
import { mulberry32 } from './generate-source.ts';

/** A seeded choice among items. */
export function chooser(seed: number): { random: () => number; pick: <T>(items: readonly T[]) => T } {
  const random = mulberry32(seed);
  return { random, pick: items => items[Math.floor(random() * items.length)]! };
}

/**
 * Lines that ask where a container or a cell ends: fences of several runs, literal openers and closers with and
 * without a pipe, the lines that make a table of them, the lines of another reader that hold a pipe (a caption, an
 * attribution, an item's last line), Grid markers, and backticks that open a span or stand in a literal place.
 */
const closerLines = [
  '___', '____', '_____', ':::', '::::', '::: Box', ':::: Box t', 'Box', 'Box t', 'Note', '',
  '', '--', '==', '::', '^', '<', '--  ', '== ', '-- x', '{#i}', 'p {#j}',
  '```', '````', '~~~', '~~~~', '``` js', '~~~ a|b', '~~~ | x', '``` | x', '<!-- | y', '<!--', '-->', 'z -->', '<!-- c -->',
  '| a | b |', '| - | - |', '| - |', '- | -', 'h | i', 'y | x', '# x | y', '> q | r',
  '![a](u)\\', '*c | x*', '*c*', '> q', '-- a | b', '-- who',
  '- i', '- j', '  h | i', '  | a | b |', '  | - | - |', '  ~~~ | x', '  <!-- | x', '  ~~~', '  x', '    - n', '1. o',
  'a `x', 'y` b', 'a `x` b', '`` a', 'b ``', '[a](u "`")', '<m data-x="`">t</m>', 'p \\', 'p  ', 'p', 'q', 'w', '# h',
  '[^n]: d', '[a', 'b](u)', '<b>s', 't</b>', '***', '---', '===',
] as const;

/** Frames in which a body stands: bare, in each container, as a fenced child, and with a document after it. */
const closerFrames: readonly ((body: string) => string)[] = [
  body => body + '\n',
  body => '___\n\n' + body + '\n___\n',
  body => '___\n' + body + '\n___\n\n# next\n\np\n',
  body => '____\n' + body + '\n____\n',
  body => 'Box t\n___\n\n' + body + '\n___\n',
  body => ':::\n' + body + '\n:::\n',
  body => '::: Box\n' + body + '\n:::\n\n# next\n\np\n',
  body => '::::\n' + body + '\n::::\n',
  body => '___\n\n::: Box\n' + body + '\n:::\n\nq\n___\n',
  body => ':::\n' + body + '\n',
  body => '___\n\n' + body + '\n',
];

export function* closerFragments(count: number, seed: number): Generator<string> {
  const { random, pick } = chooser(seed);
  for (let i = 0; i < count; i += 1) {
    const lines: string[] = [];
    const length = 1 + Math.floor(random() * 9);
    for (let j = 0; j < length; j += 1) lines.push(pick(closerLines));
    yield pick(closerFrames)(lines.join('\n'));
  }
}

/**
 * The shape of the fourth review's first and fourth finding, and what stands around it: a line that some reader
 * owns, a line of separator characters, pipe rows, a literal opener that may be a row, content that looks like a
 * closer or a separator, the literal's closer and a tail. Also behind a list item's indentation.
 */
export function* ownerFragments(count: number, seed: number): Generator<string> {
  const { random, pick } = chooser(seed);
  const frames: readonly ((body: string) => string)[] = [
    body => body, body => '___\n\n' + body + '___\n', body => ':::\n' + body + ':::\n',
    body => '___\n\n' + body + '___\n\n# next\n\np\n', body => ':::\nx\n--\n' + body + ':::\n\np\n',
    body => '____\n' + body + '____\n', body => '___\n\n::: Box\n' + body + ':::\n\nq\n___\n',
  ];
  const owners = [['![a](u)\\', '*c | x*'], ['> q', '-- a | b'], ['h | i'], ['p', 'h | i'], ['- i', '  h | i'], ['- i', '', '  h | i'],
    ['<m video>[a](u)\\', '*c | x*</m>'], ['# h | i'], ['x | y  '], ['p'], [': d | e'], ['1. o', '   h | i'], ['[^n]: a | b'], ['> q | r'], []];
  const separators = [['| - | - |'], ['- | -'], ['| - |'], ['| - | - |', ''], [], ['  | - | - |'], ['   | - | - |']];
  const rows = [[], [], ['a | b'], ['| a | b |', 'c | d'], [''], ['  a | b'], ['  | a | b |']];
  const openers = [['<!-- | y', 'z -->'], ['<!-- y', 'z -->'], ['~~~ a|b', '~~~'], ['~~~', '~~~'], ['``` | x', '```'],
    ['  <!-- | y', '  z -->'], ['<!-- | y', '-->'], ['  ~~~ | x', '  ~~~'], ['  ``` | x', '  ```'], ['~~~~ | x', '~~~']];
  const inner = [['___'], [':::'], ['--'], ['=='], ['w'], ['___', '--'], [], ['____'], ['::::'], ['  ___'], ['::']];
  const tails = [[], ['w'], ['', 'w'], ['--', 'w'], ['w `k`'], ['    - n'], ['  w']];
  for (let i = 0; i < count; i += 1) {
    // A row that looks like an unclosed literal, then a nested item or the enclosing boundary.
    if (i % 16 === 0) {
      const row = pick(['  <!-- | x', '  ~~~ | x', '  ``` | x']);
      yield pick(frames)('- i\n\n  h | i\n  | - | - |\n' + row + '\n' + pick(['', '    - n\n']));
      continue;
    }
    const [open, close] = pick(openers);
    const body = [...pick(owners), ...pick(separators), ...pick(rows), open!, ...pick(inner), close!, ...pick(tails)];
    if (random() < 0.15) body.splice(Math.floor(random() * body.length), 1);
    yield pick(frames)(body.join('\n') + '\n');
  }
}
