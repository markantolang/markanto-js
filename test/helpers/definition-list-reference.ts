/**
 * §3.5 over plain paragraphs, ATX headings, simple indented code, colon details (including nested details) and
 * top-level bullets with a single space before content. Link definitions have a simple one-line form.
 * Terms may include an initial task marker or one trailing ID brace. The reference promises readings for
 * these generated sources. Rejection elsewhere is a guard.
 */
import {
  type Line, type SourceText, type WarningLine, type Witness, OutsideDomain, contentColumn, linkDefinition,
  identifier, orderedListMarker, plainText, sourceLines, sourceText, trailingId, trimEnd, trimStart, warningLine, warningOrder,
} from './block-reference-source.ts';

interface Item {
  readonly term: SourceText;
  readonly id: string | undefined;
  readonly markers: number[];
  tight: boolean;
}

interface List {
  readonly items: Item[];
}

export interface DefinitionReading {
  readonly definitions: List[];
  readonly bullets: { line: number; tight: boolean }[];
  readonly referenceLines: number[];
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
  readonly children: { block: Child; blankBefore: boolean }[];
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
  const referenceLines: number[] = [];
  const warnings: WarningLine[] = [];

  function close(reached: number): void {
    while (open.length > reached) {
      const { owner, scope } = open.pop()!;
      // Only gaps between surviving siblings affect tightness. A term merged into the
      // preceding definition list has already lost its entry in this scope.
      const separated = scope.children.some(({ blankBefore }, index) => index > 0 && blankBefore);
      if (owner.kind === 'details') {
        if (separated) {
          owner.item.tight = false;
          met('blank between details blocks');
        } else if (scope.children.length > 1) {
          met('details blocks without a blank');
        }
      } else if (separated) {
        owner.list.tight = false;
        met('blank between bullet blocks');
      }
    }
  }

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
    if (orderedListMarker.test(text)) throw new OutsideDomain(line);
    const marker = indent <= 3 && /^:(?:[ \t]|$)/u.test(text);
    const bullet = indent <= 3 && /^- [^ \t]/u.test(text);
    const heading = indent <= 3 && /^#{1,6}(?: +[A-Za-z0-9 .éÉΩ字]+)?[ \t]*$/u.test(text);
    const reference = indent <= 3 && linkDefinition.test(text);
    const frame = open[reached - 1];
    const scope = frame?.scope ?? root;
    const previousChild = scope.children.at(-1);
    const last = previousChild?.block;
    const innermost = open.at(-1)?.scope;
    const inside = innermost?.children.at(-1)?.block;

    const startsDetails = marker && (last?.kind === 'paragraph' || last?.kind === 'definitionList');
    const colonText = text.startsWith(':') && plainText.test(trimEnd(trimStart(text.slice(1))));
    const suffix = trailingId(text);
    const baselineText = plainText.test(suffix?.before ?? text) || colonText;
    // A rejected marker is paragraph text too, so it can lazily continue a details or bullet paragraph.
    if (reached < open.length && !startsDetails && !bullet && !heading && !isBlank
      && inside?.kind === 'paragraph' && !innermost!.blank) {
      if (!baselineText) throw new OutsideDomain(line);
      inside.last = line;
      met(marker ? 'lazy rejected marker' : 'lazy continuation');
      continue;
    }
    const closedEmptyDetails = reached < open.length && open.at(-1)?.owner.kind === 'details' && inside === undefined;
    close(reached);

    if (!isBlank && reached > 0) {
      root.blank = false;
      for (const ancestor of open.slice(0, -1)) ancestor.scope.blank = false;
    }

    const addBlock = (block: Child) => {
      scope.children.push({ block, blankBefore: scope.blank });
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
      if (orderedListMarker.test(body)) throw new OutsideDomain(line);
      if (!plainText.test(body) && !/^\[[xX ]\] [A-Za-z0-9 .éÉΩ字]+$/u.test(body)
        && !/^\[[xX ]\]$/u.test(trimEnd(body))) throw new OutsideDomain(line);
      const paragraph: Paragraph = { kind: 'paragraph', first: line, start: start + 2, last: line };
      const itemScope: Scope = { children: [{ block: paragraph, blankBefore: false }], blank: false };
      open.push({ width: indent + 2, scope: itemScope, owner: { kind: 'bullet', list: bullets.at(-1)! } });
      continue;
    }

    if (startsDetails) {
      if (indent === 3) met('marker after three columns');
      let item: Item;
      if (last.kind === 'definitionList') {
        item = last.list.items.at(-1)!;
        met(scope.blank ? 'extra details after blank' : 'extra details without blank');
      } else {
        const lastLine = trimEnd(last.last.text);
        const idSuffix = trailingId(lastLine);
        let id: string | undefined;
        let end = lastLine.length;
        if (idSuffix !== undefined) {
          if (identifier.test(idSuffix.id)) {
            end = idSuffix.before.length;
            id = idSuffix.id;
            met('ID on term');
          } else {
            warnings.push(warningLine('block-id/malformed', last.last.number));
            met('malformed term ID');
          }
        }
        const term = sourceText(source, last.first, last.start, last.last, end);
        item = { term, id, markers: [], tight: !scope.blank };
        met(item.tight ? 'open term' : 'closed term');
        if (term.first !== term.last) met('multiline term');
        if (term.text.startsWith('[')) met('task marker in term');
        scope.children.pop();
        const previous = scope.children.at(-1)?.block;
        if (previous?.kind === 'definitionList') {
          previous.list.items.push(item);
          met('another item');
          if (previousChild!.blankBefore && frame !== undefined) met(`merge into list in ${frame.owner.kind}`);
        } else {
          const list = { items: [item] };
          if (previous?.kind === 'definition') {
            met('definitions before term');
            if (scope.children.at(-2)?.block.kind === 'definitionList') met('definition separates lists');
          }
          if (frame?.owner.kind === 'details') met('nested definition list');
          definitions.push(list);
          scope.children.push({ block: { kind: 'definitionList', list }, blankBefore: previousChild!.blankBefore });
          met('new definition list');
        }
      }
      scope.blank = false;
      item.markers.push(line.number);
      const bodyColumn = contentColumn(line, startColumn + 1);
      const body = line.text.slice(line.indices[bodyColumn]);
      const padding = bodyColumn - startColumn - 1;
      const width = indent + 1 + (body === '' || padding >= 5 ? 1 : padding);
      if (!plainText.test(body) || orderedListMarker.test(body)) throw new OutsideDomain(line);
      let block: Child | undefined;
      if (body === '') met('empty details');
      else if (padding >= 5) {
        block = { kind: 'code' };
        met('code at marker');
      } else {
        block = { kind: 'paragraph', first: line, start: line.indices[bodyColumn]!, last: line };
        if (padding > 1) met('wide marker');
      }
      if (text[1] === '\t') met('tab after marker');
      const children = block === undefined ? [] : [{ block, blankBefore: false }];
      open.push({ width, scope: { children, blank: false }, owner: { kind: 'details', item } });
      continue;
    }

    if (heading) {
      addBlock({ kind: 'heading' });
    } else if (reference && (last?.kind !== 'paragraph' || scope.blank)) {
      addBlock({ kind: 'definition' });
      referenceLines.push(line.number);
    } else {
      if (!baselineText) throw new OutsideDomain(line);
      if (colonText && !marker) met(indent >= 4 ? 'colon after four columns' : 'colon without separator');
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

  close(0);
  definitions.sort((a, b) => a.items[0]!.term.first - b.items[0]!.term.first);
  return { definitions, bullets, referenceLines, warnings: warnings.sort(warningOrder) };
}
