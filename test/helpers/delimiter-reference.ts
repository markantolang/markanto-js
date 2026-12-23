/**
 * CommonMark §6.2 and its "process emphasis" appendix, with Markanto §4.1, §4.2 and §4.5.
 * The domain is the specification and CommonMark examples, comrak recordings, and enumerated and seeded sources
 * used by the tests, without their autolinks. These sources contain no ordered list markers or tilde fences.
 */

type Delimiter = '*' | '_' | '~' | '=' | '+';
type Wrapper = 'emphasis' | 'strong' | 'strikethrough' | 'mark' | 'insert';

type Literal = { type: 'text'; value: string } | { type: 'softBreak' | 'hardBreak' };
export type DelimiterInline = Literal | { type: Wrapper; children: DelimiterInline[] };

interface Run {
  type: 'run';
  character: Delimiter;
  length: number;
  remaining: number;
  wordBefore: number;
  insideWord: boolean;
  opens: boolean;
  closes: boolean;
  active: boolean;
}

type Piece = DelimiterInline | Run;
type Witness = (rule: string) => void;

export class DelimiterDomainError extends Error {}

// The CJK characters in the specification examples and generated alphabet.
const cjkLetters = '한국어매우중요입니다인덱스左右的应该怎么定义大家旧です正體字本文';
const cjkPunctuation = '，「」。？';
const cjk = cjkLetters + cjkPunctuation;
const punctuation = `().,!?/*_~=+${cjkPunctuation}\u2018\u{1F600}`;
const otherAllowed = ` ${punctuation}${cjkLetters}\uFE01\uFE0E\u{E0100}`;

function isDelimiter(character: string): character is Delimiter {
  return character === '*' || character === '_' || character === '~' || character === '=' || character === '+';
}

function flanking(character: Delimiter, prior: string, before: string, after: string, witness?: Witness) {
  const cjkRules = character !== '=' && character !== '+';
  const selector = cjkRules && (before === '\uFE0E' || before === '\uFE01');
  const base = selector ? prior : before;
  const ambiguous = selector && prior === '\u2018' && before === '\uFE01';
  const beforePunctuation = base !== '' && punctuation.includes(base);
  const afterPunctuation = after !== '' && punctuation.includes(after);
  const beforeCjk = cjkRules && base !== '' && cjk.includes(base);
  const afterCjk = cjkRules && after !== '' && cjk.includes(after);
  const beforeNonCjkPunctuation = beforePunctuation && !beforeCjk && !ambiguous;
  const afterNonCjkPunctuation = afterPunctuation && !afterCjk;
  const beforeSpace = before === '' || before === ' ';
  const afterSpace = after === '' || after === ' ';

  let insideWord = false;
  if (!cjkRules && !beforeSpace && !afterSpace && !beforePunctuation && !afterPunctuation) {
    const cjkBefore = cjk.includes(before);
    const cjkAfter = cjk.includes(after);
    insideWord = !cjkBefore && !cjkAfter;
    if (cjkBefore || cjkAfter) {
      witness?.(`word run beside CJK: ${cjkBefore && cjkAfter ? 'both' : cjkBefore ? 'before' : 'after'}`);
    }
  }

  const left = afterSpace ? undefined
    : !afterNonCjkPunctuation ? 'ordinary following'
    : beforeSpace ? 'preceding whitespace'
    : beforeNonCjkPunctuation ? 'preceding punctuation'
    : beforeCjk ? 'preceding CJK'
    : ambiguous ? 'preceding ambiguous punctuation'
    : cjkRules && before === '\u{E0100}' ? 'preceding ideographic selector'
    : undefined;
  const right = beforeSpace ? undefined
    : !beforeNonCjkPunctuation ? 'ordinary preceding'
    : afterSpace ? 'following whitespace'
    : afterNonCjkPunctuation ? 'following punctuation'
    : afterCjk ? 'following CJK'
    : undefined;

  if (cjkRules && left !== undefined) witness?.(`left: ${left}`);
  if (cjkRules && right !== undefined) witness?.(`right: ${right}`);
  if (left === 'preceding CJK' && selector) witness?.('CJK text selector');
  if (cjkRules && right !== undefined && ambiguous) witness?.('right: ambiguous punctuation');
  if (cjkRules && before === '\u{1F600}' && right === undefined && !afterSpace) witness?.('emoji is non-CJK punctuation');
  if (character === '_' && left !== undefined && right !== undefined && beforePunctuation && selector) {
    witness?.('underscore opens after punctuation sequence');
  }
  return {
    insideWord,
    opens: left !== undefined && (character !== '_' || right === undefined || beforePunctuation),
    closes: right !== undefined && (character !== '_' || left === undefined || afterPunctuation),
  };
}

