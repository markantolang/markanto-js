import assert from 'node:assert/strict';

import { numberedHeading } from './spec-sections.ts';

// Keys identify physical forms in the canonical draft. A second form with the
// same key needs its own entry. An exclusion states why it has no Core case.
const rules = true;
type Policy = true | string | ((text: string, known: ReadonlySet<string>) => boolean);

function productionsAbsentFrom(section: string) {
  return (name: string, known: ReadonlySet<string>) => !known.has(section + '/' + name);
}

// A retired error points to the surviving decision.
const activeErrors = (description: string) => !description.startsWith('*(removed — ');

const classification: Readonly<Record<string, Policy>> = {
  'Changes from 0.3.1/list': 'Release history.',
  'Reserved wrapper tags/table Tag': 'Catalogue of wrapper meanings.',
  '1.2/table Baseline construct': 'Comparison with Markdown.',
  '1.4/ebnf': 'Example of EBNF notation.',
  '1.5/list': 'Fields of a published example.',
  '2.6/table Category': 'Structural taxonomy.',
  '2.7.3/ebnf': rules,
  '3.3/table Depth': 'Examples of quote-unit repetition.',
  '3.3/ebnf': rules,
  '3.15.1/list': 'Fields measured on each quote line.',
  '3.16/table No.': rules,
  '3.17/list': 'Joint attribution conditions and their fallback, independent of check order.',
  '4.1/ebnf': rules,
  '4.6/table Context': rules,
  '4.7/ebnf': rules,
  '4.7/list': rules,
  '7.2/list': 'Laws applying independently to accepted input.',
  '7.3/list': 'Overview of processing stages. Each stage is decided in its own section.',
  '7.3.1/table Scope or phase': 'Collision index pointing to deciding sections.',
  '7.7/list': 'Layers of parser data.',
  '7.8/table Category': 'Diagnostic vocabulary.',
  '7.8/table Severity': 'Diagnostic vocabulary.',
  '7.8/table Surface': rules,
  '9.4/table Indentation': 'Examples of the indentation formula.',
  '9.8/table After `1. A` and `   - B`': 'Examples of the item-base rule.',
  '9.12/list': 'Fields measured on each list line.',
  '9.13/table No.': rules,
  '9.18.5/table No.': rules,
  '10.2/table Syntax': 'Token catalogue.',
  '10.3/list': 'Conjunctive opener conditions.',
  '10.3/list (2)': 'Conjunctive closer conditions.',
  '10.4/list': rules,
  '10.5.1/list': rules,
  '10.8/list': rules,
  '10.9/ebnf': rules,
  '10.12/table No.': activeErrors,
  '11.7/indented 2 list': rules,
  '12.3.1/list': rules,
  '12.3.1/table Colons on the marker': rules,
  '12.3.2/list': rules,
  '12.3.2/table Carrier': rules,
  '13.2a/list': rules,
  '13.4/table (empty header)': 'Comparison of autolinks and direct links.',
  '15.1/list': rules,
  '15.2/ebnf': productionsAbsentFrom('2.7.3'),
  '15.3/ebnf': productionsAbsentFrom('4.1'),
  '15.4/ebnf': productionsAbsentFrom('4.7'),
  '16.2/list': 'CommonMark import pipeline, outside the Core input domain.',
  '16.3/table CommonMark/GFM input': 'Transforms of CommonMark inputs in the importer.',
  '16.4/table Category': 'Import diagnostic vocabulary.',
};

interface Form {
  kind: 'list' | 'table' | 'ebnf';
  line: number;
  members: number[];
}

const step = /^(\d+)[.)] (.*)$/u;
const fence = /^(`{3,})([^`\s]*)$/u;

