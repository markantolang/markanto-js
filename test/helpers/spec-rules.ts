import { numberedHeading } from './spec-sections.ts';

// Keys identify physical forms in the canonical draft. A second form with the
// same key needs its own entry. An exclusion states why it has no Core case.
const includeAll = true;
type Policy = true | string | ((text: string, known: ReadonlySet<string>) => boolean);

function productionsAbsentFrom(section: string) {
  return (name: string, known: ReadonlySet<string>) => !known.has(section + '/' + name);
}

// A retired error points to the surviving decision.
const activeErrors = (description: string) => !description.startsWith('*(removed — ');

const classification: Readonly<Record<string, Policy>> = {
  '1.1/list': includeAll,
  '1.1.1/list': 'Rebuild acceptance uses external readers, the frozen corpus, work measurements and migration comparisons.',
  '1.2/table Exception': includeAll,
  '1.2/list': includeAll,
  '1.3/table Rule': includeAll,
  '1.3.1/list': includeAll,
  '1.4/ebnf': 'Example of EBNF notation.',
  '1.5/list': 'Fields of a published example.',
  '2.4/list': includeAll,
  '2.5/list': includeAll,
  '2.7.4/list': includeAll,
  '2.6/table Category': 'Structural taxonomy.',
  '2.7.3/ebnf': includeAll,
  '2.7.7/table Marker': includeAll,
  '2.7.7/list': includeAll,
  '2.7.7/list (2)': includeAll,
  '2.7.7/table Invariant': includeAll,
  '3.3/table Depth': 'Examples of quote-unit repetition.',
  '3.3/ebnf': includeAll,
  '3.15.1/list': 'Fields measured on each quote line.',
  '3.16/table No.': includeAll,
  '3.17/list': 'Joint attribution conditions and their fallback, independent of check order.',
  '4.1/ebnf': includeAll,
  '4.6/table Context': includeAll,
  '4.7/ebnf': includeAll,
  '4.7/list': includeAll,
  '7.2/list': 'Laws applying independently to accepted input.',
  '7.3/list': 'Overview of processing stages. Each stage is decided in its own section.',
  '7.3.1/table Scope or phase': 'Collision index pointing to deciding sections.',
  '7.7/list': 'Layers of parser data.',
  '7.8/table Category': 'Diagnostic vocabulary.',
  '7.8/table Severity': 'Diagnostic vocabulary.',
  '7.8/table Surface': includeAll,
  '7.9/table Term': includeAll,
  '7.9/table Rule': includeAll,
  '7.9/table Fault': includeAll,
  '9.4/table Indentation': 'Examples of the indentation formula.',
  '9.8/table After `1. A` and `   - B`': 'Examples of the item-base rule.',
  '9.12/list': 'Fields measured on each list line.',
  '9.13/table No.': includeAll,
  '9.18.5/table No.': includeAll,
  '10.2/table Syntax': 'Token catalogue.',
  '10.3/list': 'Conjunctive opener conditions.',
  '10.3/list (2)': 'Conjunctive closer conditions.',
  '10.4/list': includeAll,
  '10.5.1/list': includeAll,
  '10.8/list': includeAll,
  '10.9/ebnf': includeAll,
  '10.10/list': includeAll,
  '10.12/table No.': activeErrors,
  '11.7/indented 2 list': includeAll,
  '12.3.1/list': includeAll,
  '12.3.1/table Colons on the marker': includeAll,
  '12.3.2/list': includeAll,
  '12.3.2/table Carrier': includeAll,
  '13.2a/list': includeAll,
  '13.4/table (empty header)': 'Comparison of autolinks and direct links.',
  '15.1/list': includeAll,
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
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '\\') index += 1;
    else if (line[index] === '|') {
      if (index > 0) cells.push(line.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (start && start < line.length) cells.push(line.slice(start).trim());
  return cells;
}

function tableSeparator(line: string): string[] | undefined {
  const cells = tableCells(line);
  return cells.length && cells.every(cell => /^:?-+:?$/u.test(cell)) ? cells : undefined;
}

interface RuleReader {
  lines: string[];
  section: string;
  rules: Set<string>;
  openings: Set<string>;
  forms: Form[];
  occurrences: Map<string, number>;
  unmatched: Set<string>;
}

function classify(reader: RuleReader, kind: Form['kind'], index: number, prefix: string, header = '') {
  const placement = prefix.includes('>') ? 'quoted ' : prefix ? `indented ${prefix.length} ` : '';
  const key = `${reader.section}/${placement}${kind}${header}`;
  const count = (reader.occurrences.get(key) ?? 0) + 1;
  reader.occurrences.set(key, count);
  const name = count === 1 ? key : `${key} (${count})`;
  const policy = classification[name];
  if (policy === undefined || !reader.unmatched.delete(name)) throw new Error(`line ${index + 1}: unclassified ${name}`);

  const form: Form = { kind, line: index + 1, members: [] };
  reader.forms.push(form);
  return { form, policy };
}

function includesRule(policy: Policy, text: string, rules: ReadonlySet<string>): boolean {
  return policy === includeAll || (typeof policy === 'function' && policy(text, rules));
}

function addRule(reader: RuleReader, name: string): void {
  const id = reader.section + '/' + name;
  if (reader.rules.has(id)) throw new Error('duplicate rule ' + id);
  reader.rules.add(id);
}

function addNumberedRule(reader: RuleReader, group: string, ordinal: number, wording: string): void {
  const opening = wording.match(/[A-Za-z0-9]+/gu)?.slice(0, 4).join('-').toLowerCase();
  if (!opening) throw new Error(`${reader.section}/${group}-${ordinal}: empty rule opening`);
  const key = `${reader.section}/${group}/${opening}`;
  if (reader.openings.has(key)) throw new Error('duplicate rule opening ' + key);
  reader.openings.add(key);
  addRule(reader, `${group}-${ordinal}/${opening}`);
}

// Each form reader returns the index of its last physical line.
function readFence(reader: RuleReader, start: number, prefix: string, opener: RegExpExecArray): number {
  const grammar = opener[2] === 'ebnf' ? classify(reader, 'ebnf', start, prefix) : undefined;
  const closer = prefix + opener[1];
  for (let index = start + 1; index < reader.lines.length; index += 1) {
    const line = reader.lines[index]!;
    if (line === closer) return index;
    if (!grammar) continue;
    const body = line.slice(prefix.length);
    if (!body || /^\(\*.*\*\)$/u.test(body)) continue;
    const production = /^([A-Za-z][A-Za-z0-9_-]*)\s*=/u.exec(body);
    if (!production) throw new Error(`line ${index + 1}: expected EBNF production`);
    const name = production[1]!;
    if (includesRule(grammar.policy, name, reader.rules)) addRule(reader, name);
  }
  throw new Error(`line ${start + 1}: unclosed fence`);
}

// Continuation prose can supply the fourth word. Leave nested forms for their own reader.
function continuesStep(lines: string[], index: number, prefix: string): boolean {
  const line = lines[index];
  if (!line?.startsWith(prefix + '  ')) return false;
  const text = line.trimStart();
  if (step.test(text) || fence.test(text) || text.startsWith('>')) return false;
  return !(text.includes('|') && tableSeparator((lines[index + 1] ?? '').trimStart()));
}

function readList(reader: RuleReader, index: number, prefix: string, item: RegExpExecArray | null): number {
  const { policy, form } = classify(reader, 'list', index, prefix);
  let previous = -1;
  while (item) {
    const ordinal = Number(item[1]);
    form.members.push(index + 1);
    let wording = item[2]!;
    while (continuesStep(reader.lines, index + 1, prefix)) {
      index += 1;
      wording += ' ' + reader.lines[index]!.trimStart();
    }
    if (includesRule(policy, wording, reader.rules)) {
      if (ordinal <= previous) throw new Error(`section ${reader.section}: procedure step ${ordinal} is out of order`);
      addNumberedRule(reader, 'step', ordinal, wording);
    }
    previous = ordinal;
    const next = reader.lines[index + 1];
    item = next?.startsWith(prefix) ? step.exec(next.slice(prefix.length)) : null;
    if (item) index += 1;
  }
  return index;
}

function readTable(reader: RuleReader, index: number, prefix: string, line: string): number {
  const next = reader.lines[index + 1];
  if (!next?.startsWith(prefix)) return index;
  const separator = tableSeparator(next.slice(prefix.length));
  if (!separator) return index;
  const header = tableCells(line);
  if (header.length !== separator.length) throw new Error(`line ${index + 1}: rule inventory table width`);
  const { policy, form } = classify(reader, 'table', index, prefix, ' ' + (header[0] || '(empty header)'));
  const group = header[0]!.split(/\s/u, 1)[0]!.toLowerCase();
  // Numeric error tables name the wording column. Its heading distinguishes it from the example in any column order.
  const descriptionColumn = header.indexOf('Description');

  index += 1;
  while (reader.lines[index + 1]?.startsWith(prefix)) {
    const cells = tableCells(reader.lines[index + 1]!.slice(prefix.length));
    if (!cells.length) break;
    index += 1;
    if (cells.length !== header.length) throw new Error(`line ${index + 1}: table row width`);
    form.members.push(index + 1);
    if (typeof policy === 'string') continue;
    const label = cells[0]!;
    const wording = /^\d+(?:\.\d+)*$/u.test(label) ? cells[descriptionColumn] : label;
    if (!wording) throw new Error(`line ${index + 1}: missing rule description`);
    if (includesRule(policy, wording, reader.rules)) addNumberedRule(reader, group, form.members.length, wording);
  }
  return index;
}

export function readSpecRules(draft: string, expectedForms: readonly string[] = Object.keys(classification)) {
  const lines = draft.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  const reader: RuleReader = {
    lines, section: 'preamble', rules: new Set(), openings: new Set(), forms: [],
    occurrences: new Map(), unmatched: new Set(expectedForms),
  };
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]!;
    const prefix = /^[ >]*/u.exec(raw)![0];
    const line = raw.slice(prefix.length);
    if (!prefix && /^#{1,6} /u.test(line)) {
      reader.section = numberedHeading(line)?.[1] ?? line.slice(line.indexOf(' ') + 1);
      continue;
    }
    const opener = fence.exec(line);
    if (opener) {
      index = readFence(reader, index, prefix, opener);
      continue;
    }
    const item = step.exec(line);
    if (item) index = readList(reader, index, prefix, item);
    else if (line.includes('|')) index = readTable(reader, index, prefix, line);
  }
  for (const name of reader.unmatched) throw new Error('unused classification: ' + name);
  return { rules: reader.rules, forms: reader.forms };
}