function paragraphContent(line: string, lineNumber: number): string {
  const content = line.replace(/^ */u, '');
  const reason = line.length - content.length >= 4 ? 'four or more spaces of indentation'
    : content === '' ? 'blank line'
    : /^(?:\* *){3,}$/u.test(content) || /^(?:_ *){3,}$/u.test(content) ? 'thematic break'
    : /^[*+](?: |$)/u.test(content) ? 'list item'
    : lineNumber > 1 && /^=+ *$/u.test(content) ? 'setext underline'
    : undefined;
  if (reason !== undefined) {
    throw new DelimiterDomainError(`line ${lineNumber}: ${reason} outside a paragraph: ${JSON.stringify(line)}`);
  }
  if (content.includes('www.')) throw new DelimiterDomainError(`line ${lineNumber}: www. autolink`);
  return content;
}

function scan(source: string, witness?: Witness): Piece[] {
  const lines = source.replace(/\r\n?/gu, '\n').replace(/\n$/u, '').split('\n');
  const pieces: Piece[] = [];
  // Count intervening whitespace and punctuation. Each delimiter run counts once, even if it stays text.
  let word = 0;
  for (const [lineNumber, line] of lines.entries()) {
    const characters = [...paragraphContent(line, lineNumber + 1)];
    let end = characters.length;
    while (characters[end - 1] === ' ') end -= 1;
    for (let at = 0; at < end;) {
      const character = characters[at]!;
      if (!/^[A-Za-z0-9]$/u.test(character) && !otherAllowed.includes(character)) {
        throw new DelimiterDomainError(`line ${lineNumber + 1}: unsupported character ${JSON.stringify(character)}`);
      }
      if (!isDelimiter(character)) {
        pieces.push({ type: 'text', value: character });
        if (character === ' ' || punctuation.includes(character)) word += 1;
        at += 1;
        continue;
      }
      let next = at + 1;
      while (characters[next] === character) next += 1;
      const length = next - at;
      if (character === '~' && length === 1) {
        throw new DelimiterDomainError(`line ${lineNumber + 1}: unsupported single "~"`);
      }
      if (character !== '*' && character !== '_' && length !== 2) {
        witness?.(`literal ${character} ${length === 1 ? 'single' : 'long'} run`);
        pieces.push({ type: 'text', value: character.repeat(length) });
      } else {
        const flags = flanking(character, characters[at - 2] ?? '', characters[at - 1] ?? '', characters[next] ?? '', witness);
        pieces.push({ type: 'run', character, length, remaining: length, wordBefore: word, active: true, ...flags });
      }
      word += 1;
      at = next;
    }
    if (lineNumber + 1 < lines.length) {
      pieces.push({ type: characters.length - end >= 2 ? 'hardBreak' : 'softBreak' });
      word += 1;
    }
  }
  return pieces;
}

function takeInlines(pieces: readonly (Piece | undefined)[]): DelimiterInline[] {
  const children: DelimiterInline[] = [];
  for (const piece of pieces) {
    if (piece === undefined) continue;
    if (piece.type !== 'run' && piece.type !== 'text') {
      children.push(piece);
      continue;
    }
    const value = piece.type === 'run' ? piece.character.repeat(piece.remaining) : piece.value;
    if (value === '') continue;
    const previous = children.at(-1);
    if (previous?.type === 'text') previous.value += value;
    else children.push({ type: 'text', value });
  }
  return children;
}

