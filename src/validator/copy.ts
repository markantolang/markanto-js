/**
 * The copy of a caller's tree and condition 1 of spec §7.2: each field holds what §7.1 names.
 *
 * One walk, without recursion, reads each field of the tree once into a fresh tree, so that what is checked is what is
 * written: the own enumerable fields of an object, and the elements of an array by their index. An object that stands
 * at two places is two nodes; one that holds itself is a fault.
 */

import type { Node } from '../ast.ts';
import { type Limits, ResourceExceeded } from '../shared/resource.ts';
import {
  elementsGiven,
  type Field,
  fieldsByType,
  fieldsGiven,
  isNodeType,
  isRecord,
  type Path,
  reportOthers,
  type Role,
  standsAs,
} from './fields.ts';

export interface Problem {
  /** The number of the condition in spec §7.2. */
  readonly condition: number;
  /** The field names and the indexes that lead from the document to the place. */
  readonly path: Path;
  /** Implementation text for people. */
  readonly message: string;
}

/** A node of the caller's tree, with its copy, at its place in the tree. */
export interface Place {
  /** The node that holds it; null for the document. */
  readonly holder: Place | null;
  /** The field of the holder, and the index in it, where it stands. */
  readonly step: Path;
  readonly source: object;
  /** The copy; it lacks the fields that are wrong when `hasSoundFields` is false. */
  readonly node: Node;
  /** How many blocks nest here, the document among them, as the reader counts them for `maxFrames`. */
  readonly depth: number;
  /** Whether the node meets condition 1, so that its other conditions can be checked. */
  hasSoundFields: boolean;
}

/** A value of the caller's tree that stands where a node must, and waits for its copy. */
interface Unread {
  readonly value: unknown;
  readonly role: Role;
  readonly holder: Place | null;
  readonly step: Path;
  /** Puts the copy where the value stands. */
  readonly put: (copy: Node) => void;
}

/** What the walk goes on with: a value, or the end of a node, all of whose nodes are copied. */
type Pending = Unread | { readonly endOf: object };

const roleNames: Readonly<Record<Role, string>> = {
  block: 'a block',
  inline: 'an inline',
  document: 'a `document`',
  listItem: 'a `listItem`',
  tableRow: 'a `tableRow`',
  tableCell: 'a `tableCell`',
  definitionItem: 'a `definitionItem`',
  definitionDetails: 'a `definitionDetails`',
};

/** The path from the document to `place`. */
export function pathOf(place: Place | null): Path {
  const steps: Path[] = [];
  for (let each = place; each !== null; each = each.holder) steps.push(each.step);
  return steps.reverse().flat();
}

/** Whether the reader opens a block for a node of `type`: not for an inline, nor for the row or cell of a table. */
function opensBlock(type: Node['type']): boolean {
  return !standsAs(type, 'inline') && type !== 'tableRow' && type !== 'tableCell';
}

/** The walk over one tree. */
class TreeCopier {
  /** The nodes that are copied, each before those inside it. */
  readonly places: Place[] = [];
  readonly problems: Problem[] = [];
  private readonly limits: Limits;
  private readonly pending: Pending[] = [];
  /** The nodes of the caller's tree around the value that is read. */
  private readonly around = new Set<object>();

  constructor(limits: Limits) {
    this.limits = limits;
  }

  copy(tree: unknown): void {
    this.pending.push({ value: tree, role: 'document', holder: null, step: [], put: () => {} });
    while (this.pending.length > 0) {
      const next = this.pending.pop()!;
      if ('endOf' in next) this.around.delete(next.endOf);
      else this.copyValue(next);
    }
  }

  private report(holder: Place | null, path: Path, message: string): void {
    if (holder !== null) holder.hasSoundFields = false;
    this.problems.push({ condition: 1, path: [...pathOf(holder), ...path], message });
  }

  private copyValue(unread: Unread): void {
    const { value, role, holder, step } = unread;
    if (isRecord(value) && this.around.has(value)) {
      this.report(holder, step, 'must not hold itself');
      return;
    }
    const given = isRecord(value) ? fieldsGiven(value) : new Map<string, unknown>();
    const type = given.get('type');
    // A node that stands at a wrong place is checked like any other.
    if (!isNodeType(type) || !standsAs(type, role)) this.report(holder, step, `must be ${roleNames[role]}`);
    if (isNodeType(type)) this.copyNode(unread, value as object, type, given);
  }

  private copyNode({ holder, step, put }: Unread, source: object, type: Node['type'], given: ReadonlyMap<string, unknown>): void {
    const { places, limits } = this;
    const depth = (holder?.depth ?? 0) + (opensBlock(type) ? 1 : 0);
    if (depth > limits.maxFrames) throw new ResourceExceeded(`the blocks nest deeper than maxFrames (${limits.maxFrames})`);
    // The document does not count, as in a reading.
    if (places.length > limits.maxNodes) throw new ResourceExceeded(`the tree holds more nodes than maxNodes (${limits.maxNodes})`);
    const place: Place = { holder, step, source, node: { type } as Node, depth, hasSoundFields: true };
    places.push(place);
    put(place.node);

    const fields = fieldsByType[type];
    reportOthers(given, { type, ...fields }, (path, message) => this.report(place, path, message));
    const inside: Unread[] = [];
    for (const [name, field] of Object.entries(fields)) {
      if (given.has(name) || !field.isOptional) this.copyField(place, name, field, given.get(name), inside);
    }
    this.around.add(source);
    this.pending.push({ endOf: source });
    for (const each of inside.reverse()) this.pending.push(each);
  }

  /** Copy a field that holds no node; add the values of any other to `inside`. */
  private copyField(place: Place, name: string, field: Field, value: unknown, inside: Unread[]): void {
    const copy = place.node as unknown as Record<string, unknown>;
    if (field.kind === 'value') {
      copy[name] = field.read(value, (path, message) => this.report(place, [name, ...path], message));
    } else if (field.kind === 'node') {
      inside.push({ value, role: field.role, holder: place, step: [name], put: (node) => { copy[name] = node; } });
    } else if (Array.isArray(value)) {
      const nodes: Node[] = [];
      copy[name] = nodes;
      for (const [index, element] of elementsGiven(value).entries()) {
        inside.push({ value: element, role: field.role, holder: place, step: [name, index], put: (node) => { nodes.push(node); } });
      }
    } else {
      this.report(place, [name], `must be an array, each element ${roleNames[field.role]}`);
    }
  }
}

/** The places of the nodes of `tree`, each before those inside it, with their copies, and the faults of the fields. */
export function copyTree(tree: unknown, limits: Limits): { readonly places: readonly Place[]; readonly problems: Problem[] } {
  const copier = new TreeCopier(limits);
  copier.copy(tree);
  return copier;
}
