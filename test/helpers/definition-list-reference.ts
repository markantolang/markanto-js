/**
 * §3.5 over plain paragraphs, ATX headings, simple indented code, colon details (including nested details) and
 * top-level bullets with a single space before content. Link definitions have a simple one-line form.
 * A paragraph, including one that becomes a term, may end with one ID brace after text or on its own
 * continuation line. A prospective term may start with a task marker. The reference promises readings
 * for these generated sources. Rejection elsewhere is a guard.
 */
import {
  type Line, type SourceText, type WarningLine, type Witness, OutsideDomain, contentColumn, linkDefinition,
  identifier, inlineId, orderedListMarker, plainText, sourceLines, sourceText, trailingId, trimEnd, trimStart,
  warningLine, warningOrder, wholeId,
} from './block-reference-source.ts';

interface Item {
  readonly term: SourceText;
  readonly id: string | undefined;
  readonly markers: number[];
  tight: boolean;
}

interface List {
  readonly kind: 'definitionList';
  readonly items: Item[];
}

interface LinkDefinition {
  readonly kind: 'definition';
  readonly line: number;
}

interface ScopeReading {
  readonly kind: 'document' | 'bulletItem' | 'details';
  readonly line: number;
  readonly blocks: (List | LinkDefinition)[];
}

export interface DefinitionReading {
  /** Child scopes come before their parents. Within a scope, blocks stay in sibling order. */
  readonly scopes: ScopeReading[];
  readonly bullets: { line: number; tight: boolean }[];
  readonly warnings: WarningLine[];
}

interface ContentLine {
  readonly line: Line;
  readonly start: number;
}

interface Paragraph {
  readonly kind: 'paragraph';
  readonly lines: ContentLine[];
}

type Child = Paragraph | List | LinkDefinition | { kind: 'heading' | 'code' | 'bullet' };

interface Scope {
  readonly kind: ScopeReading['kind'];
  readonly line: number;
  readonly children: { block: Child; blankBefore: boolean }[];
  blank: boolean;
}

interface Frame {
  readonly width: number;
  readonly scope: Scope;
  readonly owner: { kind: 'details'; item: Item } | { kind: 'bullet'; list: DefinitionReading['bullets'][number] };
}

export function readDefinitionLists(source: string, met: Witness = () => {}): DefinitionReading {
  const root: Scope = { kind: 'document', line: 1, children: [], blank: false };
  const open: Frame[] = [];
  const scopes: ScopeReading[] = [];
  const bullets: DefinitionReading['bullets'] = [];
  const warnings: WarningLine[] = [];

  function finishParagraph(paragraph: Paragraph, asTerm = false): { term: SourceText; id: string | undefined } {
    const first = paragraph.lines[0]!;
    let last = paragraph.lines.at(-1)!;
    const candidate = inlineId(last.line.text.slice(last.start), paragraph.lines.length > 1);
    let id: string | undefined;
    let end = trimEnd(last.line.text).length;
    if (candidate?.kind === 'unattached') {
      warnings.push(warningLine('block-id/unattached', last.line.number));
    } else if (candidate !== undefined) {
      if (!identifier.test(candidate.id)) {
        warnings.push(warningLine('block-id/malformed', last.line.number));
        met(asTerm ? 'malformed term ID' : 'malformed paragraph ID');
      } else {
        id = candidate.id;
        if (asTerm) met('ID on term');
        if (candidate.kind === 'whole') {
          if (asTerm) met('ID line after term');
          last = paragraph.lines.at(-2)!;
          end = trimEnd(last.line.text).length;
        } else {
          end = last.start + candidate.before.length;
        }
      }
    }
    return { term: sourceText(source, first.line, first.start, last.line, end), id };
  }

  function finishScope(scope: Scope): void {
    const blocks: ScopeReading['blocks'] = [];
    for (const { block } of scope.children) {
      if (block.kind === 'paragraph') finishParagraph(block);
      if (block.kind === 'definition' || block.kind === 'definitionList') blocks.push(block);
    }
    if (blocks.length > 0) scopes.push({ kind: scope.kind, line: scope.line, blocks });
  }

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
      finishScope(scope);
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
      inside.lines.push({ line, start });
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
      const paragraph: Paragraph = { kind: 'paragraph', lines: [{ line, start: start + 2 }] };
      const itemScope: Scope = {
        kind: 'bulletItem', line: line.number, children: [{ block: paragraph, blankBefore: false }], blank: false,
      };
      open.push({ width: indent + 2, scope: itemScope, owner: { kind: 'bullet', list: bullets.at(-1)! } });
      continue;
    }

    if (startsDetails) {
      if (indent === 3) met('marker after three columns');
      let item: Item;
      if (last.kind === 'definitionList') {
        item = last.items.at(-1)!;
        met(scope.blank ? 'extra details after blank' : 'extra details without blank');
      } else {
        const { term, id } = finishParagraph(last, true);
        item = { term, id, markers: [], tight: !scope.blank };
        met(item.tight ? 'open term' : 'closed term');
        if (term.first !== term.last) met('multiline term');
        if (term.text.startsWith('[')) met('task marker in term');
        scope.children.pop();
        const previous = scope.children.at(-1)?.block;
        if (previous?.kind === 'definitionList') {
          previous.items.push(item);
          met('another item');
          if (previousChild!.blankBefore && frame !== undefined) met(`merge into list in ${frame.owner.kind}`);
        } else {
          if (previous?.kind === 'definition') {
            met('definitions before term');
            if (scope.children.at(-2)?.block.kind === 'definitionList') met('definition separates lists');
          }
          if (frame?.owner.kind === 'details') met('nested definition list');
          scope.children.push({ block: { kind: 'definitionList', items: [item] }, blankBefore: previousChild!.blankBefore });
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
        block = { kind: 'paragraph', lines: [{ line, start: line.indices[bodyColumn]! }] };
        if (padding > 1) met('wide marker');
      }
      if (text[1] === '\t') met('tab after marker');
      const children = block === undefined ? [] : [{ block, blankBefore: false }];
      open.push({ width, scope: { kind: 'details', line: line.number, children, blank: false }, owner: { kind: 'details', item } });
      continue;
    }

    if (heading) {
      addBlock({ kind: 'heading' });
    } else if (reference && (last?.kind !== 'paragraph' || scope.blank)) {
      addBlock({ kind: 'definition', line: line.number });
    } else {
      const continuesParagraph = last?.kind === 'paragraph' && !scope.blank;
      if (!baselineText && !(continuesParagraph && wholeId(text) !== undefined)) throw new OutsideDomain(line);
      if (colonText && !marker) met(indent >= 4 ? 'colon after four columns' : 'colon without separator');
      if (marker) met(last?.kind === 'definition' ? 'reference without term' : 'marker without term');
      if (continuesParagraph) {
        last.lines.push({ line, start });
      } else if (indent >= 4) {
        if (last?.kind !== 'code') addBlock({ kind: 'code' });
        else if (scope.blank) met('blank inside code');
        scope.blank = false;
      } else {
        addBlock({ kind: 'paragraph', lines: [{ line, start }] });
      }
    }
  }

  close(0);
  finishScope(root);
  return { scopes, bullets, warnings: warnings.sort(warningOrder) };
}
