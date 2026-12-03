/**
 * The extractor for the JSON form: the body of the fence is one JSON record in the shape of a conformance fixture
 * (docs/CONFORMANCE.md), so the record that stands in the specification is the record a runner reads.
 *
 *   ```markanto-example
 *   {
 *     "id": "inline.label.wrapper-crossing",
 *     "spec": "10.5.1",
 *     "source": "[a <i>b](u) c</i>\n",
 *     "expect": {
 *       "normal": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]},
 *       "strict": {"valid":false,"diagnostics":[{"category":"syntax","severity":"error"}]}
 *     }
 *   }
 *   ```
 *
 * A record states every byte of its source, its semantic AST where the source is valid, and each mode on its own.
 * How it is laid out is free, as in any JSON.
 */
import { EXAMPLE_INFO_TOKEN, malformed, readExamples } from './examples.ts';
import type { DiagnosticKind, ExampleFence, ModeExpectation, SpecExample } from './examples.ts';

const RECORD_KEYS = ['id', 'spec', 'source', 'expect', 'semanticAst', 'notes'];

export function extractJsonExamples(specSource: string): SpecExample[] {
  return readExamples(specSource, readJsonExample);
}

/**
 * How a record is laid out in its fence: `keys` as a person would write it, one key and each mode on a line of its
 * own; `line` on one line; `pretty` as `JSON.stringify` indents it with two spaces.
 */
export type JsonLayout = 'keys' | 'line' | 'pretty';

/** The fence that holds a fixture record. */
export function writeJsonExample(record: object, layout: JsonLayout): string {
  const body = layout === 'keys' ? writeByKeys(record) : JSON.stringify(record, null, layout === 'pretty' ? 2 : 0);
  return `\`\`\`${EXAMPLE_INFO_TOKEN}\n${body}\n\`\`\`\n`;
}

function writeByKeys(record: object): string {
  const members = Object.entries(record).map(([key, value]) => {
    if (key !== 'expect' || !isRecord(value)) return `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`;
    const modes = Object.entries(value).map(([mode, expectation]) => `    ${JSON.stringify(mode)}: ${JSON.stringify(expectation)}`);
    return `  "expect": {\n${modes.join(',\n')}\n  }`;
  });
  return `{\n${members.join(',\n')}\n}`;
}

function readJsonExample(fence: ExampleFence): SpecExample {
  let record: unknown;
  try {
    record = JSON.parse(fence.body.join('\n'));
  } catch (error) {
    throw malformed(fence, `the body is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(record)) throw malformed(fence, 'the body is not a JSON object');
  const unknownKeys = Object.keys(record).filter((key) => !RECORD_KEYS.includes(key));
  if (unknownKeys.length > 0) throw malformed(fence, `unknown keys: ${unknownKeys.join(', ')}`);
  const { id, spec, source, expect, semanticAst } = record;
  if (typeof id !== 'string' || id === '') throw malformed(fence, '`id` is a non-empty string');
  if (typeof source !== 'string') throw malformed(fence, '`source` is a string');
  // The record names its sections, and the fence stands in one: two statements of one fact, so they are compared.
  if (typeof spec !== 'string' || !spec.split(',').map((section) => section.trim()).includes(fence.section)) {
    throw malformed(fence, `\`spec\` names the section the example stands in, found ${JSON.stringify(spec)}`);
  }
  if (!isRecord(expect)) throw malformed(fence, '`expect` holds `normal` and `strict`');
  return {
    id,
    section: fence.section,
    firstLine: fence.firstLine,
    lastLine: fence.lastLine,
    source,
    expect: { normal: readMode(fence, 'normal', expect.normal), strict: readMode(fence, 'strict', expect.strict) },
    ...(semanticAst === undefined ? {} : { semanticAst }),
  };
}

function readMode(fence: ExampleFence, mode: string, value: unknown): ModeExpectation {
  if (!isRecord(value) || typeof value.valid !== 'boolean') throw malformed(fence, `\`expect.${mode}.valid\` is a boolean`);
  const diagnostics = value.diagnostics === undefined ? undefined : readDiagnostics(fence, mode, value.diagnostics);
  if (value.valid) {
    if (typeof value.canonical !== 'string') throw malformed(fence, `\`expect.${mode}.canonical\` states the bytes of a valid source`);
    return { valid: true, canonical: value.canonical, ...(diagnostics === undefined ? {} : { diagnostics }) };
  }
  if (diagnostics === undefined) throw malformed(fence, `\`expect.${mode}.diagnostics\` states why the source is invalid`);
  return { valid: false, diagnostics };
}

function readDiagnostics(fence: ExampleFence, mode: string, value: unknown): DiagnosticKind[] {
  if (!Array.isArray(value)) throw malformed(fence, `\`expect.${mode}.diagnostics\` is a list`);
  return value.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.category !== 'string' || typeof entry.severity !== 'string') {
      throw malformed(fence, `a diagnostic of \`expect.${mode}\` has a category and a severity`);
    }
    return { category: entry.category, severity: entry.severity };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
