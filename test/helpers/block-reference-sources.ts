/**
 * The sources on which the reader is compared with the block references: for §3.1, §3.3, §3.5 and §3.6 every sequence
 * of up to 4 lines of a few forms, and distinct sources of a seeded generator; for colon fences sources of a seeded
 * generator alone.
 */

import assert from 'node:assert/strict';

import { generator } from './generator.ts';

/** Every source of up to `maximum` lines, each one of `forms`. */
function* enumerate(forms: readonly string[], maximum: number): Iterable<string> {
  function* sequences(left: number, lines: string[]): Iterable<string> {
    if (left === 0) {
      yield lines.join('\n') + '\n';
      return;
    }
    for (const form of forms) yield* sequences(left - 1, [...lines, form]);
  }
  yield '';
  for (let length = 1; length <= maximum; length += 1) yield* sequences(length, []);
}

function seeded(seed: number) {
  const next = generator(seed);
  const pick = <T>(forms: readonly T[]): T => forms[(next() >>> 12) % forms.length]!;
  function source(lines: readonly string[]): string {
    const endings = ['\n', '\r\n', '\r'];
    let source = '';
    for (const [index, line] of lines.entries()) {
      // An empty line after CR cannot start with LF without turning that CR into CRLF.
      const usable = line === '' && source.endsWith('\r') ? endings.slice(1) : endings;
      source += line + pick(index === lines.length - 1 ? ['', ...usable] : usable);
    }
    return source;
  }
  return {
    pick,
    count: (maximum: number) => 1 + (next() >>> 12) % maximum,
    word: () => `W${next() >>> 5}`,
    *sources(count: number, build: () => readonly string[]): Iterable<string> {
      const seen = new Set<string>();
      for (let attempt = 0; attempt < count * 4 && seen.size < count; attempt += 1) {
        const sample = source(build());
        if (seen.has(sample)) continue;
        seen.add(sample);
        yield sample;
      }
      assert.equal(seen.size, count, `distinct sources from seed ${seed}`);
    },
  };
}

const attributionForms = ['', 'Plain.', '> Quote.', '>', '> -- A', '> --No', '> > Inner.', '> >', '> > -- B'];

/** Sources of quotes and credits (§3.6). */
export function* attributionSources(): Iterable<string> {
  yield* enumerate(attributionForms, 4);
  const random = seeded(3606);
  yield* random.sources(10_000, () => {
    const word = random.word();
    const quote = '> Quote ' + word;
    const credit = random.pick(['A', 'B 2.', 'Ω', 'é']) + ' ' + word;
    return random.pick([
      () => Array.from({ length: random.count(10) }, () => random.pick(attributionForms)),
      () => [quote, '>', '> --\t' + credit, 'lazy continuation.'],
      () => [quote, '>', '> -- ' + credit + ' {#a}', '{#b}'],
      () => [quote, '>', '> -- ' + credit + ' {#a}'],
      () => [quote, '>', random.pick(['> -- ', '> --  ']), '> ' + credit],
      () => [quote, '>', '> -- '],
      () => ['> > Inner.', '> >', '> > -- ' + credit, '>', '> -- A'],
      () => [quote, '>', '> -- {#a}'],
      () => [quote, '>', '> -- ' + credit, '> {#a}'],
      () => [quote, '>', '> -- ' + credit, '> {#a}', '{#b}'],
      () => [quote, '>', random.pick(['>    -- ', '>\t-- ']) + credit, '>  Continued.  '],
      () => ['> -- ' + credit + ' {#a}', '{#b}'],
    ])();
  });
}

const blockIdForms = ['', 'Text', 'é 1.', '{#a}', '{#bad id}', 'Text {#a}', '# T {#h}', '##', '***', '---'];

