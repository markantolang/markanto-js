import { isUtf8 } from 'node:buffer';

import { format, parse, walkBlockScopes } from '../../src/index.ts';
import type { CodeBlock, Diagnostic, Document, Heading } from '../../src/index.ts';

export type DiagnosticKind = Pick<Diagnostic, 'category' | 'severity'>;
export type Expectation =
  | { valid: true; canonical: string; diagnostics?: readonly DiagnosticKind[] }
  | { valid: false; diagnostics: readonly DiagnosticKind[] };

export interface Fixture {
  id: string;
  spec: string;
  source: string | readonly number[];
  expect: { normal: Expectation; strict: Expectation };
  semanticAst?: Document;
}

export interface SpecExample extends Pick<Fixture, 'id' | 'source' | 'expect'> {
  section: string;
  firstLine: number;
  lastLine: number;
}

const marker = 'markanto-example';
const noncanonical: DiagnosticKind = { category: 'noncanonical', severity: 'error' };
const written = ', written:';

export function extractExamples(specification: string): SpecExample[] {
  const result = parse(specification);
  if (result.status !== 'ok') throw new Error(`specification: ${result.status}: ${JSON.stringify(result.diagnostics)}`);
  const blocks: { block: Heading | CodeBlock; firstLine: number; lastLine: number }[] = [];
  walkBlockScopes(result.document, block => {
    if (block.type !== 'heading' && !(block.type === 'codeBlock' && block.lang === marker)) return;
    const range = result.annotations.forNode(block)?.range;
    if (!range) throw new Error(`missing source range for ${block.type}`);
    // A separate block-id line, when present, belongs to the annotation but follows the closing fence.
    const postfixLines = block.type === 'codeBlock' && block.id !== undefined ? 1 : 0;
    blocks.push({ block, firstLine: range.start.line, lastLine: range.end.line - postfixLines });
  });

  // The placement walk visits every scope. Source order associates even nested fences with their heading.
  const examples = new Map<string, SpecExample>();
  let section = 'preamble';
  for (const { block, firstLine, lastLine } of blocks.sort((a, b) => a.firstLine - b.firstLine)) {
    if (block.type === 'heading') {
      const first = block.children[0];
      const title = first.type === 'text' ? first.value : '';
      section = /^(\d+(?:\.\d+)*[a-z]?)\.?\s/u.exec(title)?.[1] ?? `heading on line ${firstLine}`;
      continue;
    }
    const body = block.value.split('\n');
    const id = body[0]!;
    const place = `${id} (section ${section}, lines ${firstLine}-${lastLine})`;
    const earlier = examples.get(id);
    if (earlier) {
      throw new Error(`${place}, both modes: expected a unique id, actual duplicate of section ${earlier.section}, lines ${earlier.firstLine}-${earlier.lastLine}`);
    }
    try {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(id)) throw new Error('invalid example id');
      const dot = body.indexOf('.', 1);
      if (dot < 0 || body.indexOf('.', dot + 1) >= 0) throw new Error('expected exactly one dot separator');
      const source = readLines(body.slice(1, dot));
      const expect = readOutcome(body[dot + 1] ?? '', source, body.slice(dot + 2));
      examples.set(id, { id, section, firstLine, lastLine, source, expect });
    } catch (error) {
      throw new Error(`${place}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return [...examples.values()];
}

function readLines(lines: readonly string[]): Fixture['source'] {
  const chunks = lines.map(line => {
    if (!line.startsWith('⟨')) return Buffer.from(line.replaceAll('→', '\t') + '\n');
    if (!/^⟨[0-9A-F]{2}(?: [0-9A-F]{2})*⟩$/u.test(line)) throw new Error(`invalid byte line ${line}`);
    return Buffer.from(line.slice(1, -1).replaceAll(' ', ''), 'hex');
  });
  const bytes = Buffer.concat(chunks);
  return isUtf8(bytes) ? bytes.toString('utf8') : Array.from(bytes);
}

function readOutcome(line: string, source: Fixture['source'], following: string[]): Fixture['expect'] {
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
  return { normal, strict: normalOnly ? { valid: false, diagnostics: [noncanonical] } : normal };
}

function byteLine(bytes: Buffer): string {
  return `⟨${Array.from(bytes, byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(' ')}⟩`;
}

function writeLines(source: Fixture['source']): string[] {
  if (typeof source !== 'string') return [byteLine(Buffer.from(source))];
  const lines = source.split('\n');
  const last = lines.pop()!;
  const result = lines.map(line => {
    if (line === '.' || line.startsWith('⟨') || line.endsWith(' ') || /[→\uFEFF\u0000-\u0008\u000B-\u001F\u007F-\u009F]/u.test(line)) {
      return byteLine(Buffer.from(line + '\n'));
    }
    return line.replaceAll('\t', '→');
  });
  if (last !== '') result.push(byteLine(Buffer.from(last)));
  return result;
}

/** A lone UTF-16 surrogate has no UTF-8 spelling. Every other corpus record must round-trip in the test. */
export function writeExample(fixture: Fixture): string | undefined {
  const { id, source, expect: { normal, strict } } = fixture;
  if (typeof source === 'string' && Buffer.from(source).toString('utf8') !== source) return undefined;
  const body = [id, ...writeLines(source), '.'];
  if (normal.valid) {
    const warnings = (normal.diagnostics ?? []).map(d => `${d.category} ${d.severity}`).join(', ');
    const clause = warnings ? ` with ${warnings}` : '';
    if (strict.valid) body.push(`canonical${clause}`);
    else {
      body.push(`normal mode only${clause}${written}`);
      for (const line of writeLines(normal.canonical)) body.push(line);
    }
  } else {
    body.push(normal.diagnostics.map(d => `${d.category} ${d.severity}`).join(', '));
  }
  const fence = format({ type: 'document', footnotes: [], children: [{ type: 'codeBlock', lang: marker, value: body.join('\n') }] });
  if (fence.status !== 'ok') throw new Error(`${id}: cannot format example fence: ${JSON.stringify(fence.diagnostics)}`);
  return fence.source;
}
