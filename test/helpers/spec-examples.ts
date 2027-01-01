/**
 * The examples of the specification (spec §1.4): each states a source, its tree, its warnings and its outcome.
 *
 * A block that breaks the order of §1.4, is not closed or repeats an id is a fault of the specification, so reading
 * it throws.
 */

export interface TreeNode {
  readonly type: string;
  readonly [field: string]: unknown;
}

export interface SpecExample {
  readonly id: string;
  /** The section the example stands in, such as `3.4`. */
  readonly section: string;
  /** The source bytes. */
  readonly source: Uint8Array;
  readonly tree: TreeNode;
  /** The warning codes, each as often as the reading reports it, in the order the example states them. */
  readonly warnings: readonly string[];
  /** `canonical`, or the written bytes. */
  readonly outcome: 'canonical' | Uint8Array;
  readonly firstLine: number;
  readonly lastLine: number;
}

const opener = /^(`{3,})markanto-example$/u;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const sectionHeading = /^#{2,6} (\d+(?:\.\d+)*)\.? /u;

/** The bytes of source or written lines (§1.4): an ordinary line gives its UTF-8 bytes and a line feed. */
export function linesToBytes(lines: readonly string[]): Uint8Array {
  const chunks = lines.map((line) => {
    if (!line.startsWith('⟨')) return Buffer.from(`${line.replaceAll('→', '\t')}\n`, 'utf8');
    if (!/^⟨[0-9A-F]{2}(?: [0-9A-F]{2})*⟩$/u.test(line)) throw new Error(`invalid byte line ${line}`);
    return Buffer.from(line.slice(1, -1).replaceAll(' ', ''), 'hex');
  });
  return new Uint8Array(Buffer.concat(chunks));
}

// Nodes whose `children` hold nodes (§7.1), so that a node line without child lines states empty children.
const withChildren = new Set(['document', 'paragraph', 'heading', 'blockQuote', 'list', 'listItem', 'tableRow',
  'tableCell', 'footnoteDefinition', 'container', 'definitionList', 'definitionItem', 'definitionDetails', 'emphasis',
  'strong', 'strikethrough', 'mark', 'insert', 'link', 'metadataSpan']);
// Fields that hold nodes and are not `children` (§7.1). `head` holds one node, the others a list.
const nodeFields = new Set(['head', 'body', 'alt', 'attribution', 'term', 'caption', 'label']);
const singleNodeFields = new Set(['head']);
// The fields a node line holds, in one order that holds the order of every node of §7.1.
const lineFields = ['label', 'ordered', 'start', 'tight', 'level', 'checked', 'info', 'align', 'form', 'containerType',
  'url', 'title', 'reference', 'kind', 'attrs', 'id'];
// The nodes whose `label` is a string; on a resource block it holds nodes and has a line of its own.
const withTextLabel = new Set(['definition', 'footnoteDefinition', 'footnoteReference']);

/** The end of the JSON value that starts at `start`: a string, an array, an object, or a literal up to a space. */
function jsonEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]!;
    if (inString) {
      if (character === '\\') index += 1;
      else if (character === '"') {
        inString = false;
        if (depth === 0) return index + 1;
      }
    } else if (character === '"') inString = true;
    else if (character === '[' || character === '{') depth += 1;
    else if (character === ']' || character === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    } else if (character === ' ' && depth === 0) return index;
  }
  if (inString || depth !== 0) throw new Error(`unterminated JSON value in ${JSON.stringify(text)}`);
  return text.length;
}

/** One node line: its name, its ` name=value` fields, and a final JSON string for `value`. */
function readNodeLine(text: string): Record<string, unknown> {
  const name = /^[A-Za-z]+/u.exec(text)?.[0];
  if (name === undefined) throw new Error(`a tree line without a node name: ${JSON.stringify(text)}`);
  const node: Record<string, unknown> = { type: name };
  let position = name.length;
  let lastField = -1;
  while (position < text.length) {
    if (text[position] !== ' ') throw new Error(`expected a space at ${position} of ${JSON.stringify(text)}`);
    position += 1;
    if (text[position] === '"') {
      const end = jsonEnd(text, position);
      if (end !== text.length) throw new Error(`the value is not last in ${JSON.stringify(text)}`);
      node['value'] = JSON.parse(text.slice(position, end));
      position = end;
      continue;
    }
    const field = /^([A-Za-z]+)=/u.exec(text.slice(position));
    if (field === null) throw new Error(`unreadable field at ${position} of ${JSON.stringify(text)}`);
    const place = lineFields.indexOf(field[1]!);
    if (place <= lastField || (field[1] === 'label' && !withTextLabel.has(name))) throw new Error(`unknown, repeated or misplaced field ${field[1]} in ${JSON.stringify(text)}`);
    lastField = place;
    position += field[0].length;
    const end = jsonEnd(text, position);
    node[field[1]!] = JSON.parse(text.slice(position, end));
    position = end;
  }
  return node;
}

/** The tree lines of §1.4 as a tree. */
export function readTree(lines: readonly string[]): TreeNode {
  interface Open { indent: number; node: Record<string, unknown>; field: string | undefined }
  const indentOf = (line: string) => line.length - line.trimStart().length;
  if (lines[0] !== 'document') throw new Error('the first tree line is not `document`');
  const root = readNodeLine('document');
  root['children'] = [];
  const stack: Open[] = [{ indent: 0, node: root, field: undefined }];
  for (const line of lines.slice(1)) {
    const indent = indentOf(line);
    while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop();
    const parent = stack.at(-1);
    if (parent === undefined || indent !== parent.indent + 2) throw new Error(`misindented tree line ${JSON.stringify(line)}`);
    const text = line.slice(indent);
    const field = /^([A-Za-z]+):$/u.exec(text)?.[1];
    if (field !== undefined) {
      if (parent.field !== undefined || !nodeFields.has(field)) throw new Error(`unexpected field line ${JSON.stringify(line)}`);
      parent.node[field] = singleNodeFields.has(field) ? undefined : [];
      stack.push({ indent, node: parent.node, field });
      continue;
    }
    const node = readNodeLine(text);
    if (withChildren.has(node['type'] as string)) node['children'] = [];
    if (node['type'] === 'image') node['alt'] = [];
    const key = parent.field ?? 'children';
    if (singleNodeFields.has(key)) {
      if (parent.node[key] !== undefined) throw new Error(`a second node in the field ${key}`);
      parent.node[key] = node;
    } else {
      if (!Array.isArray(parent.node[key])) throw new Error(`a node below ${parent.node['type']}, which holds none`);
      (parent.node[key] as unknown[]).push(node);
    }
    stack.push({ indent, node, field: undefined });
  }
  return root as TreeNode;
}

export function extractExamples(specification: string): SpecExample[] {
  const lines = specification.split('\n');
  const examples = new Map<string, SpecExample>();
  let section = '';
  for (let index = 0; index < lines.length; index += 1) {
    const heading = sectionHeading.exec(lines[index]!);
    if (heading !== null) section = heading[1]!;
    const match = opener.exec(lines[index]!);
    if (match === null) continue;
    const firstLine = index + 1;
    const fence = match[1]!;
    const body: string[] = [];
    for (index += 1; index < lines.length && lines[index] !== fence; index += 1) {
      if (opener.test(lines[index]!)) throw new Error(`example opener on line ${index + 1} inside the example of line ${firstLine}`);
      body.push(lines[index]!);
    }
    if (index === lines.length) throw new Error(`the example of line ${firstLine} is not closed by ${fence}`);
    const lastLine = index + 1;
    const id = body[0] ?? '';
    try {
      if (!idPattern.test(id)) throw new Error('invalid example id');
      const earlier = examples.get(id);
      if (earlier !== undefined) throw new Error(`duplicate example id, first used on line ${earlier.firstLine}`);
      const sourceEnd = body.indexOf('.', 1);
      const treeEnd = body.indexOf('.', sourceEnd + 1);
      if (sourceEnd < 0 || treeEnd < 0 || treeEnd === sourceEnd + 1) throw new Error('expected source lines, `.`, tree lines, `.`');
      const rest = body.slice(treeEnd + 1);
      const warnings: string[] = [];
      while (rest[0]?.startsWith('warning ')) warnings.push(rest.shift()!.slice('warning '.length));
      const outcomeLine = rest.shift();
      let outcome: SpecExample['outcome'];
      if (outcomeLine === 'canonical' && rest.length === 0) outcome = 'canonical';
      else if (outcomeLine === 'written:') outcome = linesToBytes(rest);
      else throw new Error(`expected the outcome line, found ${JSON.stringify(outcomeLine)}`);
      examples.set(id, {
        id, section, firstLine, lastLine, warnings, outcome,
        source: linesToBytes(body.slice(1, sourceEnd)),
        tree: readTree(body.slice(sourceEnd + 1, treeEnd)),
      });
    } catch (error) {
      throw new Error(`${id} (lines ${firstLine}-${lastLine}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return [...examples.values()];
}

/**
 * A tree as JSON, which leaves out absent optional fields, as the tree lines of §1.4 do, with the entries of each
 * `attrs` as a list, since their order counts and an equality of objects does not see it.
 */
export function orderedAttrs(tree: unknown): unknown {
  return JSON.parse(JSON.stringify(tree, (key, value: unknown) =>
    key === 'attrs' && typeof value === 'object' && value !== null ? Object.entries(value) : value));
}
