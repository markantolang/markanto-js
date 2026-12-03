import assert from 'node:assert/strict';
import test from 'node:test';
import { LineFacts } from '../../src/parser/line-facts.ts';
import { checkCanonical, format, parse, validate } from '../../src/index.ts';
import { cutMetadataTag, inlineFamilies, nestedCutValue, nestedPrimaryText, researchFamilies, reviewFamilies, tableFamilies } from '../helpers/inline-families.ts';
import { rowCells } from '../../src/parser/tables.ts';
import { assertParseGrowth, measuredParse, measuredScan } from '../helpers/inline-scaling.ts';
import { workFor } from '../helpers/measure-work.ts';

function boundedSlopes(samples: { units: number; length: number }[], source: string): void {
  const [a, b, c] = samples;
  const first = (b!.units - a!.units) / (b!.length - a!.length);
  const second = (c!.units - b!.units) / (c!.length - b!.length);
  assert.ok(second <= Math.max(0, first) * 1.20 + 0.25, `${first} then ${second}: ${source.slice(0, 80)}`);
}

// A header without an edge pipe can interrupt a paragraph. Its tokens exercise all
// three wrapper tables and all four destination terminators in the first cell.
function mixedHeader(n: number, fill?: string): string {
  const unit = "x [![a](u 't')](a \"t\") [x](<u> (t)) <m lang=en>x</m> <i>a</i> <b>x</b> <tag> `x` $`x`$";
  const header = fill === undefined ? unit.repeat(n) : unit + fill.repeat(n * 32);
  return 'p\n' + header + ' | a\n--- | ---\n';
}

function imageHeader(n: number): string {
  return "p\n![a](u) [![a](u 't')](a \"t\") [x](<u> (t)) <m lang=en>x</m> <i>a</i> <b>x</b> `x` $`x`$ <https://" +
    '\\\\'.repeat(n) + ' > | a\n--- | ---\n';
}

test('table, delimiter and nested scope families have bounded marginal parse work', () => {
  const families = [...inlineFamilies.map(([, make]) => make), ...researchFamilies, ...reviewFamilies.map(([, make]) => make),
    ...tableFamilies.map(make => (n: number) => '| ' + make(n) + ' |\n| --- |\n'),
    nestedPrimaryText, nestedCutValue, cutMetadataTag, mixedHeader, imageHeader,
    (n: number) => '![`[^n]` '.repeat(n) + 'x' + ' $`[^m]`$](u)'.repeat(n),
    ...['<', '>', '\\'].map(fill => (n: number) => mixedHeader(n, fill)),
    (n: number) => '<m lang=en>!['.repeat(n) + 'image' + '](u) caption</m>'.repeat(n)];
  for (const make of families) for (const errorRecovery of [false, true]) {
    const samples = [32, 64, 128].map(n => {
      const source = make(n);
      const { result, units } = measuredParse(source, { errorRecovery });
      if (make === cutMetadataTag) {
        assert.equal(result.status, 'invalid');
        assert.equal(result.diagnostics.at(-1)?.message, 'unclosed metadata wrapper');
      }
      return { units, length: source.length };
    });
    boundedSlopes(samples, make(2));
    assertParseGrowth(samples, make(2));
  }
});

test('an image-led table header stays within the parse bound in both modes', () => {
  const source = imageHeader(2000);
  for (const strict of [false, true]) {
    const { result } = measuredParse(source, { strict });
    assert.equal(result.status, strict ? 'invalid' : 'ok');
  }
});

test('metadata text and cut values have bounded marginal canonical and validation work', () => {
  for (const make of [nestedPrimaryText, nestedCutValue]) {
    const samples = [32, 64, 128].map(n => {
      const source = make(n);
      const parsed = parse(source);
      assert.equal(parsed.status, 'ok');
      const doc = parsed.document;
      const canonical = make === nestedPrimaryText;
      const strict = measuredScan(() => parse(source, { strict: true }));
      const check = measuredScan(() => checkCanonical(source));
      const formatted = measuredScan(() => format(doc));
      const validated = measuredScan(() => validate(doc));
      assert.equal(strict.result.status, canonical ? 'ok' : 'invalid');
      assert.equal(check.result.status, canonical ? 'canonical' : 'noncanonical');
      assert.equal(formatted.result.status, 'ok');
      assert.equal(validated.result.status, 'ok');
      return [strict, check, formatted, validated].map(({ units }) => ({ units, length: source.length }));
    });
    for (let i = 0; i < samples[0]!.length; i += 1) boundedSlopes(samples.map(s => s[i]!), make(2));
  }
});

test('a possible separator carrying inline constructs is tokenized only as content', () => {
  const header = '<m download><m lang=en>~![b]</b>`]``$[a](u)<m lang=en><m data-x=" |';
  for (const n of [1, 2, 4]) measuredParse('| &amp;\n' + header.repeat(n) + '\n| --- |\n');
});

test('table row probes stay proportional to charged work on lines of mixed inline syntax', () => {
  for (const make of tableFamilies) for (const n of [32, 64, 128]) {
    const row = '|' + make(n) + '|';
    measuredScan(() => rowCells(new LineFacts(row, 0, row.length, workFor(row))));
  }
});

test('public operations account for fence, resource and paragraph scans', () => {
  const value = 'v'.repeat(5000);
  measuredScan(() => format({ type: 'document', footnotes: [], children: [{ type: 'codeBlock', value: '`'.repeat(10000) }] }));
  measuredScan(() => validate({ type: 'document', footnotes: [], children: [{
    type: 'imageBlock', src: value, title: value, alt: [], attrs: { group: value, dataAttrs: { x: value } },
  }] }));
  measuredScan(() => parse('='.repeat(10000)));
  measuredScan(() => checkCanonical('='.repeat(10000)));
});
