/**
 * §3.5 over plain paragraphs, ATX headings, simple indented code, colon details (including nested details) and
 * bullets with a single space before content. Link definitions have one line and a simple label and destination.
 * A task marker is allowed at the start of a bullet's prospective term. Other blocks and inline syntax are refused.
 */
import {
  type Line, type SourceText, type WarningLine, type Witness, OutsideDomain, contentColumn, linkDefinition,
  plainText, sourceLines, sourceText, trimEnd, trimStart, warningLine, warningOrder,
} from './block-reference-source.ts';

interface Item {
  readonly term: SourceText;
  readonly markers: number[];
  tight: boolean;
}

interface List {
  readonly items: Item[];
}

export interface DefinitionReading {
  readonly definitions: List[];
  readonly bullets: { line: number; tight: boolean }[];
  readonly warnings: WarningLine[];
}

interface Paragraph {
  readonly kind: 'paragraph';
  readonly first: Line;
  readonly start: number;
  last: Line;
}

interface DefinitionList {
  readonly kind: 'definitionList';
  readonly list: List;
}

type Child = Paragraph | DefinitionList | { kind: 'heading' | 'code' | 'definition' | 'bullet' };

interface Scope {
  readonly children: Child[];
  blank: boolean;
}

interface Frame {
  readonly width: number;
  readonly scope: Scope;
  readonly owner: { kind: 'details'; item: Item } | { kind: 'bullet'; list: DefinitionReading['bullets'][number] };
}