function matches(opener: Run, closer: Run, witness?: Witness): boolean {
  if (!opener.active || !opener.opens) return false;
  if (opener.character !== closer.character) {
    if ((opener.character === '=' && closer.character === '+') ||
        (opener.character === '+' && closer.character === '=')) witness?.(`different delimiters: ${opener.character} to ${closer.character}`);
    return false;
  }
  if (opener.insideWord || closer.insideWord) {
    // The opener itself is a separator. Any further separator puts the closer outside its word.
    const sameWord = opener.wordBefore + 1 === closer.wordBefore;
    const inside = opener.insideWord ? (closer.insideWord ? 'both' : 'opener') : 'closer';
    witness?.(`word pair: ${inside} inside, ${sameWord ? 'same' : 'different'} word`);
    return sameWord;
  }
  if (closer.character === '=' || closer.character === '+') witness?.('word pair: neither inside');
  if (closer.character === '*' || closer.character === '_') {
    // CommonMark rules 9 and 10 use the lengths of the original runs.
    if ((opener.closes || closer.opens) && (opener.length + closer.length) % 3 === 0 && closer.length % 3 !== 0) {
      witness?.('rule of three');
      return false;
    }
  }
  return true;
}

function processEmphasis(input: Piece[], witness?: Witness): DelimiterInline[] {
  const pieces: (Piece | undefined)[] = input.slice();
  const runs = input.flatMap((run, at) => run.type === 'run' ? [{ run, at }] : []);
  const bottoms = new Map<string, number>();
  for (const [index, { run: closer, at: end }] of runs.entries()) {
    if (!closer.active || !closer.closes) continue;
    // A failed inside-word closer can leave an opener for a later closer that can pair across words.
    const key = `${closer.character}/${closer.length % 3}/${closer.opens}${closer.insideWord ? '/inside word' : ''}`;
    while (closer.active) {
      const bottom = bottoms.get(key) ?? -1;
      let opening = index - 1;
      while (opening > bottom && !matches(runs[opening]!.run, closer, witness)) opening -= 1;
      if (opening <= bottom) {
        witness?.(`bottom: ${key}`);
        bottoms.set(key, index - 1);
        if (!closer.opens) closer.active = false;
        break;
      }
      if (witness !== undefined) {
        const [character, length, opens] = key.split('/');
        for (const [other, bound] of bottoms) {
          if (other === key || bound < opening) continue;
          const [otherCharacter, otherLength, otherOpens] = other.split('/');
          if (character !== otherCharacter) witness('separate bottoms: kind');
          else if (length !== otherLength) witness('separate bottoms: length');
          else if (opens !== otherOpens) witness('separate bottoms: closer also opens');
          else witness('separate bottoms: inside word');
        }
      }

      const { run: opener, at: start } = runs[opening]!;
      const length = Math.min(2, opener.remaining, closer.remaining);
      const type = closer.character === '~' ? 'strikethrough' : closer.character === '=' ? 'mark'
        : closer.character === '+' ? 'insert' : length === 2 ? 'strong' : 'emphasis';
      witness?.(`formed ${type}`);

      const between = pieces.slice(start + 1, end);
      for (const piece of between) if (piece?.type === 'run') piece.active = false;
      pieces.fill(undefined, start + 1, end);
      pieces[start + 1] = { type, children: takeInlines(between) };
      opener.remaining -= length;
      closer.remaining -= length;
      if (opener.remaining === 0) opener.active = false;
      if (closer.remaining === 0) closer.active = false;
    }
  }
  return takeInlines(pieces);
}

export function readDelimiters(source: string, witness?: Witness): DelimiterInline[] {
  // §4.1 and §4.2 add their runs to the same process-emphasis pass.
  return processEmphasis(scan(source, witness), witness);
}