/** Sources of lines of text, IDs and block boundaries (§3.1). */
export function* blockIdSources(): Iterable<string> {
  yield* enumerate(blockIdForms, 4);
  const random = seeded(3101);
  yield* random.sources(10_000, () => {
    const word = random.word();
    const brace = random.pick([`{#${word}-1}`, `{#_${word}}`, `{#bad ${word}}`, `{#é${word}}`, '{#}', `{#${word}}`, `{#${word}}  `]);
    return random.pick([
      () => Array.from({ length: random.count(9) }, () => random.pick(blockIdForms)),
      () => [random.pick(['> T', '- T']), `Lazy ${word}.`, brace],
      () => [random.pick(['> T', '- T']), random.pick(['', 'More.']), brace],
      () => [random.pick(['# T', '***', '<!-- note -->', '[a]: /u']), ' '.repeat(random.count(3)) + brace],
      () => ['- Text', random.pick(['  ', '\t']) + brace],
      () => [`> ${word}`, '>', '> ' + brace, '> More.'],
      () => ['T', ' ' + brace, '==='],
      () => [`T {#first ${brace}`],
      () => [`# T\t{#old} ${brace} ###`],
      () => [`# ${brace}`],
      () => ['> ### T', '> ' + brace],
      () => ['- T', '- A', '  ' + brace],
      () => ['- # T', '- ' + brace],
      () => ['```', '{#literal}', '```', `{#${word}}`],
      () => ['| T |', '| --- |', `| ${word} |`, '{#table}'],
      () => [random.pick(['- [x] ', '- [X] Text ', '- [ ] ']) + brace],
      () => ['[a]: /u', `Title ${brace}`, '==='],
      () => [random.pick([`a {#${word}{#c}`, `T {#a.${word}}`])],
      () => [`Text ${word}`, random.pick(['    ', '\t']) + brace],
      () => [`Text ${word}`, '    {#a {#b}'],
      () => ['[a]: /u', `    {#${word}}`],
      () => ['***', `    {#${word}}`],
      () => [`Text {#${word}}`, '', `# Heading {#${word}}`, '***', `{#${word}}`],
      () => [`> ${word} {#a}`, '{#a}'],
      () => [`- # ${word}`, '  {#a}', '{#a}'],
      () => [`${word} {#a}`, '', '# Title {#A}'],
      () => [`Text ${word} {#a}`, '{#b}', '', '# Title {#a}'],
      () => [`<!-- ${word} -->`, '{#a}', '', '# Title {#a}'],
    ])();
  });
}

const definitionListForms = ['', 'Term', 'é 1.', ':', ': A.', '  : B', '  text', ':\tWide', '# Heading'];

/** Sources of terms, details and markers (§3.5). */
export function* definitionListSources(): Iterable<string> {
  yield* enumerate(definitionListForms, 4);
  const random = seeded(3505);
  yield* random.sources(10_000, () => {
    const term = random.pick(['Apple', 'Pear.', 'Ω2', 'Red apple']) + ' ' + random.word();
    const definition = random.pick(['[a]: /u', '[b]: /v', '[Q]: /z']) + random.word();
    const detail = random.pick([': Detail', ':  Detail', ':\tDetail']);
    return random.pick([
      () => Array.from({ length: random.count(9) }, () => random.pick(definitionListForms)),
      () => [term, ': A', '', random.pick(['  Second.', '\tSecond.']), ': B'],
      () => [term, ':     Code', '', '      More code'],
      () => [term, ': A', '', 'Pear', detail],
      () => [definition, '', random.pick(['', term]), detail],
      () => [definition, term, detail],
      () => ['- [x] ' + term, random.pick(['  ' + detail, '']), '  ' + detail],
      () => ['- ' + term, '', '  # Heading', '', '- Next', '  ' + detail],
      () => [term, ':', '', '  Text'],
      () => [term, ': A.', 'lazy text.', '  : B.'],
      () => [term, ': Inner', '  : B.', '    \tContinuation', ': End.'],
      () => [definition, definition, term, detail],
      () => ['- ' + term, '  : D', '', '    Part.', '- Next', '  : E'],
      () => [term + '  ', '   Ω   ', detail],
      () => ['- ' + term, ': Lazy.', '  ' + detail],
      () => [term, ': Inner', '  : X', '', '  Other', '  : Y'],
      () => ['- ' + term, '  : X', '', '  Other', '  : Y', '- Next'],
      () => [term, ': A', '', definition, 'Pear', ': B'],
      () => [term, ': A', '  # H'],
      () => [term, ':A', detail],
      () => [term, '    : A', detail],
      () => [`${term} {#a}`, detail],
      () => [`${term} {#a.b}`, detail],
      () => [term, '   : A'],
      () => [term, '{#a}', detail],
      () => [`${term} {#a.b}`],
    ])();
  });
}

