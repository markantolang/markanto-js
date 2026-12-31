/**
 * The fields of the tree (spec §7.1): for each node type, in the order of its tables, what each field holds. The type
 * check fails until a type or a field that `ast.ts` adds has its entry.
 */

import type { Block, Inline, Node } from '../ast.ts';
import { isIdentifier } from '../reader/own/block-id.ts';

/** The field names and the indexes that lead from one place of the tree to another. */
export type Path = readonly (string | number)[];

/** Told what is wrong with a value, at the path from the value to the place. */
export type Report = (path: Path, message: string) => void;

/** Reads a value that holds no node once, reports where it is not what §7.1 names, and gives its copy. */
export type ReadValue = (value: unknown, report: Report) => unknown;

/** The nodes that a field holds: any block, any inline, or the nodes of the one type that stands only there. */
export type Role = 'block' | 'inline' | Exclude<Node, Block | Inline>['type'];

export type Field = {
  readonly isOptional: boolean;
  /** Whether it holds a destination. */
  readonly isUrl?: true;
} & (
  | { readonly kind: 'value'; readonly read: ReadValue }
  | { readonly kind: 'node' | 'nodes'; readonly role: Role }
);

export type Fields = Readonly<Record<string, Field>>;

export function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The own enumerable fields of an object, each read once: one that is `undefined` is absent. */
export function fieldsGiven(value: object): Map<string, unknown> {
  const given = new Map<string, unknown>();
  for (const name of Object.keys(value)) {
    const field: unknown = (value as Record<string, unknown>)[name];
    if (field !== undefined) given.set(name, field);
  }
  return given;
}

/** The elements of an array, by its length and their indexes, each read once. */
export function elementsGiven(array: readonly unknown[]): unknown[] {
  return Array.from({ length: array.length }, (_, index) => array[index]);
}

/** A report about what stands at `name` of the value that `report` is about. */
function within(report: Report, name: string | number): Report {
  return (path, message) => report([name, ...path], message);
}

function valueThat(isMet: (value: unknown) => boolean, message: string): ReadValue {
  return (value, report) => {
    if (!isMet(value)) report([], message);
    return value;
  };
}

function oneOf(...choices: readonly unknown[]): ReadValue {
  return valueThat((value) => choices.includes(value), `must be one of ${choices.map((choice) => JSON.stringify(choice)).join(', ')}`);
}

const readString = valueThat((value) => typeof value === 'string', 'must be a string');
const readBoolean = valueThat((value) => typeof value === 'boolean', 'must be true or false');
const readAlignment = oneOf('none', 'left', 'center', 'right');

const readAlign: ReadValue = (value, report) => {
  if (!Array.isArray(value)) {
    report([], 'must be an array of alignments');
    return value;
  }
  return elementsGiven(value).map((alignment, column) => readAlignment(alignment, within(report, column)));
};

const readAttrs: ReadValue = (value, report) => {
  if (!isRecord(value)) {
    report([], 'must be an object of strings');
    return value;
  }
  const given = [...fieldsGiven(value)];
  return Object.fromEntries(given.map(([name, text]) => [name, readString(text, within(report, name))]));
};

const referenceFields = { kind: oneOf('full', 'collapsed', 'shortcut'), label: readString };

const readReference: ReadValue = (value, report) => {
  if (!isRecord(value)) {
    report([], 'must be an object of a kind and a label');
    return value;
  }
  const given = fieldsGiven(value);
  reportOthers(given, referenceFields, report);
  return Object.fromEntries(Object.entries(referenceFields).map(([name, read]) =>
    [name, read(given.get(name), within(report, name))]));
};

/** Report the given fields that `fields` does not list. */
export function reportOthers(given: ReadonlyMap<string, unknown>, fields: object, report: Report): void {
  for (const name of given.keys()) {
    if (!Object.hasOwn(fields, name)) report([name], 'is no field that §7.1 lists here');
  }
}

const required = (read: ReadValue): Field => ({ kind: 'value', isOptional: false, read });
const optional = (field: Field): Field => ({ ...field, isOptional: true });
const nodes = (role: Role): Field => ({ kind: 'nodes', isOptional: false, role });

const string = required(readString);
const url: Field = { ...string, isUrl: true };
const boolean = required(readBoolean);
const id = optional(required(valueThat((value) => typeof value === 'string' && isIdentifier(value),
  'must be an identifier, one or more of A-Z, a-z, 0-9, `_` and `-` (§3.1)')));
const blocks = nodes('block');
const inlines = nodes('inline');

/** What a link, an image and a block made of one name of their target. */
const target = { url, title: optional(string), reference: optional(required(readReference)) };
const attrs = optional(required(readAttrs));
const resource = { ...target, attrs, id, label: inlines, caption: optional(inlines) };