export function readDefinitionLists(source: string, met: Witness = () => {}): DefinitionReading {
  const root: Scope = { children: [], blank: false };
  const open: Frame[] = [];
  const definitions: List[] = [];
  const bullets: DefinitionReading['bullets'] = [];
  const warnings: WarningLine[] = [];
  const labels = new Set<string>();

  for (const line of sourceLines(source)) {
    const isBlank = contentColumn(line) === line.columns.length;
    let column = 0;
    let reached = 0;
    for (const frame of open) {
      if (isBlank ? frame.owner.kind === 'details' && frame.scope.children.length === 0 :
        contentColumn(line, column) - column < frame.width) break;
      column = Math.min(column + frame.width, line.columns.length);
      reached += 1;
    }
    const startColumn = contentColumn(line, column);
    const start = line.indices[startColumn]!;
    const indent = startColumn - column;
    const text = line.text.slice(start);
    const marker = indent <= 3 && /^:(?:[ \t]|$)/u.test(text);
    const bullet = indent <= 3 && /^- [^ \t]/u.test(text);
    const heading = indent <= 3 && /^#{1,6}(?: +[A-Za-z0-9 .éÉΩ字]+)?[ \t]*$/u.test(text);
    const reference = indent <= 3 ? linkDefinition.exec(text) : null;
    const frame = open[reached - 1];
    const scope = frame?.scope ?? root;
    const last = scope.children.at(-1);
    const innermost = open.at(-1)?.scope;
    const inside = innermost?.children.at(-1);

    const startsDetails = marker && (last?.kind === 'paragraph' || last?.kind === 'definitionList');
    const baselineText = plainText.test(text) || (marker && plainText.test(trimEnd(trimStart(text.slice(1)))));
    // A rejected marker is paragraph text too, so it can lazily continue a details or bullet paragraph.
    if (reached < open.length && !startsDetails && !bullet && !heading && !isBlank
      && inside?.kind === 'paragraph' && !innermost!.blank) {
      if (!baselineText) throw new OutsideDomain(line);
      inside.last = line;
      met(marker ? 'lazy rejected marker' : 'lazy continuation');
      continue;
    }
    const closedEmptyDetails = reached < open.length && open.at(-1)?.owner.kind === 'details' && inside === undefined;
    open.length = reached;

    if (!isBlank && reached > 0) {
      root.blank = false;
      for (const ancestor of open.slice(0, -1)) ancestor.scope.blank = false;
    }

    const addBlock = (child: Child) => {
      if (scope.blank && scope.children.length !== 0 && frame !== undefined) {
        if (frame.owner.kind === 'details') {
          frame.owner.item.tight = false;
          met('blank between details blocks');
        } else {
          frame.owner.list.tight = false;
          met('blank between bullet blocks');
        }
      }
      scope.children.push(child);
      scope.blank = false;
    };

    if (isBlank) {
      root.blank = true;
      for (const continued of open) continued.scope.blank = true;
      if (closedEmptyDetails) met('blank after empty details');
      continue;
    }

    if (bullet) {
      // The domain has one bullet level, but its items can hold any number of details.
      if (open.length !== 0) throw new OutsideDomain(line);
      const old = bullets.at(-1);
      const newList = last?.kind !== 'bullet';
      if (newList) {
        bullets.push({ line: line.number, tight: true });
        addBlock({ kind: 'bullet' });
      } else if (scope.blank) {
        old!.tight = false;
        met('blank between bullet items');
      }
      root.blank = false;
      const body = text.slice(2);
      if (!plainText.test(body) && !/^\[[xX ]\] [A-Za-z0-9 .éÉΩ字]+$/u.test(body)
        && !/^\[[xX ]\]$/u.test(trimEnd(body))) throw new OutsideDomain(line);
      const itemScope: Scope = { children: [{ kind: 'paragraph', first: line, start: start + 2, last: line }], blank: false };
      open.push({ width: indent + 2, scope: itemScope, owner: { kind: 'bullet', list: bullets.at(-1)! } });
      continue;
    }

    if (startsDetails) {
      let item: Item;
      if (last.kind === 'definitionList') {
        item = last.list.items.at(-1)!;
        met(scope.blank ? 'extra details after blank' : 'extra details without blank');
      } else {
        const term = sourceText(source, last.first, last.start, last.last, trimEnd(last.last.text).length);
        item = { term, markers: [], tight: !scope.blank };
        met(item.tight ? 'open term' : 'closed term');
        if (term.first !== term.last) met('multiline term');
        if (term.text.startsWith('[')) met('task marker in term');
        scope.children.pop();
        const previous = scope.children.at(-1);
        if (previous?.kind === 'definitionList') {
          previous.list.items.push(item);
          met('another item');
        } else {
          const list = { items: [item] };
          if (previous?.kind === 'definition') met('definitions before term');
          if (frame?.owner.kind === 'details') met('nested definition list');
          definitions.push(list);
          scope.children.push({ kind: 'definitionList', list });
          met('new definition list');
        }
      }
      scope.blank = false;
      item.markers.push(line.number);
      const bodyColumn = contentColumn(line, startColumn + 1);
      const body = line.text.slice(line.indices[bodyColumn]);
      const padding = bodyColumn - startColumn - 1;
      const width = indent + 1 + (body === '' || padding >= 5 ? 1 : padding);
      if (!plainText.test(body)) throw new OutsideDomain(line);
      const children: Child[] = [];
      if (body === '') met('empty details');
      else if (padding >= 5) {
        children.push({ kind: 'code' });
        met('code at marker');
      } else {
        children.push({ kind: 'paragraph', first: line, start: line.indices[bodyColumn]!, last: line });
        if (padding > 1) met('wide marker');
      }
      if (text[1] === '\t') met('tab after marker');
      open.push({ width, scope: { children, blank: false }, owner: { kind: 'details', item } });
      continue;
    }

    if (heading) {
      addBlock({ kind: 'heading' });
    } else if (reference !== null && (last?.kind !== 'paragraph' || scope.blank)) {
      addBlock({ kind: 'definition' });
      const label = reference[1]!.replace(/[A-Z]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));
      warnings.push(warningLine(labels.has(label) ? 'definition/duplicate' : 'definition/unused', line.number));
      if (labels.has(label)) met('duplicate definition');
      labels.add(label);
    } else {
      if (!baselineText) throw new OutsideDomain(line);
      if (marker) met(last?.kind === 'definition' ? 'reference without term' : 'marker without term');
      if (last?.kind === 'paragraph' && !scope.blank) {
        last.last = line;
      } else if (indent >= 4) {
        if (last?.kind !== 'code') addBlock({ kind: 'code' });
        else if (scope.blank) met('blank inside code');
        scope.blank = false;
      } else {
        addBlock({ kind: 'paragraph', first: line, start, last: line });
      }
    }
  }

  definitions.sort((a, b) => a.items[0]!.term.first - b.items[0]!.term.first);
  return { definitions, bullets, warnings: warnings.sort(warningOrder) };
}
