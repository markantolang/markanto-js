import assert from 'node:assert/strict';

import { parse, walkBlockScopes, type AnnotatableNode } from '../../src/index.ts';
import { numberedHeading } from './spec-sections.ts';

const procedures = new Set(['3.17', '4.7', '7.3', '10.4', '10.5.1', '10.8', '11.7', '12.3.1', '12.3.2', '13.2a', '15.1']);
const grammars = new Set(['2.7.3', '3.3', '4.1', '4.7', '10.9', '15.2', '15.3', '15.4']);
const tables = new Set(['3.16', '4.6', '7.8', '9.8', '9.13', '9.18.5', '10.12', '12.3.1', '12.3.2']);

/** Read the wording from source, including punctuation and escapes inside code spans. */
export function specificationRules(draft: string): Set<string> {
  const parsed = parse(draft);
  assert.equal(parsed.status, 'ok', JSON.stringify(parsed.diagnostics));
  const { annotations } = parsed;
  assert.equal(annotations.offsetUnit, 'utf16-code-unit');
  const source = draft.replace(/^\uFEFF/u, '');
  const rules = new Set<string>();
  const openings = new Set<string>();
  let section = '';

  function wording(node: AnnotatableNode): string {
    const range = annotations.forNode(node)?.range;
    assert.ok(range, 'missing source range for specification rule');
    return source.slice(range.start.offset, range.end.offset);
  }

  function add(name: string): void {
    const id = section + '/' + name;
    assert.ok(!rules.has(id), 'duplicate rule ' + id);
    rules.add(id);
  }

  function numbered(group: string, ordinal: number, words: string): void {
    const opening = words.match(/[A-Za-z0-9]+/gu)?.slice(0, 4).join('-').toLowerCase();
    assert.ok(opening, `${section}/${group}-${ordinal}: empty rule opening`);
    const key = `${section}/${group}/${opening}`;
    assert.ok(!openings.has(key), 'duplicate rule opening ' + key);
    openings.add(key);
    add(`${group}-${ordinal}/${opening}`);
  }

  walkBlockScopes(parsed.document, (block, scope) => {
    if (block.type === 'heading' && scope.owner === 'document') section = numberedHeading(wording(block))?.[1] ?? '';
    if (block.type === 'list' && block.kind === 'ordered' && procedures.has(section) &&
        scope.owner === (section === '11.7' ? 'listItem' : 'document')) {
      let next = block.start ?? 1;
      for (const item of block.items) {
        const ordinal = item.value ?? next;
        assert.ok(ordinal >= next, `section ${section}: procedure step ${ordinal} is out of order`);
        numbered('step', ordinal, wording(item.children[0]));
        next = ordinal + 1;
      }
    }
    if (scope.owner !== 'document') return;
    if (block.type === 'codeBlock' && block.lang === 'ebnf' && grammars.has(section)) {
      for (const line of block.value.split('\n')) {
        if (line === '' || /^\(\*.*\*\)$/u.test(line)) continue;
        const production = /^([A-Za-z][A-Za-z0-9_-]*)\s*=/u.exec(line);
        assert.ok(production, `section ${section}: expected EBNF production in ${line}`);
        add(production[1]!);
      }
    }
    if (block.type === 'table' && tables.has(section)) {
      const header = wording(block.head.cells[0]!).split(/\s/u, 1)[0]!.toLowerCase();
      if (section === '7.8' && header !== 'surface') return;
      assert.ok(header, `section ${section}: empty rule table header`);
      for (const [index, row] of block.body.entries()) numbered(header, index + 1, wording(row.cells[0]!));
    }
  });
  return rules;
}