/** Cut physical table fields before reading any inline syntax. */
function tableCells(line: string): string[] {
  const cells: string[] = [];
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') {
      if (i > 0) cells.push(line.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (start && start < line.length) cells.push(line.slice(start).trim());
  return cells;
}

function tableSeparator(line: string): string[] | undefined {
  const cells = tableCells(line);
  return cells.length && cells.every(cell => /^:?-+:?$/u.test(cell)) ? cells : undefined;
}

export function readSpecRules(draft: string) {
  const lines = draft.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  const forms: Form[] = [];
  const identifiers = new Set<string>();
  const openings = new Set<string>();
  const occurrences = new Map<string, number>();
  let section = 'preamble';

  function classify(kind: Form['kind'], index: number, prefix: string, header = '') {
    const placement = prefix.includes('>') ? 'quoted ' : prefix ? `indented ${prefix.length} ` : '';
    const key = `${section}/${placement}${kind}${header}`;
    const count = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, count);
    const name = count === 1 ? key : `${key} (${count})`;
    const policy = classification[name];
    assert.ok(policy, `line ${index + 1}: unclassified ${name}`);
    const form: Form = { kind, line: index + 1, members: [] };
    forms.push(form);
    const includes = (text: string) => policy === rules || (typeof policy === 'function' && policy(text, identifiers));
    return { includes, form };
  }

  function add(name: string) {
    const id = section + '/' + name;
    assert.ok(!identifiers.has(id), 'duplicate rule ' + id);
    identifiers.add(id);
  }

  function numbered(group: string, ordinal: number, wording: string) {
    const opening = wording.match(/[A-Za-z0-9]+/gu)?.slice(0, 4).join('-').toLowerCase();
    assert.ok(opening, `${section}/${group}-${ordinal}: empty rule opening`);
    const key = `${section}/${group}/${opening}`;
    assert.ok(!openings.has(key), 'duplicate rule opening ' + key);
    openings.add(key);
    add(`${group}-${ordinal}/${opening}`);
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const prefix = /^[ >]*/u.exec(raw)![0];
    const line = raw.slice(prefix.length);
    if (!prefix && /^#{1,6} /u.test(line)) {
      section = numberedHeading(line)?.[1] ?? line.slice(line.indexOf(' ') + 1);
      continue;
    }
    const opener = fence.exec(line);
    if (opener) {
      const grammar = opener[2] === 'ebnf' ? classify('ebnf', i, prefix) : undefined;
      const first = i + 1;
      for (i++; i < lines.length && lines[i] !== prefix + opener[1]; i++) {
        if (!grammar) continue;
        const body = lines[i]!.slice(prefix.length);
        if (!body || /^\(\*.*\*\)$/u.test(body)) continue;
        const production = /^([A-Za-z][A-Za-z0-9_-]*)\s*=/u.exec(body);
        assert.ok(production, `line ${i + 1}: expected EBNF production`);
        const name = production[1]!;
        if (grammar.includes(name)) add(name);
      }
      assert.ok(i < lines.length, `line ${first}: unclosed fence`);
      continue;
    }
    let item = step.exec(line);
    if (item) {
      const { includes, form } = classify('list', i, prefix);
      let previous = -1;
      while (item) {
        const ordinal = Number(item[1]);
        form.members.push(i + 1);
        let wording = item[2]!;
        // Continuation prose can supply the fourth word. Leave nested forms
        // for classification at their own indentation or quote prefix.
        while (lines[i + 1]?.startsWith(prefix + '  ')) {
          const continuation = lines[i + 1]!.trimStart();
          if (step.test(continuation) || fence.test(continuation) || continuation.startsWith('>') ||
            (continuation.includes('|') && tableSeparator((lines[i + 2] ?? '').trimStart()))) break;
          wording += ' ' + continuation;
          i++;
        }
        if (includes(wording)) {
          assert.ok(ordinal > previous, `section ${section}: procedure step ${ordinal} is out of order`);
          numbered('step', ordinal, wording);
        }
        previous = ordinal;
        const next = lines[i + 1];
        item = next?.startsWith(prefix) ? step.exec(next.slice(prefix.length)) : null;
        if (item) i++;
      }
      continue;
    }
    const next = lines[i + 1];
    if (!next?.startsWith(prefix) || !line.includes('|')) continue;
    const separator = tableSeparator(next.slice(prefix.length));
    if (!separator) continue;
    const header = tableCells(line);
    assert.equal(header.length, separator.length, `line ${i + 1}: rule inventory table width`);
    const { includes, form } = classify('table', i, prefix, ' ' + (header[0] || '(empty header)'));
    const group = header[0]!.split(/\s/u, 1)[0]!.toLowerCase();
    i++;
    while (lines[i + 1]?.startsWith(prefix)) {
      const cells = tableCells(lines[i + 1]!.slice(prefix.length));
      if (!cells.length) break;
      assert.equal(cells.length, header.length, `line ${i + 2}: table row width`);
      i++;
      form.members.push(i + 1);
      const label = cells[0]!;
      const wording = /^\d+(?:\.\d+)*$/u.test(label) ? cells[header.indexOf('Description')] : label;
      if (!includes(wording ?? '')) continue;
      assert.ok(wording, `line ${i + 1}: missing rule description`);
      numbered(group, form.members.length, wording);
    }
  }
  return { rules: identifiers, forms };
}
