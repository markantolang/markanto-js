import assert from 'node:assert/strict';

import type { Document } from '../../src/ast.ts';
import schema from '../fixtures/case.schema.json' with { type: 'json' };
import type { DiagnosticKind, SpecExample } from './spec-examples.ts';

interface CaseFields {
  id: string;
  section: string;
  semanticAst?: Document;
  notes?: string;
}

export type Fixture = CaseFields & Pick<SpecExample, 'input' | 'expect'>;
export interface Supplement extends CaseFields {
  expect: Record<'normal' | 'strict', { diagnostics?: readonly DiagnosticKind[] }>;
}

const defs = schema.$defs;
const idPattern = new RegExp(schema.properties.id.pattern, 'u');

function object(value: unknown, label: string): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}

function fields(value: unknown, shape: { properties: object; required?: string[] }, label: string):
  asserts value is Record<string, unknown> {
  object(value, label);
  for (const key of shape.required ?? []) assert.ok(Object.hasOwn(value, key), `${label}.${key} missing`);
  for (const key of Object.keys(value)) assert.ok(Object.hasOwn(shape.properties, key), `${label}.${key} unexpected`);
}

/** Validate the two authored record shapes. The semantic AST has its own structural validator. */
export function validateRecord(value: unknown, path: string): asserts value is Fixture | Supplement {
  fields(value, schema, path);
  assert.ok(typeof value.id === 'string' && idPattern.test(value.id), `${path}: invalid case id`);
  const id = value.id;
  assert.ok(typeof value.section === 'string' && value.section.length >= schema.properties.section.minLength,
    `${id}.section must be nonempty text`);
  if ('notes' in value) assert.equal(typeof value.notes, 'string', `${id}.notes must be text`);
  if ('semanticAst' in value) object(value.semanticAst, `${id}.semanticAst`);

  const complete = 'input' in value;
  if (complete && typeof value.input !== 'string') {
    const { minimum, maximum } = defs.byte;
    assert.ok(Array.isArray(value.input) && value.input.every(n => Number.isInteger(n) && n >= minimum && n <= maximum),
      `${id}.input must be a string or byte array`);
  }
  fields(value.expect, complete ? defs.complete : defs.supplement, `${id}.expect`);
  for (const name of ['normal', 'strict']) {
    const mode: unknown = value.expect[name];
    const label = `${id}.expect.${name}`;
    fields(mode, complete ? defs.outcome : defs.exactDiagnostics, label);
    if (complete) {
      assert.equal(typeof mode.valid, 'boolean', `${label}.valid must be boolean`);
      if (mode.valid) assert.equal(typeof mode.canonical, 'string', `${label}.canonical must be text`);
      else assert.ok(!('canonical' in mode), `${label}.canonical unexpected for rejected input`);
    }
    if (!('diagnostics' in mode)) continue;
    assert.ok(Array.isArray(mode.diagnostics), `${label}.diagnostics must be an array`);
    for (const [index, diagnostic] of mode.diagnostics.entries()) {
      const pair = `${label}.diagnostics[${index}]`;
      fields(diagnostic, defs.diagnostic, pair);
      for (const key of ['category', 'severity'] as const) {
        const field = diagnostic[key];
        assert.ok(typeof field === 'string' && defs.diagnostic.properties[key].enum.includes(field), `${pair}.${key} unknown`);
      }
    }
  }
}
