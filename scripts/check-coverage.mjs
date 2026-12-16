// The coverage gate: every line and every function of src/ runs in the tests, except the files that tsconfig.json
// leaves out for later builds.
//
//   node scripts/check-coverage.mjs <lcov.info>
//
// It reads the lcov report of `bun test --coverage --coverage-reporter=lcov`. A source file that no test loads is
// missing from the report and fails the gate, like a line or a function that never runs, unless it holds only types:
// TypeScript emits no code for it, so it has nothing to run, and the report leaves it out.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import ts from 'typescript';

const root = join(import.meta.dirname, '..');
const lcovPath = process.argv[2];
if (lcovPath === undefined || process.argv.length !== 3) {
  console.error('usage: node scripts/check-coverage.mjs <lcov.info>');
  process.exit(2);
}

/** JSON with comments, as tsconfig.json is written: drop each comment outside a string, then parse. */
function parseJsonc(text) {
  let json = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      for (i += 1; text[i] !== '"'; i += 1) if (text[i] === '\\') i += 1;
      json += text.slice(start, i + 1);
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      json += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
      if (i === 0) throw new Error('tsconfig.json: a comment is not closed');
    } else {
      json += c;
    }
  }
  return JSON.parse(json);
}

const tsconfig = parseJsonc(readFileSync(join(root, 'tsconfig.json'), 'utf8'));
const excluded = new Set(tsconfig.exclude ?? []);
for (const entry of excluded) {
  if (/[*?{}[\]]/u.test(entry)) throw new Error(`tsconfig.json: the coverage gate reads file paths, not the pattern ${entry}`);
}

const sources = readdirSync(join(root, 'src'), { recursive: true })
  .map((name) => relative(root, join(root, 'src', name)).split(sep).join('/'))
  .filter((path) => path.endsWith('.ts') && !excluded.has(path))
  .sort();

/** lcov records by source path: the lines found and hit, the uncovered lines, and the functions found and hit. */
const records = new Map();
let current;
for (const line of readFileSync(lcovPath, 'utf8').split('\n')) {
  const [key, value = ''] = line.split(/:(.*)/su);
  if (key === 'SF') {
    const path = relative(root, join(root, value)).split(sep).join('/');
    current = { lines: 0, linesHit: 0, uncovered: [], functions: 0, functionsHit: 0 };
    records.set(path, current);
  } else if (key === 'DA') {
    const [number, count] = value.split(',');
    if (count === '0') current.uncovered.push(Number(number));
  } else if (key === 'LF') current.lines = Number(value);
  else if (key === 'LH') current.linesHit = Number(value);
  else if (key === 'FNF') current.functions = Number(value);
  else if (key === 'FNH') current.functionsHit = Number(value);
}

/** Whether TypeScript emits no code for the file, only the `export {}` that keeps it a module. */
function holdsOnlyTypes(path) {
  const { outputText } = ts.transpileModule(readFileSync(join(root, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: true, removeComments: true },
  });
  return outputText.trim() === 'export {};';
}

const failures = [];
let typeOnly = 0;
for (const path of sources) {
  const record = records.get(path);
  if (record === undefined) {
    if (holdsOnlyTypes(path)) typeOnly += 1;
    else failures.push(`${path}: no test loads it`);
    continue;
  }
  if (record.linesHit < record.lines) {
    failures.push(`${path}: ${record.lines - record.linesHit} of ${record.lines} lines never run: ${record.uncovered.join(', ')}`);
  }
  if (record.functionsHit < record.functions) {
    failures.push(`${path}: ${record.functions - record.functionsHit} of ${record.functions} functions never run`);
  }
}
if (failures.length > 0) {
  console.error(`check-coverage: src/ is not fully covered\n${failures.join('\n')}`);
  process.exit(1);
}
console.log(`check-coverage: every line and function of ${sources.length - typeOnly} files in src/ runs in the tests ` +
  `(${typeOnly} more hold only types); the ${[...excluded].filter((path) => path.startsWith('src/')).length} files of src/ in ` +
  "tsconfig.json's exclude list wait for later builds");
