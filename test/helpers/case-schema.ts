import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import type { Document } from '../../src/ast.ts';
import type { Position, Range } from './block-ranges.ts';
import type { DiagnosticKind, Expectation, SpecExample } from './spec-examples.ts';

/** One replacement inside one line of the input. A fragment is text, or bytes where the input is given as bytes. */
export interface Repair {
  line: number;
  from: string | readonly number[];
  to: string | readonly number[];
}

/** A diagnostic as a record lists it. Only a syntax or semantic error states where it starts (§7.9). */
export type StatedDiagnostic = DiagnosticKind & { start?: Position };

interface CaseFields {
  id: string;
  section: string;
  rules?: string[];
  semanticAst?: Document;
  /** The range of a block, under the JSON Pointer (RFC 6901) that names the block in `semanticAst`. */
  ranges?: Record<string, Range>;
  repair?: Repair;
  notes?: string;
  pending?: { step: 'blocks' | 'inline' | 'writer'; fails: string[] };
}

export interface Fixture extends CaseFields {
  input: SpecExample['input'];
  expect: Record<'normal' | 'strict', Expectation<StatedDiagnostic>>;
}
export interface Supplement extends CaseFields {
  expect: Record<'normal' | 'strict', { diagnostics?: readonly StatedDiagnostic[] }>;
}

type Check = (value: unknown, path: string) => string | undefined;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rule(test: (value: unknown) => boolean, message: string): Check {
  return (value, path) => test(value) ? undefined : `${path} ${message}`;
}

function childPointer(parent: string, key: string): string {
  return parent + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
}

export function resolveReference(root: unknown, ref: unknown): unknown {
  assert.ok(typeof ref === 'string' && ref.startsWith('#'), `expected a local $ref: ${ref}`);
  const pointer = decodeURIComponent(ref.slice(1));
  assert.ok(pointer === '' || pointer.startsWith('/'), `expected a JSON Pointer: ${ref}`);
  let target = root;
  for (const token of pointer.split('/').slice(1)) {
    const name = token.replaceAll('~1', '/').replaceAll('~0', '~');
    assert.ok(target !== null && typeof target === 'object' && Object.hasOwn(target, name), `unknown $ref ${ref}`);
    target = (target as Record<string, unknown>)[name];
  }
  return target;
}

