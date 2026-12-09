import { isUtf8 } from 'node:buffer';

import type { Diagnostic } from '../../src/diagnostics.ts';

export type DiagnosticKind = Pick<Diagnostic, 'category' | 'severity'>;
export type Expectation<Stated = DiagnosticKind> =
  | { valid: true; canonical: string; diagnostics?: readonly Stated[] }
  | { valid: false; canonical?: never; diagnostics?: readonly Stated[] };

export interface SpecExample {
  id: string;
  input: string | readonly number[];
  expect: { normal: Expectation; strict: Expectation };
  firstLine: number;
  lastLine: number;
}

const opener = /^(`{3,})markanto-example$/u;
const written = ', written:';

export function extractExamples(specification: string, validId: (id: string) => boolean): SpecExample[] {
  const lines = specification.split('\n');
  const examples = new Map<string, SpecExample>();
  for (let index = 0; index < lines.length; index += 1) {
    const match = opener.exec(lines[index]!);
    if (!match) continue;
    const firstLine = index + 1;
    const fence = match[1]!;
    for (index += 1; index < lines.length && lines[index] !== fence; index += 1) {
      if (opener.test(lines[index]!)) throw new Error(`example opener on line ${index + 1} inside example on line ${firstLine}`);
    }
    if (index === lines.length) throw new Error(`unclosed example fence on line ${firstLine}: expected ${fence}`);
    const lastLine = index + 1;
    const body = lines.slice(firstLine, index);
    const id = body[0] ?? '';
    const place = `${id} (lines ${firstLine}-${lastLine})`;
    const earlier = examples.get(id);
    if (earlier) throw new Error(`${place}: duplicate example id, first used on line ${earlier.firstLine}`);
    try {
      if (!validId(id)) throw new Error('invalid example id');
      const dot = body.indexOf('.', 1);
      if (dot < 0 || body.indexOf('.', dot + 1) >= 0) throw new Error('expected exactly one dot separator');
      const input = readLines(body.slice(1, dot));
      const expect = readOutcome(body[dot + 1] ?? '', input, body.slice(dot + 2));
      examples.set(id, { id, firstLine, lastLine, input, expect });
    } catch (error) {
      throw new Error(`${place}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return [...examples.values()];
}

function readLines(lines: readonly string[]): SpecExample['input'] {
  const chunks = lines.map(line => {
    if (!line.startsWith('⟨')) return Buffer.from(line.replaceAll('→', '\t') + '\n');
    if (!/^⟨[0-9A-F]{2}(?: [0-9A-F]{2})*⟩$/u.test(line)) throw new Error(`invalid byte line ${line}`);
    return Buffer.from(line.slice(1, -1).replaceAll(' ', ''), 'hex');
  });
  const bytes = Buffer.concat(chunks);
  return isUtf8(bytes) ? bytes.toString('utf8') : Array.from(bytes);
}

function readOutcome(line: string, input: SpecExample['input'], following: string[]): SpecExample['expect'] {
  const normalOnly = line.endsWith(written);
  if (normalOnly !== (following.length > 0)) throw new Error('only a written outcome takes one or more output lines');
  if (line === 'syntax error' || line === 'semantic error') {
    const category = line === 'syntax error' ? 'syntax' : 'semantic';
    const rejected: Expectation = { valid: false, diagnostics: [{ category, severity: 'error' }] };
    return { normal: rejected, strict: rejected };
  }
  const outcome = normalOnly ? line.slice(0, -written.length) : line;
  const name = normalOnly ? 'normal mode only' : 'canonical';
  const diagnostics: DiagnosticKind[] = [];
  if (outcome === name + ' with advisory warning') diagnostics.push({ category: 'advisory', severity: 'warning' });
  else if (outcome !== name) throw new Error(`unknown outcome ${line}`);
  const canonical = normalOnly ? readLines(following) : input;
  if (typeof canonical !== 'string') throw new Error('canonical output must be UTF-8');
  const normal: Expectation = { valid: true, canonical, diagnostics };
  return { normal, strict: normalOnly ? { valid: false } : { valid: true, canonical } };
}
