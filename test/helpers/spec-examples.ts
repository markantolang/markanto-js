import { isUtf8 } from 'node:buffer';

import type { Diagnostic } from '../../src/diagnostics.ts';

export type DiagnosticKind = Pick<Diagnostic, 'category' | 'severity'>;
type Expectation =
  | { valid: true; canonical: string; diagnostics?: readonly DiagnosticKind[] }
  | { valid: false; diagnostics?: readonly DiagnosticKind[] };

export interface SpecExample {
  id: string;
  source: string | readonly number[];
  expect: { normal: Expectation; strict: Expectation };
  body: string;
  firstLine: number;
  lastLine: number;
}

const opener = /^(`{3,})markanto-example$/u;
const written = ', written:';

export function extractExamples(specification: string): SpecExample[] {
  const lines = specification.split(/\r?\n/u);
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
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(id)) throw new Error('invalid example id');
      const dot = body.indexOf('.', 1);
      if (dot < 0 || body.indexOf('.', dot + 1) >= 0) throw new Error('expected exactly one dot separator');
      const source = readLines(body.slice(1, dot));
      const expect = readOutcome(body[dot + 1] ?? '', source, body.slice(dot + 2));
      examples.set(id, { id, firstLine, lastLine, body: body.join('\n'), source, expect });
    } catch (error) {
      throw new Error(`${place}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return [...examples.values()];
}

function readLines(lines: readonly string[]): SpecExample['source'] {
  const chunks = lines.map(line => {
    if (!line.startsWith('⟨')) return Buffer.from(line.replaceAll('→', '\t') + '\n');
    if (!/^⟨[0-9A-F]{2}(?: [0-9A-F]{2})*⟩$/u.test(line)) throw new Error(`invalid byte line ${line}`);
    return Buffer.from(line.slice(1, -1).replaceAll(' ', ''), 'hex');
  });
  const bytes = Buffer.concat(chunks);
  return isUtf8(bytes) ? bytes.toString('utf8') : Array.from(bytes);
}

function readOutcome(line: string, source: SpecExample['source'], following: string[]): SpecExample['expect'] {
  const normalOnly = line.endsWith(written);
  if (normalOnly !== (following.length > 0)) throw new Error('only a written outcome takes one or more output lines');
  if (line === 'syntax error' || line === 'semantic error') {
    const category = line === 'syntax error' ? 'syntax' : 'semantic';
    const rejected: Expectation = { valid: false, diagnostics: [{ category, severity: 'error' }] };
    return { normal: rejected, strict: rejected };
  }
  const outcome = normalOnly ? line.slice(0, -written.length) : line;
  const [name, warnings, extra] = outcome.split(' with ');
  if (name !== (normalOnly ? 'normal mode only' : 'canonical') || extra !== undefined) throw new Error(`unknown outcome ${line}`);
  const diagnostics = (warnings?.split(', ') ?? []).map((pair): DiagnosticKind => {
    const match = /^(advisory|syntax|semantic|resource|noncanonical) warning$/u.exec(pair);
    if (!match) throw new Error(`unknown warning ${pair}`);
    return { category: match[1] as DiagnosticKind['category'], severity: 'warning' };
  });
  const canonical = normalOnly ? readLines(following) : source;
  if (typeof canonical !== 'string') throw new Error('canonical output must be UTF-8');
  const normal: Expectation = { valid: true, canonical, diagnostics };
  return { normal, strict: normalOnly ? { valid: false } : { valid: true, canonical } };
}