/** Compile the keywords used by the case schema, including branches that no current record visits. */
function compile(root: Record<string, unknown>) {
  const compiled = new Map<object, Check | null>();
  const types = new Map<string, (value: unknown) => boolean>([
    ['object', object], ['array', Array.isArray], ['integer', Number.isInteger],
    ['number', value => typeof value === 'number'], ['string', value => typeof value === 'string'],
    ['boolean', value => typeof value === 'boolean'], ['null', value => value === null],
  ]);

  function build(schema: unknown, pointer = '#'): Check {
    if (typeof schema === 'boolean') return rule(() => schema, `is forbidden [${pointer}]`);
    assert.ok(object(schema), 'expected a schema object');
    const cached = compiled.get(schema);
    assert.notStrictEqual(cached, null, 'recursive case schema reference');
    if (cached) return cached;
    compiled.set(schema, null);
    const checks: Check[] = [];
    let condition: Check | undefined;
    let then: Check | undefined;
    let otherwise: Check | undefined;
    for (const [key, operand] of Object.entries(schema)) {
      const at = pointer + '/' + key;
      switch (key) {
        case '$schema':
          assert.equal(operand, 'https://json-schema.org/draft/2020-12/schema', 'unsupported schema dialect');
          break;
        case 'title':
        case 'description':
          assert.equal(typeof operand, 'string', key);
          break;
        case '$defs':
          assert.ok(object(operand), key);
          for (const [name, child] of Object.entries(operand)) build(child, childPointer(at, name));
          break;
        case '$ref':
          checks.push(build(resolveReference(root, operand), String(operand)));
          break;
        case 'type': {
          const matches = typeof operand === 'string' && types.get(operand);
          assert.ok(matches, `unsupported schema type ${operand}`);
          checks.push(rule(matches, `must have type ${operand} [${at}]`));
          break;
        }
        case 'properties':
          assert.ok(object(operand), key);
          for (const [name, child] of Object.entries(operand)) {
            const check = build(child, childPointer(at, name));
            checks.push((value, path) => object(value) && Object.hasOwn(value, name)
              ? check(value[name], `${path}.${name}`) : undefined);
          }
          break;
        case 'required':
          assert.ok(Array.isArray(operand) && operand.every(name => typeof name === 'string'), key);
          for (const name of operand) {
            checks.push((value, path) => object(value) && !Object.hasOwn(value, name) ? `${path}.${name} missing [${at}]` : undefined);
          }
          break;
        case 'additionalProperties': {
          const check = build(operand, at);
          const properties = schema.properties ?? {};
          assert.ok(object(properties), 'properties');
          checks.push((value, path) => {
            if (!object(value)) return;
            for (const name of Object.keys(value)) {
              if (Object.hasOwn(properties, name)) continue;
              const error = check(value[name], `${path}.${name}`);
              if (error) return error;
            }
          });
          break;
        }
        case 'minItems':
          assert.ok(typeof operand === 'number' && Number.isInteger(operand) && operand >= 0, key);
          checks.push(rule(value => !Array.isArray(value) || value.length >= operand, `requires at least ${operand} items [${at}]`));
          break;
        case 'uniqueItems':
          assert.equal(typeof operand, 'boolean', key);
          checks.push(rule(value => {
            if (!operand || !Array.isArray(value)) return true;
            return value.every((item, index) => value.findIndex(other => isDeepStrictEqual(item, other)) === index);
          }, `requires unique items [${at}]`));
          break;
        case 'items': {
          const check = build(operand, at);
          checks.push((value, path) => {
            if (!Array.isArray(value)) return;
            for (const [i, item] of value.entries()) {
              const error = check(item, `${path}[${i}]`);
              if (error) return error;
            }
          });
          break;
        }
        case 'enum':
          assert.ok(Array.isArray(operand), key);
          checks.push(rule(value => operand.some(item => isDeepStrictEqual(value, item)), `outside enum [${at}]`));
          break;
        case 'const':
          checks.push(rule(value => isDeepStrictEqual(value, operand), `must equal ${JSON.stringify(operand)} [${at}]`));
          break;
        case 'pattern': {
          assert.ok(typeof operand === 'string', key);
          const pattern = new RegExp(operand, 'u');
          checks.push(rule(value => typeof value !== 'string' || pattern.test(value), `must match ${pattern} [${at}]`));
          break;
        }
        case 'minLength':
          assert.ok(typeof operand === 'number' && Number.isInteger(operand) && operand >= 0, key);
          checks.push(rule(value => typeof value !== 'string' || [...value].length >= operand, `shorter than ${operand} [${at}]`));
          break;
        case 'minimum':
        case 'maximum':
          assert.ok(typeof operand === 'number', key);
          checks.push(rule(value => typeof value !== 'number' || (key === 'minimum' ? value >= operand : value <= operand),
            `outside ${key} ${operand} [${at}]`));
          break;
        case 'oneOf': {
          assert.ok(Array.isArray(operand), key);
          const alternatives = operand.map((child, i) => build(child, at + '/' + i));
          checks.push((value, path) => {
            const failures = alternatives.map(check => check(value, path)).filter(error => error !== undefined);
            if (alternatives.length - failures.length === 1) return;
            return `${path} must match exactly one alternative [${at}]` +
              (failures.length === alternatives.length ? ': ' + failures.join(', ') : '');
          });
          break;
        }
        case 'not': {
          const check = build(operand, at);
          checks.push((value, path) => check(value, path) ? undefined : `${path} matches forbidden schema ${JSON.stringify(operand)} [${at}]`);
          break;
        }
        case 'if': condition = build(operand, at); break;
        case 'then': then = build(operand, at); break;
        case 'else': otherwise = build(operand, at); break;
        default: throw new Error(`unknown case schema keyword ${key}`);
      }
    }
    const checkSchema: Check = (value, path) => {
      for (const check of checks) {
        const error = check(value, path);
        if (error) return error;
      }
      if (condition) return (condition(value, path) ? otherwise : then)?.(value, path);
    };
    compiled.set(schema, checkSchema);
    return checkSchema;
  }
  return build;
}

export const caseSchemaPath = 'test/fixtures/case.schema.json';

export function readCaseSchema(root: URL) {
  const schema = JSON.parse(readFileSync(new URL(caseSchemaPath, root), 'utf8'));
  const build = compile(schema);
  const check = build(schema);
  const checkId = build(schema.properties.id);
  function validateRecord(value: unknown, path: string): Fixture | Supplement {
    const error = check(value, path);
    if (error) throw new Error(error);
    return value as Fixture | Supplement;
  }
  return { validateRecord, validId: (id: string) => !checkId(id, 'id') };
}
