// The coverage gate: every line and every function of src/ runs in the tests, except the files kept for later builds.
//
//   node scripts/check-coverage.mjs <lcov.info>
//
// It reads the lcov report of `bun test --coverage --coverage-reporter=lcov`. Every file of src/ is a `.ts` file,
// which tsconfig.json type-checks and the build compiles. A source file that no test loads is missing from the report
// and fails the gate, like a line or a function that never runs, unless it holds only types: TypeScript emits no code
// for it, so it has nothing to run, and the report leaves it out. A line that the report lists as never run fails on
// its own, whatever totals the record gives.
//
// tsconfig.json leaves the files kept for later builds out of the type check and the build; the files of src/ among
// them are exactly those of `laterBuilds` below, each with the build that takes it back, and the gate leaves them out.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

/** The files of src/ kept for later builds, each with the build that takes it back. */
export const laterBuilds = new Map([
  ['src/cli.ts', 'the writer build: the CLI formats and adopts'],
  ['src/validator/adopt.ts', 'the writer build: adoption writes canonical text'],
  ['src/writer/entities.ts', 'the writer build: the entities serve the writer\'s escapes'],
]);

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

/** The lcov records by source path: the lines found and hit, the lines never run, the functions found and hit. */
function readLcov(root, text) {
  const records = new Map();
  let current;
  for (const [index, line] of text.split('\n').entries()) {
    const [key, value = ''] = line.split(/:(.*)/su);
    if (key === 'SF') {
      current = { lines: 0, linesHit: 0, uncovered: [], functions: 0, functionsHit: 0, uncoveredFunctions: [] };
      records.set(relative(root, join(root, value)).split(sep).join('/'), current);
      continue;
    }
    if (key === 'end_of_record') {
      current = undefined;
      continue;
    }
    if (!['DA', 'LF', 'LH', 'FN', 'FNDA', 'FNF', 'FNH', 'BRDA', 'BRF', 'BRH'].includes(key)) continue;
    if (current === undefined) throw new Error(`lcov line ${index + 1}: ${key} outside a record`);
    if (key === 'DA') {
      const [number, count] = value.split(',');
      if (Number(count) === 0) current.uncovered.push(Number(number));
    } else if (key === 'FNDA') {
      const [count, name] = value.split(/,(.*)/su);
      if (Number(count) === 0) current.uncoveredFunctions.push(name);
    } else if (key === 'LF') current.lines = Number(value);
    else if (key === 'LH') current.linesHit = Number(value);
    else if (key === 'FNF') current.functions = Number(value);
    else if (key === 'FNH') current.functionsHit = Number(value);
  }
  return records;
}

/** Whether TypeScript emits no code for the file, only the `export {}` that keeps it a module. */
function holdsOnlyTypes(root, path) {
  const { outputText } = ts.transpileModule(readFileSync(join(root, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: true, removeComments: true },
  });
  return outputText.trim() === 'export {};';
}

/** What never runs: the count from the totals when they show it, and the lines or functions the report lists. */
function neverRun(kind, listed, found, hit) {
  const counted = found > hit ? `${found - hit} of ${found} ${kind}` : kind;
  return `${counted} never run${listed.length > 0 ? `: ${listed.join(', ')}` : ''}`;
}

/**
 * The gate's failures for the repository at `root` and the lcov report `lcov`, with a summary for when there are
 * none. `kept` holds the files kept for later builds.
 */
export function coverageFailures(root, lcov, kept = laterBuilds) {
  const failures = [];
  const tsconfig = parseJsonc(readFileSync(join(root, 'tsconfig.json'), 'utf8'));
  const excluded = new Set((tsconfig.exclude ?? []).filter((path) => path.startsWith('src/')));
  for (const path of excluded) {
    if (!kept.has(path)) failures.push(`tsconfig.json leaves out ${path}, which the coverage gate keeps for no later build`);
  }
  for (const [path, build] of kept) {
    if (!excluded.has(path)) failures.push(`${path}, kept for ${build}, is not in tsconfig.json's exclude list`);
    if (!existsSync(join(root, path))) failures.push(`${path}, kept for ${build}, does not exist`);
  }

  const files = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
  const records = readLcov(root, lcov);
  let checked = 0;
  let typeOnly = 0;
  for (const path of files) {
    if (kept.has(path)) continue;
    if (!path.endsWith('.ts')) {
      failures.push(`${path}: not a .ts file, which tsconfig.json type-checks, the build compiles and this gate reads`);
      continue;
    }
    const record = records.get(path);
    if (record === undefined) {
      if (holdsOnlyTypes(root, path)) typeOnly += 1;
      else failures.push(`${path}: no test loads it`);
      continue;
    }
    checked += 1;
    if (record.uncovered.length > 0 || record.linesHit < record.lines) {
      failures.push(`${path}: ${neverRun('lines', record.uncovered, record.lines, record.linesHit)}`);
    }
    if (record.uncoveredFunctions.length > 0 || record.functionsHit < record.functions) {
      failures.push(`${path}: ${neverRun('functions', record.uncoveredFunctions, record.functions, record.functionsHit)}`);
    }
  }
  const summary = `every line and function of ${checked} files in src/ runs in the tests (${typeOnly} more hold only ` +
    `types); the ${kept.size} files kept for later builds wait for them`;
  return { failures, summary };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lcovPath = process.argv[2];
  if (lcovPath === undefined || process.argv.length !== 3) {
    console.error('usage: node scripts/check-coverage.mjs <lcov.info>');
    process.exit(2);
  }
  const { failures, summary } = coverageFailures(join(import.meta.dirname, '..'), readFileSync(lcovPath, 'utf8'));
  if (failures.length > 0) {
    console.error(`check-coverage: src/ is not fully covered\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`check-coverage: ${summary}`);
}
