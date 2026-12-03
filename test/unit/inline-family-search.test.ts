import assert from 'node:assert/strict';
import test from 'node:test';
import { format, checkCanonical, type Document } from '../../src/index.ts';
import { delimiterAt } from '../../src/parser/inline/tokens.ts';
import { inlineStartCharacters } from '../../src/parser/inline/scanner.ts';
import { inlineWorkLimit } from '../../src/parser/inline/work.ts';
import { mulberry32 } from '../helpers/generate-source.ts';
import { measuredParse } from '../helpers/inline-scaling.ts';
import { measureInlineWork } from '../helpers/measure-work.ts';

type Token = readonly [string, string];

// Delimiter spellings come from the scanner. Supply representative openers and closing
// markers for the other meanings of its dispatch characters.
function scannerTokens(): Token[] {
  const forms: Readonly<Record<string, readonly Token[]>> = {
    '\\': [['\\', '!']],
    '`': [['`', '`'], ['``', '``']],
    '$': [['$`', '`$']],
    '!': [['![', '](u)']],
    '[': [['[', '](u)'], ['[^', ']']],
    '<': [['<', '>'], ['<i>', '</i>'], ['<b>', '</b>'], ['<m lang=en>', '</m>'], ['<m download>', '</m>']],
    '&': [['&', ';']],
    '~': [['~', '~']],
    '^': [['^', '^']],
    h: [['http://', ' ']],
  };
  const tokens: Token[] = [];
  for (const first of inlineStartCharacters) {
    const before = tokens.length;
    tokens.push(...(forms[first] ?? []));
    for (const candidate of [first, first + first]) {
      if (delimiterAt(candidate, 0, candidate.length) === candidate) tokens.push([candidate, candidate]);
    }
    assert.ok(tokens.length > before, `missing opener spelling for ${first}`);
  }
  return tokens;
}

const contexts = [
  ['p ', ' q\n'], ['p\n', ' q\n'], ['| ', ' |\n| --- |\n'], ['# ', ' q\n'],
] as const;

function literalDocument(context: number, body: string): Document {
  const text = { type: 'text', value: 'x' + body + 'x' } as const;
  const document: Document = { type: 'document', children: [], footnotes: [] };
  switch (context) {
    case 0: document.children.push({ type: 'paragraph', children: [text] }); break;
    case 1: document.children.push({ type: 'paragraph', children: [
      { type: 'text', value: 'p' }, { type: 'softBreak' }, text,
    ] }); break;
    case 2: document.children.push({ type: 'table', alignments: ['default'], body: [],
      head: { type: 'tableRow', cells: [{ type: 'tableCell', children: [text] }] } }); break;
    case 3: document.children.push({ type: 'heading', level: 1, children: [text] }); break;
    default: throw new Error('unknown inline family context');
  }
  return document;
}

function samples(body: string, context: number) {
  const [before, after] = contexts[context]!;
  const source = before + body + after;
  const parsed = measuredParse(source);
  // An invalid source still exercises the formatter's literal-text lookups in its owning context.
  const doc = parsed.result.document ?? literalDocument(context, body);
  const formatted = measureInlineWork(() => format(doc));
  const canonical = measureInlineWork(() => checkCanonical(source));
  for (const sample of [parsed, formatted, canonical]) {
    assert.notEqual(sample.result.status, 'resource', source);
    assert.ok(sample.units <= inlineWorkLimit(source.length), source);
  }
  return {
    status: [parsed.result.status, formatted.result.status, canonical.result.status].join('/'),
    units: [parsed.units, formatted.units, canonical.units],
  };
}

// Compare two slopes, so fixed setup work drops out. Group by status because some
// delimiter runs alternate between accepted and invalid at successive depths.
function growing(body: (n: number) => string, context: number, spacing: number): boolean {
  const series = new Map<string, { n: number; units: number[] }[]>();
  for (let n = spacing; n <= 12 * spacing; n += spacing) {
    const { status, units } = samples(body(n), context);
    const previous = series.get(status) ?? [];
    const [a, b] = previous;
    if (a && b) {
      return units.some((work, operation) => {
        const first = (b.units[operation]! - a.units[operation]!) / (b.n - a.n);
        const second = (work - b.units[operation]!) / (n - b.n);
        return second > 1.25 * Math.max(0, first) + 1;
      });
    }
    previous.push({ n, units });
    series.set(status, previous);
  }
  throw new Error('no three comparable samples');
}

test('inline opener pairs have bounded marginal work across nesting shapes and readers', { timeout: 120_000 }, () => {
  const tokens = scannerTokens();
  const random = mulberry32(0x20261127);
  for (const [left, leftClose] of tokens) for (const [right, rightClose] of tokens) {
    const phase = Math.floor(random() * 4);
    const shapeOffset = Math.floor(random() * 4);
    for (let mask = 0; mask < 4; mask += 1) {
      const context = (phase + mask) % 4;
      const shape = (shapeOffset + mask) % 4;
      const token = tokens[Math.floor(random() * tokens.length)]!;
      const suffix = random() < 0.5 ? '' : token[0] + 'a' + token[1];
      const a = mask & 1 ? leftClose + suffix : '';
      const b = mask & 2 ? rightClose + suffix : '';
      const body = (n: number): string => {
        switch (shape) {
          case 0: return (left + right).repeat(n) + 'a' + (b + a).repeat(n);
          case 1: return left.repeat(n) + right.repeat(n) + 'a' + (b + a).repeat(n);
          case 2: return (left + 'a' + right + b).repeat(n) + 'a' + a.repeat(n);
          default: return left.repeat(n) + (right + 'a' + a).repeat(n) + b.repeat(n);
        }
      };
      if (growing(body, context, 6)) {
        assert.ok(!growing(body, context, 48), JSON.stringify({ left, right, a, b, shape, context }));
      }
    }
  }
});
