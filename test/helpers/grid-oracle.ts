/**
 * A probe for the Grid's separators (spec 2.7.7): it asks whether a Grid cell reads as its lines read alone.
 * It decides cell contents with the production `parse`, so it is a consistency check over a wide vocabulary. The
 * independent references for the two procedures are `grid-partition.mjs` and `grid-spans.mjs`.
 *
 * For a fenced body it tries every choice of "these marker lines are separators, the others are content". A choice is
 * consistent when every cell, read by the plain block reader with its content markers replaced by an inert word of
 * the same length, is `ok`, and every content marker lies inside a node that makes it literal: an inline code span,
 * a code block, a math block or a comment. The plain block reader is `parse` of the cell wrapped in a fenced
 * container that holds no marker line, so its blocks are ordinary fenced content.
 *
 * The expectation for the body is then: the Grid of the one consistent choice, an ordinary body when that choice
 * has no separator, `invalid` when no choice is consistent, and "ambiguous" when more than one is.
 */
import { parse } from '../../src/index.ts';
import type { Container, Document } from '../../src/ast.ts';

type Separator = '::' | '--' | '==';
const placeholder: Record<Separator, string> = { '::': 'QC', '--': 'QD', '==': 'QE' };
const literalTypes = new Set(['inlineCode', 'codeBlock', 'mathBlock', 'commentBlock']);

/** The fenced container of a probe source: a child of the document, or of the lined container around it. */
function fencedContainer(document: Document): Container | null {
  for (const node of document.children) {
    if (node.type !== 'container') continue;
    if (node.form === 'fenced') return node;
    for (const child of node.children) if (child.type === 'container' && child.form === 'fenced') return child;
  }
  return null;
}

/** A baseline separator has two characters at column 0, then ASCII blanks only. */
export function separatorKind(line: string): Separator | null {
  const kind = line.slice(0, 2);
  if (kind !== '::' && kind !== '--' && kind !== '==') return null;
  for (let i = 2; i < line.length; i += 1) if (line[i] !== ' ' && line[i] !== '\t') return null;
  return kind;
}

/** A continuation slot: a lone `^` or `<` is its only line with content (spec 2.7.7, step 6). */
function isContinuation(lines: readonly string[]): boolean {
  const content = lines.filter(line => !/^[ \t]*$/.test(line));
  return content.length === 1 && /^[<^][ \t]*$/.test(content[0]!);
}

interface Cell { children: unknown[] }

/** The blocks of one cell, or null when the cell is not `ok`, holds a marker outside a literal, or an id. */
function readCell(lines: readonly string[], context: (body: string) => string, prefixLength: number, inGrid: boolean): Cell | null {
  const written = lines.map(line => {
    const kind = separatorKind(line);
    return kind ? placeholder[kind] + line.slice(2) : line;
  });
  const source = context(written.join('\n'));
  const parsed = parse(source);
  if (parsed.status !== 'ok') return null;
  const container = fencedContainer(parsed.document);
  if (!container) return null;
  const ranges: [number, number][] = [];
  let hasId = false;
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const record = node as Record<string, unknown>;
    if (record['id'] !== undefined) hasId = true;
    if (typeof record['type'] === 'string' && literalTypes.has(record['type'])) {
      const range = parsed.annotations.forNode(record)?.range;
      if (range) ranges.push([range.start.offset, range.end.offset]);
    }
    for (const value of Object.values(record)) walk(value);
  };
  walk(container.children);
  if (hasId && inGrid) return null;
  let offset = prefixLength;
  for (const line of lines) {
    if (separatorKind(line) && !ranges.some(([start, end]) => start < offset && offset + line.length <= end)) return null;
    offset += line.length + 1;
  }
  const restored = JSON.stringify(container.children).replaceAll('QC', '::').replaceAll('QD', '--').replaceAll('QE', '==');
  return { children: JSON.parse(restored) as unknown[] };
}

export type Expectation =
  | { kind: 'ordinary'; children: string }
  | { kind: 'grid'; grid: string; separators: number[] }
  | { kind: 'invalid' }
  | { kind: 'ambiguous'; choices: number[][] }
  | { kind: 'skipped'; reason: string };

