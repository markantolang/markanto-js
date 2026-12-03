import assert from 'node:assert/strict';
import { type Inline, type Paragraph, type ParseResult, walkBlockScopes } from '../../src/index.ts';
import { InlineTables } from '../../src/parser/inline/boundaries.ts';
import { tokenAt } from '../../src/parser/inline/lexemes.ts';
import { scanEntity } from '../../src/parser/inline/entities.ts';
import { escapable } from '../../src/parser/inline/tokens.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { taskState } from '../../src/parser/lists.ts';
import { scriptBracketsPair } from './bracket-walk.ts';

interface Unit { at: number; end: number; value: string }
interface Opener { at: number; label: boolean }

/** Reference for §10.8. The annotations identify Text, real labels and tag wrappers.
 * Decode every Text bracket before either walk. Other syntax keeps its written spelling. */
export function checkBracketSpelling(source: string, read: Extract<ParseResult, { status: 'ok' }>): void {
  const work = new InlineWork(Infinity);
  const position = (node: object) => read.annotations.forNode(node)!.range;
  const forced = new Set<number>(); // Text openers to escape on the next walk of this sequence.
  const expected = new Map<Unit, string>();
  // The reader strips the enclosing quote or list prefix from continuation lines.
  const linePrefixes = new Map<number, number>();
  const units = new Map<Inline, Unit[]>();
  function textUnits(node: Inline): Unit[] {
    const known = units.get(node);
    if (known) return known;
    const { start, end } = position(node);
    const chars: Unit[] = [];
    for (let at = start.offset; at < end.offset;) {
      const first = at++;
      let value = source[first]!;
      if (value === '\\' && at < end.offset && escapable(source.charCodeAt(at))) value = source[at++]!;
      else if (value === '&') {
        const entity = scanEntity(source, first, end.offset, work);
        if (entity.kind === 'decoded') { value = entity.value; at = entity.end; }
      }
      chars.push({ value, at: first, end: at });
    }
    units.set(node, chars);
    return chars;
  }

  const definitionEscapes = new Set<number>();
  let definitionStart = -1;
  // Try the reference walk's spelling with just the guards decided so far.
  // Read the label anew after each escape, independently of the writer's plan.
  function definition(nodes: readonly Inline[], end: number): void {
    const first = nodes[0];
    if (!first) return;
    const start = position(first).start.offset;
    const content = source.slice(start, end);
    if ((!content.startsWith('[') && !content.startsWith('\\[')) || !content.includes(']:')) return;
    definitionStart = start;
    for (;;) {
      let cursor = start;
      let raw = '';
      const closes = new Map<number, number>();
      const edits = [...expected].map(([{ at, end }, spelling]) => ({ at, end, spelling }));
      for (const [at, end] of linePrefixes) edits.push({ at, end, spelling: '' });
      for (const { at, end, spelling } of edits.sort((a, b) => a.at - b.at)) {
        raw += source.slice(cursor, at);
        if (spelling === ']') closes.set(raw.length, at);
        raw += spelling;
        cursor = end;
      }
      raw += source.slice(cursor, end);
      const match = /^\[((?:\\[\s\S]|[^\\[\]])*)\]:/u.exec(raw);
      if (!match) return;
      const label = match[1]!;
      if (!/\S/u.test(label) || [...label].length > 999 && !/^\\?\^[-_A-Za-z0-9]+$/u.test(label)) return;
      const close = closes.get(1 + label.length);
      if (close !== undefined) {
        definitionEscapes.add(close);
        sequence(nodes, end);
        continue;
      }
      // A structural close ends the search. Only a Text opener can be hidden.
      definitionEscapes.clear();
      if (first.type === 'text') definitionEscapes.add(start);
      sequence(nodes, end);
      return;
    }
  }
  function walk(nodes: readonly Inline[], list: Opener[], around: boolean, end: number): void {
    for (const [index, node] of nodes.entries()) {
      if (node.type === 'text') {
        const chars = textUnits(node);
        for (const [i, char] of chars.entries()) {
          const top = list.at(-1);
          const next = chars[i + 1];
          if (char.value === '[') {
            const escape = forced.has(char.at) || definitionEscapes.has(char.at);
            expected.set(char, escape ? '\\[' : '[');
            if (!escape) list.push({ at: char.at, label: false });
          } else if (char.value === ']') {
            let escape = top?.label === true || definitionEscapes.has(char.at) && !forced.has(definitionStart);
            if (next?.value === '(') {
              expected.set(next, '(');
              if (around || top) escape = true;
            }
            expected.set(char, escape ? '\\]' : ']');
            if (!escape) list.pop();
          } else if (char.value === '^' && chars[i - 1]?.value === '[') {
            // The identifier is a fact about the written suffix. Its closing bracket
            // can also be the structural closer of the surrounding link.
            const suffix = source.slice(char.end, end);
            const identifier = /^([A-Za-z0-9_-]+)\](?:[^(]|$)/u.exec(suffix);
            const note = expected.get(chars[i - 1]!) === '[' && identifier && !definitionEscapes.has(char.end + identifier[1]!.length);
            const plain = '^' + suffix;
            const script = tokenAt(new InlineTables(plain, 0, plain.length, work), 0, plain.length, false);
            const opensScript = script?.kind === 'sup' && (!top || scriptBracketsPair(script.value));
            expected.set(char, note || opensScript ? '\\^' : '^');
          }
        }
      } else if (node.type === 'link' || node.type === 'inlineImage') {
        const opener = { at: position(node).start.offset, label: true };
        list.push(opener);
        walk(node.type === 'link' ? node.children : node.alt, list, around, end);
        while (list.at(-1) !== opener) forced.add(list.pop()!.at);
        list.pop();
      } else if ('children' in node) {
        const range = position(node);
        if (source[range.start.offset] === '<') {
          walk(node.children, [], around || list.length > 0, range.end.offset - 4);
        } else walk(node.children, list, around, end);
      } else if (node.type === 'sup' || node.type === 'sub') {
        if (!scriptBracketsPair(node.value)) {
          for (const open of list) { assert.ok(!open.label, source); forced.add(open.at); }
          list.length = 0;
        }
      } else if (node.type === 'hardBreak' || node.type === 'softBreak') {
        const range = position(node);
        const hard = node.type === 'hardBreak';
        if (hard) list.length = 0;
        const at = (hard ? range.end.offset : range.start.offset) + 1;
        const end = hard ? position(nodes[index + 1]!).start.offset : range.end.offset;
        if (end > at) linePrefixes.set(at, end);
      }
    }
  }

  function sequence(nodes: readonly Inline[], end: number, label = false): void {
    forced.clear();
    function pass(): void {
      const list: Opener[] = label ? [{ at: -1, label: true }] : [];
      walk(nodes, list, false, end);
      if (label) for (const open of list) if (!open.label) forced.add(open.at);
    }
    pass();
    if (forced.size) pass();
  }

  const untasked = new Set<Paragraph>();
  walkBlockScopes(read.document, block => {
    if (block.type === 'list') {
      if (block.kind !== 'definition') {
        for (const item of block.items) if (!item.task) untasked.add(item.children[0]);
      }
      return;
    }
    const { end } = position(block);
    expected.clear();
    linePrefixes.clear();
    definitionEscapes.clear();
    definitionStart = -1;
    if (block.type === 'table') {
      for (const row of [block.head, ...block.body]) {
        for (const cell of row.cells) sequence(cell.children, position(cell).end.offset);
      }
    } else {
      if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'footnoteDefinition') {
        const first = block.children[0];
        sequence(block.children, end.offset);
        if (block.type !== 'heading') definition(block.children, end.offset);
        // The block guard sees the spelled marker. A close already escaped by
        // the inline rules leaves no task for the opening bracket to protect.
        if (block.type === 'paragraph' && untasked.has(block) && first?.type === 'text' && taskState(first.value, 0, first.value.length)) {
          const [open, , close] = textUnits(first);
          if (expected.get(close!) === ']') expected.set(open!, '\\[');
        }
      } else if (block.type === 'quoteRegion' && block.attribution) sequence(block.attribution, end.offset);
      else if ('alt' in block || 'label' in block) {
        sequence('alt' in block ? block.alt : block.label, end.offset, true);
        if (block.caption) sequence(block.caption, end.offset);
      }
    }
    for (const [unit, spelling] of expected) assert.equal(source.slice(unit.at, unit.end), spelling, source + ' at ' + unit.at);
  });
}
