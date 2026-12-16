/**
 * An independent reference for footnote binding (spec §3.4). It shares no code with the reader: it reads the tree and
 * the ranges a reading gives, normalises labels by its own reading of CommonMark §4.7 and of CaseFolding.txt, and
 * decides which definition binds by where each starts.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Document, FootnoteDefinition, FootnoteReference, Node } from '../../src/ast.ts';
import type { Annotations } from '../../src/index.ts';

// Full case folding, the statuses C and F of CaseFolding.txt.
const folding = new Map<number, string>();
const caseFolding = readFileSync(join(import.meta.dirname, '../../data/unicode-18.0.0/CaseFolding.txt'), 'utf8');
for (const line of caseFolding.split('\n')) {
  const fields = line.split('#')[0]!.split(';').map((field) => field.trim());
  if (fields.length < 3 || (fields[1] !== 'C' && fields[1] !== 'F')) continue;
  const mapped = fields[2]!.split(' ').map((hex) => Number.parseInt(hex, 16));
  folding.set(Number.parseInt(fields[0]!, 16), String.fromCodePoint(...mapped));
}

/** CommonMark §4.7: trim and collapse spaces, tabs and line endings, then fold case. */
export function footnoteKey(label: string): string {
  const collapsed = label.split(/[ \t\r\n]+/u).filter((part) => part !== '').join(' ');
  let key = '';
  for (const character of collapsed) key += folding.get(character.codePointAt(0)!) ?? character;
  return key;
}

function* nodesOf(document: Document): Generator<Node> {
  const stack: Node[] = [document];
  while (stack.length > 0) {
    const node = stack.pop()!;
    yield node;
    const fields = node as unknown as Record<string, unknown>;
    const children: Node[] = [];
    for (const key of ['head', 'body', 'alt', 'children']) {
      const value = fields[key];
      if (Array.isArray(value)) children.push(...(value as Node[]));
      else if (value !== undefined && typeof value === 'object') children.push(value as Node);
    }
    stack.push(...children.reverse());
  }
}

export interface FootnoteBinding {
  /** The definition each reference uses. */
  readonly uses: ReadonlyMap<FootnoteReference, FootnoteDefinition>;
  readonly binding: ReadonlySet<FootnoteDefinition>;
  readonly used: ReadonlySet<FootnoteDefinition>;
}

export function footnoteBinding(document: Document, annotations: Annotations): FootnoteBinding {
  const definitions: FootnoteDefinition[] = [];
  const references: FootnoteReference[] = [];
  for (const node of nodesOf(document)) {
    if (node.type === 'footnoteDefinition') definitions.push(node);
    if (node.type === 'footnoteReference') references.push(node);
  }
  const startOf = (node: Node) => {
    const range = annotations.forNode(node);
    if (range === undefined) throw new Error(`a ${node.type} without a range`);
    return [range.start.line, range.start.column] as const;
  };
  const binds = new Map<string, FootnoteDefinition>();
  for (const definition of definitions) {
    const key = footnoteKey(definition.label);
    const known = binds.get(key);
    if (known === undefined) { binds.set(key, definition); continue; }
    const [line, column] = startOf(definition);
    const [knownLine, knownColumn] = startOf(known);
    if (line < knownLine || (line === knownLine && column < knownColumn)) binds.set(key, definition);
  }
  const uses = new Map<FootnoteReference, FootnoteDefinition>();
  for (const reference of references) {
    const definition = binds.get(footnoteKey(reference.label));
    if (definition === undefined) throw new Error(`footnote reference ${JSON.stringify(reference.label)} binds nothing`);
    uses.set(reference, definition);
  }
  return { uses, binding: new Set(binds.values()), used: new Set(uses.values()) };
}

/**
 * The footnote warnings that follow from the binding (spec §3.4, §7.3): `footnote/duplicate` on each definition that
 * does not bind, `footnote/unused` on each binding one that no reference uses, each on the label from `[` to `]`. A
 * footnote definition starts at its `[`, and its label holds no line ending.
 */
export function expectedFootnoteWarnings(document: Document, annotations: Annotations) {
  const { binding, used } = footnoteBinding(document, annotations);
  const warnings: { code: string; range: { start: { line: number; column: number }; end: { line: number; column: number } } }[] = [];
  for (const node of nodesOf(document)) {
    if (node.type !== 'footnoteDefinition') continue;
    const code = !binding.has(node) ? 'footnote/duplicate' : used.has(node) ? undefined : 'footnote/unused';
    if (code === undefined) continue;
    const { start } = annotations.forNode(node)!;
    const end = { line: start.line, column: start.column + [...`[^${node.label}]`].length };
    warnings.push({ code, range: { start, end } });
  }
  return warnings;
}