/** Rows and columns from the separators between the cells, as spec 2.7.7 states them; null when the geometry is no Grid. */
function buildGrid(cells: readonly Cell[], kinds: readonly Separator[]): unknown | null {
  const rows: Cell[][] = [[]];
  let headerRows = 0;
  cells.forEach((cell, i) => {
    rows.at(-1)!.push(cell);
    const kind = kinds[i];
    if (kind === undefined) return;
    if (kind !== '--') rows.push([]);
    if (kind === '::') {
      if (headerRows > 0) headerRows = -1;
      else if (headerRows === 0) headerRows = rows.length - 1;
    }
  });
  if (headerRows < 0) return null;
  const columns = rows[0]!.length;
  if (rows.some(row => row.length !== columns)) return null;
  const toRow = (row: Cell[]): unknown => ({ type: 'gridRow', cells: row.map((cell, c) => ({ type: 'gridCell', column: c + 1, children: cell.children })) });
  const header = rows.slice(0, headerRows).map(toRow);
  const body = rows.slice(headerRows).map(toRow);
  if (body.length === 0) return null;
  return { type: 'grid', columns, ...(header.length ? { header } : {}), rows: body };
}

/** `context` wraps a body in its fenced container; `prefixLength` is the length of what it writes before the body. */
export function expectation(body: readonly string[], context: (body: string) => string = text => ':::\n' + text + '\n:::\n',
  prefixLength = 4): Expectation {
  const markers = body.flatMap((line, i) => separatorKind(line) ? [i] : []);
  if (markers.length > 6) return { kind: 'skipped', reason: 'more than six marker lines' };
  const consistent: { separators: number[]; value: Expectation }[] = [];
  for (let mask = 0; mask < 1 << markers.length; mask += 1) {
    const separators = markers.filter((_, bit) => mask & (1 << bit));
    const cells: Cell[] = [];
    let start = 0;
    let fits = true;
    let continuation = false;
    for (const stop of [...separators, body.length]) {
      const lines = body.slice(start, stop);
      if (separators.length && isContinuation(lines)) continuation = true;
      const cell = lines.length ? readCell(lines, context, prefixLength, separators.length > 0) : null;
      if (!cell || cell.children.length === 0) { fits = false; break; }
      cells.push(cell);
      start = stop + 1;
    }
    if (!fits) continue;
    if (continuation) return { kind: 'skipped', reason: 'a continuation cell' };
    if (!separators.length) {
      consistent.push({ separators, value: { kind: 'ordinary', children: JSON.stringify(cells[0]!.children) } });
      continue;
    }
    const grid = buildGrid(cells, separators.map(i => separatorKind(body[i]!)!));
    consistent.push({ separators, value: grid ? { kind: 'grid', grid: JSON.stringify(grid), separators } : { kind: 'invalid' } });
  }
  if (consistent.length === 0) return { kind: 'invalid' };
  if (consistent.length > 1) return { kind: 'ambiguous', choices: consistent.map(choice => choice.separators) };
  return consistent[0]!.value;
}

export type Verdict = { agrees: true } | { agrees: false; reason: string };

/** Compare what `parse` gives for the body in its context with the expectation. */
export function compare(source: string, expected: Expectation, options: { strict?: boolean; errorRecovery?: boolean } = {}): Verdict {
  let parsed;
  try {
    parsed = parse(source, options);
  } catch (error) {
    return { agrees: false, reason: `parse THROWS: ${(error as Error).message}` };
  }
  if (expected.kind === 'skipped') return { agrees: true };
  if (expected.kind === 'ambiguous') return { agrees: false, reason: 'more than one consistent partition' };
  if (parsed.status === 'resource') return { agrees: false, reason: 'resource' };
  if (expected.kind === 'invalid') {
    return parsed.status === 'invalid' ? { agrees: true } : { agrees: false, reason: 'parse is ok, and no choice of separators is consistent' };
  }
  if (parsed.status !== 'ok') {
    if (options.strict && parsed.diagnostics[0]?.category === 'noncanonical') return { agrees: true };
    const message = parsed.diagnostics.find(d => d.severity === 'error')?.message ?? '';
    return { agrees: false, reason: `parse is invalid (${message}), the oracle reads ${expected.kind === 'grid' ? 'a Grid with separators at lines ' + expected.separators.join(',') : 'an ordinary body'}` };
  }
  const container = fencedContainer(parsed.document);
  if (!container) return { agrees: false, reason: 'no fenced container in the tree' };
  const actual = JSON.stringify(container.children);
  const wanted = expected.kind === 'grid' ? `[${expected.grid}]` : expected.children;
  return actual === wanted ? { agrees: true } : { agrees: false, reason: `another tree: ${actual} where the oracle reads ${wanted}` };
}