const linedContainerForms = ['', 'Note', '1 note', 'Élan', '___', ' ___ ', '____', '# Heading', '::: tip'];

/** Sources of lined headers, fences and body lines (§3.3). */
export function* linedContainerSources(): Iterable<string> {
  yield* enumerate(linedContainerForms, 4);
  const random = seeded(3303);
  const type = ['Note', 'Élan', 'Ω2', '字'];
  const groups = ['', ' {#a}', ' {x=y}', ' {#a x=y}', ' {bad}', ' {#a #b}', ' {x=y x=z}'];
  yield* random.sources(10_000, () => {
    const word = random.word();
    const header = ' '.repeat(random.count(4) - 1) + random.pick(type) + word + random.pick(['', ' Read this', '\tTitle']);
    const fence = random.pick(['___', ' ___\t', '   ___  ']);
    return random.pick([
      () => Array.from({ length: random.count(9) }, () => random.pick(linedContainerForms)),
      () => [header + random.pick(groups), fence, 'Body.', fence],
      () => [header + ' {#a}', fence, 'Body.', '', '# More'],
      () => [header, fence, 'Child', '::: tip', 'Text.', '___', ':::', fence],
      () => ['::: tip', 'Note', fence, ':::', header, fence, fence],
      () => [header, fence, '::: tip', 'Text.', fence],
      () => [header + ' {#bad id}  ', fence, 'Body.', ''],
      () => [header + random.pick(['{#joined}', ' {id=x}', ' {}']), fence, fence],
      () => [header, fence, ':::: tip', ':::', 'Nested.', '___', ':::', '::::', fence],
      () => [`N.${word} y`, fence, fence],
      () => [header + ' {x=y=z}', fence, fence],
      () => [header + random.pick([' {#a x=y}', ' {#a #b}']), fence],
      () => [`Note ${word}`, '    ___'],
    ])();
  });
}

const fencePrefixes = ['> ', '- ', '  '];
const fenceContents = ['p', '', ':::', '::::', ':::::', '::: ', '::: w', ':::: w', '::::: w', ':::w'];

/** Up to 3 container prefixes. */
function generatedPrefixes(next: () => number): string[] {
  const tokens: string[] = [];
  for (let count = next() % 4; count > 0; count -= 1) {
    const token = fencePrefixes[next() % fencePrefixes.length]!;
    // Two indentations in a row could make indented code, and one after a list marker a wider content column.
    const last = tokens[tokens.length - 1];
    if (token === '  ' && (last === '  ' || last === '- ')) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * A source within the reference's domain, of lines that each hold up to 3 container prefixes and one content. A line
 * takes new prefixes, or those of the last line that took them. Or two lines hold paragraph text: the first after
 * those prefixes, the second after fewer of them, which makes a lazy continuation line, as the third line of
 * `> ::: a\n> p\np\n> :::` is.
 */
function colonFenceSource(next: () => number): string {
  const lines: string[] = [];
  let tokens: string[] = [];
  for (let count = 1 + (next() % 12); count > 0; count -= 1) {
    const kind = next() % 4;
    if (kind === 0) {
      lines.push(`${tokens.join('')}p`);
      if (tokens.length > 0) lines.push(`${tokens.slice(0, next() % tokens.length).join('')}p`);
      continue;
    }
    if (kind === 1) tokens = generatedPrefixes(next);
    const content = fenceContents[next() % fenceContents.length]!;
    // A list item that starts with a blank line is outside the domain.
    lines.push(tokens.join('') + (tokens[tokens.length - 1] === '- ' && content === '' ? 'p' : content));
  }
  return lines.join('\n');
}

/** Sources of colon fences, paragraph lines and blank lines in quotes and list items (§3.2). */
export function* colonFenceSources(): Iterable<string> {
  // The high bits, as the low bits of the generator repeat after a few numbers.
  const random = generator(23);
  const next = () => random() >>> 16;
  for (let round = 0; round < 4000; round += 1) yield colonFenceSource(next);
}
