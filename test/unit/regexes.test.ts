// Every regular expression of src/ is RE2-compatible (AGENTS.md), so that a port to Rust or Go can take it over: no
// lookahead or lookbehind, no backreference, and no count above RE2's limit of 1000. The literals come from
// TypeScript's parser; the expressions built with `new RegExp` are caught while the reader loads and reads one source.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import ts from 'typescript';

const sourceDirectory = join(import.meta.dirname, '../../src');

/** What RE2 does not have in a pattern that JavaScript accepts, or undefined. */
function beyondRe2(pattern: string): string | undefined {
  // An escaped backslash or a character class can hold the characters of a construct without being one.
  const bare = pattern.replace(/\\\\/g, '').replace(/\[(?:\\.|[^\\\]])*\]/g, '[]');
  if (/\(\?<?[=!]/.test(bare)) return 'a lookahead or lookbehind';
  if (/\\(?:[1-9]|k<)/.test(bare)) return 'a backreference';
  for (const [count, least, most] of bare.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) {
    if (Number(least) > 1000 || Number(most ?? 0) > 1000) return `the count ${count}`;
  }
  return undefined;
}

/** The regex literals of the files of src/, and the places that build one. */
function readSources(): { literals: { place: string; pattern: string }[]; builders: string[] } {
  const literals: { place: string; pattern: string }[] = [];
  const builders: string[] = [];
  for (const file of globSync('**/*.ts', { cwd: sourceDirectory })) {
    const source = ts.createSourceFile(file, readFileSync(join(sourceDirectory, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const place = `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      if (ts.isRegularExpressionLiteral(node)) {
        literals.push({ place, pattern: node.text.slice(1, node.text.lastIndexOf('/')) });
      } else if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && node.expression.getText() === 'RegExp') {
        builders.push(place);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { literals, builders };
}

/** The patterns that the reader builds while it loads and reads one source. */
async function builtPatterns(): Promise<string[]> {
  const patterns: string[] = [];
  const Original = globalThis.RegExp;
  globalThis.RegExp = new Proxy(Original, {
    construct(target, args: [string, string?]) {
      const built = new target(...args);
      patterns.push(built.source);
      return built;
    },
  });
  try {
    const { parse } = await import('../../src/index.ts');
    assert.equal(parse('a\n').status, 'ok');
  } finally {
    globalThis.RegExp = Original;
  }
  return patterns;
}

test('the check knows what RE2 does not have', () => {
  for (const pattern of ['a(?=b)', 'a(?!b)', '(?<=a)b', '(?<!a)b', '(a)\\1', '(?<n>a)\\k<n>', 'a{1001}', 'a{2,1001}']) {
    assert.notEqual(beyondRe2(pattern), undefined, pattern);
  }
  for (const pattern of ['(?:a|b)', '(?<n>a)', '\\\\1', '[(?=]', '[\\](?=]', 'a{1,1000}', 'a{2,}']) {
    assert.equal(beyondRe2(pattern), undefined, pattern);
  }
});

test('every regular expression of src/ is RE2-compatible', async () => {
  const { literals, builders } = readSources();
  const built = await builtPatterns();
  assert.ok(literals.length > 0);
  // One reading runs every place that builds an expression once; a place it does not run would go unchecked.
  assert.equal(built.length, builders.length, `built ${built.length} expressions at ${builders.join(', ')}`);
  const all = [...literals, ...built.map((pattern) => ({ place: 'built with new RegExp', pattern }))];
  assert.deepEqual(all.flatMap(({ place, pattern }) => {
    const problem = beyondRe2(pattern);
    return problem === undefined ? [] : [`${place}: /${pattern}/ holds ${problem}`];
  }), []);
});
