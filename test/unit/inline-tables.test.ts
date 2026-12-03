import assert from 'node:assert/strict';
import test from 'node:test';
import { workFor } from '../helpers/measure-work.ts';
import { GrowingFill, type Marker, type Cell, destinationControl } from '../../src/parser/inline/markers.ts';
import { OWNER, WrittenRun } from '../../src/formatter/run.ts';
import { InlineTables, type Lookup } from '../../src/parser/inline/boundaries.ts';
import { tokenAt } from '../../src/parser/inline/lexemes.ts';

test('each requested table writes its cells once and reads only to its right', () => {
  const text = 'xx' + 'a'.repeat(68) + '<m lang=en><b><i>![a](<u> "t") [b](v (s)) [c](w \'q\') `code` $`x`$</i></b></m>yy';
  let sweeps = 0;
  class CheckedTables extends InlineTables {
    override closerSweep<T>(markers: readonly Marker[], terminal: T, cell: Cell<T>): Lookup<T> {
      sweeps += 1;
      const positions: number[] = [];
      const lookup = super.closerSweep(markers, terminal, (p, right) => {
        positions.push(p);
        return cell(p, next => {
          assert.ok(next > p);
          return right(next);
        });
      });
      const expected: number[] = [];
      for (let p = this.end - 1; p >= this.start; p -= 1) {
        const ch = destinationControl(text.charCodeAt(p)) ? 'control' : text[p]!;
        if (markers.some(marker => (marker === 'escapePair' ? '\\' : marker) === ch)) expected.push(p);
      }
      assert.deepEqual(positions, expected);
      return lookup;
    }
    override sweep<T>(terminal: T, cell: (position: number, right: Lookup<T>) => T): Lookup<T> {
      sweeps += 1;
      let expected = this.end;
      const lookup = super.sweep(terminal, (p, right) => {
        assert.equal(p, --expected);
        return cell(p, next => {
          assert.ok(next > p);
          return right(next);
        });
      });
      assert.equal(expected, this.start);
      return lookup;
    }
  }
  const tables = new CheckedTables(text, 2, text.length - 2, workFor(text));
  const ask = () => {
    for (let p = tables.start; p < tables.end; p += 1) {
      tables.angleClose(p);
      tables.advisoryClose(p);
      tables.codeRun(p);
      tables.mathClose(p);
      for (const tag of ['<m', '<i>', '<b>'] as const) tables.wrapperEnd(tag, p);
      if (text[p] === '(') tables.destinations.read(p);
    }
  };
  ask();
  const built = sweeps;
  assert.ok(built > 0);
  ask();
  assert.equal(sweeps, built);
});

test('sparse lookups give the dense suffix answer across mask boundaries', () => {
  const unit = '\\'.repeat(97) + '\\>><' + 'x'.repeat(65) + '\u0080';
  for (const size of [31, 32, 33, unit.length, 2 * unit.length]) {
    const start = 7;
    const text = 'x'.repeat(start) + unit.repeat(2);
    const end = start + size;
    const tables = new InlineTables(text, start, end, workFor(text));
    const literal = tables.closerSweep(['\\'], -1, p => p);
    for (let p = start; p < start + Math.min(size, 97); p++) assert.equal(literal(p), p);
    const sparse = tables.closerSweep(['escapePair', '>', 'control'], -1, (p, right) =>
      text[p] === '\\' ? right(p + 2) : p);
    const dense = tables.sweep(-1, (p, right) => {
      if (text[p] === '\\') return right(p + 2);
      return text[p] === '>' || destinationControl(text.charCodeAt(p)) ? p : right(p + 1);
    });
    for (let p = start; p <= end; p += 1) assert.equal(sparse(p), dense(p));
  }
});

test('rewriting the first unit of a cached URL tail invalidates its punctuation', () => {
  const source = 'http://ab!';
  const run = new WrittenRun(source.length);
  const work = workFor(source);
  const fill = new GrowingFill(run, run.length, work);
  const tables = new InlineTables(run, 0, run.length, work, { growing: fill });
  run.prepend(source, OWNER.text, false);
  assert.equal(tokenAt(tables, 0, run.length, false)?.end, source.length - 1);
  fill.forget(source.length - 1);
  run.rewind(source.length - 1);
  run.prepend('http://a!', OWNER.text, false);
  assert.equal(tokenAt(tables, 0, run.length, false)?.end, source.length - 2);
});
