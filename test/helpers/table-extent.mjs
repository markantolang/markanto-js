import { cutRow } from './table-row.mjs';

// §15.1 on the logical lines generated below. Recognise an opener, without reading its contents.
function blockStart(line, next, owner) {
  if (!line.trim()) return 'blank';
  if (/^\{#[A-Za-z0-9_-]+\}$/u.test(line)) return 'suffix';
  if (owner === 'document' && /^\[\^[\w-]+\]: .+/u.test(line)) return 'footnoteDefinition';
  if (/^_{3,}[ \t]*$/u.test(line)) return 'lined';
  const typeTitle = /^[^\s\p{Cc}<>[\]{}|\\`]+(?:[ \t]+.*)?$/u;
  const container = /^:{3,}(?:[ \t]+(.*))?$/u.exec(line);
  if (container && (!container[1] || typeTitle.test(container[1]))) return 'fenced';
  const fence = /^ {0,3}(?:`{3,}|~{3,})([^`]*)$/u.exec(line);
  if (fence) {
    const [lang, ...meta] = fence[1].split(/[ \t]+/u).filter(Boolean);
    if (lang === 'math' && !meta.length) return 'mathBlock';
    if (lang !== 'math' && !/\p{White_Space}/u.test(lang ?? '')) return 'codeBlock';
  }
  if (/^ {0,3}<!--/u.test(line)) return 'commentBlock';
  if (/^ {0,3}#{1,6} +\S/u.test(line)) {
    const suffix = / \{#([^{}]*)\}[ \t]*$/u.exec(line);
    if (!suffix || /^[\w-]+$/u.test(suffix[1])) return 'heading';
  }
  if (/^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,})$/u.test(line)) return 'horizontalRule';
  if (/^>(?: |[^>\t]|$)/u.test(line)) return 'quoteRegion';
  const list = /^(?:[-+*:]|0*(\d{1,9})[.)]) +(.+)$/u.exec(line);
  if (list && (line[0] === ':' || !/^\[[ xX]\]/u.test(list[2]) || /^\[[ xX]\] .+/u.test(list[2]))) return 'list';
  if (next && /^_{3,}[ \t]*$/u.test(next) && typeTitle.test(line)) return 'lined';
  if (/^!\[[^\]]*\]\([^ )]*\)$/u.test(line)) return 'imageBlock';
  return null;
}

function markerCount(line) {
  if (/[^:| \t-]/u.test(line)) return 0;
  const cells = cutRow(line);
  return cells.every(cell => /^:?-+:?$/u.test(cell)) ? cells.length : 0;
}

const error = category => ({ errors: [category] });

// Structural prefixes have been stripped. Only the uninterrupted run of this owner is available.
export function extent(input) {
  const owner = input[0].owner;
  const lines = [];
  for (const line of input) {
    if (line.owner !== owner) break;
    lines.push(line.source);
  }
  const [header, separator] = lines;
  const first = blockStart(header, separator, owner);
  const width = cutRow(header).length;
  const markers = separator === undefined ? 0 : markerCount(separator);
  if ((first && first !== 'imageBlock') || !width || !markers) {
    const blocks = [first ?? 'paragraph'];
    if (separator !== undefined) {
      const second = blockStart(separator, undefined, owner) ?? 'paragraph';
      if (second !== blocks[0]) blocks.push(second);
    }
    return blocks;
  }
  if (width !== markers) return error('syntax');
  const rows = [width];
  const siblings = [];
  let id = '';
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    const start = blockStart(line, lines[i + 1], owner);
    if (start === 'blank') break;
    if (start === 'suffix') {
      if (!['document', 'lined', 'fenced'].includes(owner)) return error('semantic');
      id = line.slice(1, -1);
      break;
    }
    if (start === 'lined' || start === 'fenced') {
      if (owner !== 'document' && !(owner === 'lined' && start === 'fenced')) return error('semantic');
      siblings.push('container');
      break;
    }
    if (start === 'quoteRegion' && owner === 'quote') break; // level change
    if (owner === 'item' && (start === 'heading' || start === 'horizontalRule')) return error('semantic');
    const cells = cutRow(line);
    if (start || !cells.length) {
      siblings.push(start ?? 'paragraph');
      break;
    }
    if (cells.length !== width) return error('syntax');
    rows.push(width);
  }
  return ['table(' + rows.join(',') + ')' + id, ...siblings];
}

const widths = [1, 2, 3];
const row = (width, field) => '|' + Array(width).fill(field).join('|') + '|';

export function* extentCases(owner) {
  for (const width of widths) {
    const header = row(width, 'H');
    const separator = row(width, '-');
    const candidates = [header];
    if (width === 1) candidates.push('H', '|', '![x|y](u)');
    if (width === 1 && owner === 'document') candidates.push('# x|y', '- x|y', '> x|y', '<!-- x|y -->');
    const successors = [...widths.map(n => row(n, '-')), '- | -', '|-: :|', ' | :--: |',
      '|-||-|', '|-:|:-|', '|\t-\t|', '|:|', ' |-x|', '|'];
    for (const candidate of candidates) for (const end of successors) yield { lines: [candidate, end] };

    const tails = ['', '{#t}', 'ordinary', 'only\\|literal', '|', '---',
      '-1 | 2', '1.a|b', ':--- | ---:', '{x} | {y}', '{#a|b}', '1000000000. a|b',
      ':::Box a|b', '::: a|b', '~~~ math x|y', '~~~ lang x|y\nz\n~~~', '```math\nx\n```', '- [x]a|b', '# a {#x|y}',
      '--- {#a|b}', '![a|b](bad target', ...widths.map(n => row(n, 'b'))];
    for (const text of ['x', 'x|y', 'x|y|z']) {
      tails.push('# ' + text, '![' + text + '](u)', '<!-- ' + text + ' -->', '> ' + text,
        '::: Box ' + text + '\nx\n:::', 'Box ' + text + '\n___\n\nx\n___');
      for (const fence of ['~~~', '```']) tails.push(fence + ' ' + text + '\nz\n' + fence);
      for (const marker of ['-', '+', '*', ':', '1.', '2)']) tails.push(marker + ' ' + text);
    }
    if (owner === 'document') tails.push('[^n]: x|y', '| x |\n___\n\nContent\n___', '>\tx|y', '  - a|b');
    for (const n of widths) tails.push(row(n, '-'), row(n, 'H') + '\n' + row(n, '-'));
    for (const tail of tails) for (const prefix of [[], [row(width, 'a')]]) {
      yield { lines: [header, separator, ...prefix, ...tail.split('\n')], strict: 'noncanonical' };
    }
    // A canonical alignment-shaped row before and after ordinary data, in both modes.
    const padded = value => '| ' + Array(width).fill(value).join(' | ') + ' |';
    const opening = [padded('H'), padded('---')];
    yield { lines: [...opening, ...['---', 'x', '---'].map(padded)], strict: 'canonical' };
    // A postfix attaches directly. A sibling requires separation even if its own spelling is canonical.
    yield { lines: [...opening, '{#t}'], strict: 'canonical' };
    yield { lines: [...opening, '![x|y](u)'], strict: 'noncanonical' };
  }
}