/** For each type of the nodes `N`, an entry for each of its fields in `ast.ts`. */
type FieldsByType<N extends Node> = { readonly [Type in N['type']]: Readonly<Record<FieldName<N, Type>, Field>> };
type FieldName<N extends Node, Type> = N extends Node ? (Type extends N['type'] ? Exclude<keyof N, 'type'> : never) : never;

const blockFields: FieldsByType<Block> = {
  paragraph: { id, children: inlines },
  heading: {
    level: required(oneOf(1, 2, 3, 4, 5, 6)),
    id,
    children: inlines,
  },
  thematicBreak: { id },
  blockQuote: { id, attribution: optional(inlines), children: blocks },
  list: {
    ordered: boolean,
    start: optional(required(valueThat(Number.isInteger, 'must be a whole number'))),
    tight: boolean,
    id,
    children: nodes('listItem'),
  },
  codeBlock: { info: optional(string), id, value: string },
  htmlBlock: { value: string },
  definition: { label: string, url, title: optional(string) },
  table: {
    align: required(readAlign),
    id,
    head: { kind: 'node', isOptional: false, role: 'tableRow' },
    body: nodes('tableRow'),
  },
  footnoteDefinition: { label: string, id, children: blocks },
  container: {
    form: required(oneOf('fenced', 'lined', 'alert')),
    containerType: optional(string),
    title: optional(string),
    attrs,
    id,
    children: blocks,
  },
  definitionList: { id, children: nodes('definitionItem') },
  mathBlock: { info: optional(string), id, value: string },
  imageBlock: { ...target, attrs, id, alt: inlines, caption: optional(inlines) },
  videoBlock: resource,
  audioBlock: resource,
  embedBlock: resource,
  downloadBlock: resource,
};

const inlineFields: FieldsByType<Inline> = {
  text: { value: string },
  softBreak: {},
  hardBreak: {},
  codeSpan: { value: string },
  emphasis: { children: inlines },
  strong: { children: inlines },
  strikethrough: { children: inlines },
  mark: { children: inlines },
  insert: { children: inlines },
  superscript: { value: string },
  subscript: { value: string },
  inlineMath: { value: string },
  link: { ...target, children: inlines },
  image: { ...target, alt: inlines },
  htmlInline: { value: string },
  footnoteReference: { label: string },
  metadataSpan: { kind: optional(required(oneOf('video', 'audio', 'embed', 'download'))), attrs, children: inlines },
};

const otherFields: FieldsByType<Exclude<Node, Block | Inline>> = {
  document: { children: blocks },
  listItem: { checked: optional(boolean), children: blocks },
  tableRow: { children: nodes('tableCell') },
  tableCell: { children: inlines },
  definitionItem: { tight: boolean, id, term: inlines, children: nodes('definitionDetails') },
  definitionDetails: { children: blocks },
};

/** The fields of each node type. */
export const fieldsByType: Readonly<Record<Node['type'], Fields>> = { ...otherFields, ...blockFields, ...inlineFields };

export type NodeFields = Readonly<Record<Node['type'], readonly string[]>>;

/** For each node type, the names that `namesOf` takes from its fields. */
function namesByType(namesOf: (fields: Fields) => readonly string[]): NodeFields {
  return Object.fromEntries(Object.entries(fieldsByType).map(([type, fields]) => [type, namesOf(fields)])) as NodeFields;
}

function nodeFieldsOf(fields: Fields): readonly string[] {
  const names = Object.keys(fields).filter((name) => fields[name]!.kind !== 'value');
  // §7.1 names an attribution before the children of its block quote, and the source has it after them (§3.6).
  return names.sort((a, b) => Number(a === 'attribution') - Number(b === 'attribution'));
}

/**
 * For each node type, the names of its fields that hold a node or a list of nodes, in the order of the source. A node
 * may lack one that is optional.
 */
export const nodeFields = namesByType(nodeFieldsOf);

/** For each node type, the names of its fields that hold a destination. */
export const urlFields = namesByType((fields) => Object.keys(fields).filter((name) => fields[name]!.isUrl));

export function isNodeType(type: unknown): type is Node['type'] {
  return typeof type === 'string' && Object.hasOwn(fieldsByType, type);
}

/** Whether a node of `type` stands where a field holds nodes of `role`. */
export function standsAs(type: Node['type'], role: Role): boolean {
  switch (role) {
    case 'block':
      return Object.hasOwn(blockFields, type);
    case 'inline':
      return Object.hasOwn(inlineFields, type);
    default:
      return type === role;
  }
}
