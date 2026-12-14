import { InlineWork, inlineWorkLimit } from './inline/work.ts';
import type { Container, Document, DocumentBlock, ErrorBlock, FootnoteDefinition, RecoveryDocument } from '../ast.ts';
import { DiagnosticSink } from '../diagnostics.ts';
import { createSourceAnnotationBuilder, type ParserOptions, type ParseResult, type SourceAnnotationBuilder } from '../parser-contract.ts';
import { openSource, type PhysicalLine } from '../source/index.ts';
import { blockStart, frameLimitExceeded, recognizeBlock, sequenceScope, type BlockState, type BlockWork, type NextLine } from './blocks.ts';
import { initialContainerProblem } from './containers.ts';
import { listsJoin } from './lists.ts';
import { lineStart } from './line-start.ts';
import { attachStandaloneId, isIdentifier } from './block-id.ts';
import { readFootnoteDefinition, resolveFootnotes } from './footnotes.ts';
import { checkParsedCanonical } from './canonical.ts';
import { prefixLimit, matrixSlotLimit, totalMatrixLimit, resourceFailure } from '../shared/resource.ts';
import { utf8ByteLength } from '../source/utf8.ts';
import { DEFAULT_MAX_FRAMES } from '../ast.ts';

interface SourceRange {
  start: number;
  end: number;
}

const OFFSET_UNIT = 'utf16-code-unit' as const;

export function parse(raw: string, options: ParserOptions = {}): ParseResult {
  return parseBlocks(raw, options);
}

export function parseBlocks(raw: string, options: ParserOptions, work?: BlockWork): ParseResult {
  return parseWithWork(raw, options, new InlineWork(inlineWorkLimit(raw.length)), work);
}

export function parseWithWork(raw: string, options: ParserOptions, inlineWork: InlineWork, work?: BlockWork): ParseResult {
  try {
    return readDocument(raw, options, inlineWork, work);
  } catch (error) {
    return { ...resourceFailure(error), offsetUnit: OFFSET_UNIT };
  }
}

function resource(message: string): ParseResult {
  return {
    status: 'resource', offsetUnit: OFFSET_UNIT,
    diagnostics: [{ category: 'resource', severity: 'error', message }],
  };
}

function readDocument(raw: string, options: ParserOptions, inlineWork: InlineWork, work?: BlockWork): ParseResult {
  if (options.resourceBudget?.maxSourceBytes !== undefined && utf8ByteLength(raw) > options.resourceBudget.maxSourceBytes) {
    return resource('source byte budget exceeded');
  }
  // Normalize and index the physical source before classifying its blocks.
  inlineWork.step(1 + raw.length);
  const source = openSource(raw);
  const { text, lines, transport } = source;
  const annotations = createSourceAnnotationBuilder(source);
  const diagnostics = new DiagnosticSink();
  /** Project a pair of normalised parser offsets into a public-space `Diagnostic.range`. */
  const spanFor = (start: number, end: number) =>
    source.sourceMap.spanAt(source.toSourceOffset(start), source.toSourceOffset(end));
  const onAdvisory = (message: string, start: number, end: number): void => {
    diagnostics.advisory({ message, range: spanFor(start, end) });
  };
  const children: DocumentBlock[] = [];
  const recoveryChildren: Array<DocumentBlock | ErrorBlock> = [];
  const footnoteDefinitions: FootnoteDefinition[] = [];
  // A duplicate definition becomes an error block after the last line, in diagnostic order.
  const footnoteRanges = new Map<FootnoteDefinition, SourceRange>();
  let failed = false;
  let nodeCount = 0;
  let separatedByBlank = true;
  // Definitions are extracted. A recovered error still separates the blocks on either side.
  let previousBlock: DocumentBlock | undefined;

  /** An error block holds lines that the scanner has consumed, so no two blocks of a recovery share a line. */
  function addError(reason: string, { start, end }: SourceRange): void {
    const error: ErrorBlock = { type: 'errorBlock', reason, rawContent: text.slice(start, end) };
    annotations.set(error, start, end);
    recoveryChildren.push(error);
  }
  function recover(reason: string, start: number, end: number): void {
    addError(reason, { start, end });
    previousBlock = undefined;
    failed = true;
    nodeCount += 1;
  }

  const frameLimit = options.resourceBudget?.maxFrames ?? DEFAULT_MAX_FRAMES;
  if (frameLimit < 0) return resource(frameLimitExceeded.message);
  const transportFault = transport.loneCrOffsets.length > 0
    ? 'lone CR is not valid Markanto transport'
    : transport.firstLoneSurrogateOffset >= 0
      ? 'lone UTF-16 surrogate is not a valid Unicode scalar value'
      : null;
  if (transportFault !== null) {
    const transportOffset = transport.loneCrOffsets.length > 0 ? transport.loneCrOffsets[0]! : transport.firstLoneSurrogateOffset;
    diagnostics.syntaxError({ message: transportFault, range: spanFor(transportOffset, transportOffset + 1) });
    return documentFault(transportFault);
  }

  function documentFault(reason: string): ParseResult {
    if (options.errorRecovery !== true) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
    const error: ErrorBlock = { type: 'errorBlock', reason, rawContent: text };
    annotations.set(error, 0, text.length);
    const recovery: RecoveryDocument = { type: 'recoveryDocument', children: [error], footnotes: [] };
    annotations.set(recovery, 0, text.length);
    return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain(), recovery, annotations: annotations.seal() };
  }

  const state: BlockState = { text, annotations, onAdvisory, inlineWork, frameLimit,
    remainingSlots: totalMatrixLimit(options.resourceBudget), remainingPrefixes: prefixLimit(options.resourceBudget),
    matrixLimit: matrixSlotLimit(options.resourceBudget) };
  if (options.errorRecovery === true) state.recovery = {};
  if (work) state.work = work;
  const scope = sequenceScope(state, 'document');
  let next: NextLine | undefined;
  while (!lines.atEnd) {
    const first = next;
    next = undefined;
    const current = lines.current!;
    const start = lineStart(text, current, lines.peek(1), scope, 'first');
    if (start.kind === 'blank') {
      lines.takeBlankLines();
      separatedByBlank = true;
      continue;
    }
    if (start.kind === 'suffix') {
      lines.advance();
      const message = start.id !== undefined && separatedByBlank
        ? 'block id after blank line'
        : 'invalid block id suffix';
      diagnostics.syntaxError({ message, range: spanFor(current.start, current.contentEnd) });
      if (options.errorRecovery !== true) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
      recover(message, current.start, current.contentEnd);
      separatedByBlank = false;
      if (options.resourceBudget?.maxNodes !== undefined && nodeCount > options.resourceBudget.maxNodes) return resource('node budget exceeded');
      continue;
    }
    if (start.kind === 'footnote') {
      const footnote = readFootnoteDefinition(current, state, start, first?.facts.tables);
      lines.advance();
      if ('error' in footnote) {
        const range = spanFor(footnote.start, footnote.end);
        if (footnote.category === 'semantic') diagnostics.semanticError({ message: footnote.error, range });
        else diagnostics.syntaxError({ message: footnote.error, range });
        if (options.errorRecovery !== true) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
        recover(footnote.error, footnote.start, footnote.end);
      } else {
        if (options.errorRecovery === true) {
          footnoteRanges.set(footnote.node, { start: current.start, end: footnote.end });
        }
        const suffixLine = lines.current;
        if (suffixLine !== null) {
          const suffix = lineStart(text, suffixLine, lines.peek(1), scope, 'first');
          if (suffix.kind === 'suffix' && suffix.id !== undefined) {
            lines.advance();
            footnote.node.id = suffix.id;
            // The `{#id}` suffix is a postfix of the carrier block (parser
            // contract boundary rule), so extend the definition's range over it.
            annotations.set(footnote.node, current.start, suffixLine.contentEnd);
          } else if (suffix.kind === 'suffix') {
            lines.advance();
            const message = 'invalid block id suffix';
            diagnostics.syntaxError({ message, range: spanFor(suffixLine.start, suffixLine.contentEnd) });
            if (options.errorRecovery !== true) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
            recover(message, suffixLine.start, suffixLine.contentEnd);
          }
        }
        footnoteDefinitions.push(footnote.node);
        nodeCount += footnote.nodeCount;
      }
      separatedByBlank = false;
      if (options.resourceBudget?.maxNodes !== undefined && nodeCount > options.resourceBudget.maxNodes) return resource('node budget exceeded');
      continue;
    }
    const result = recognizeBlock(lines, state, scope, start, first);
    next = result.next;
    if (result.status === 'resource') return resource(result.message);
    if (result.status === 'error') {
      // a recogniser that failed without reading on would be asked about the same line forever (review 2026-11-09):
      // the scanner goes forward
      if (lines.current !== null && lines.current.number === current.number) lines.advance();
      // Recovery reads on at the cursor. A diagnostic can look ahead past it and keeps its range. The error block
      // ends before it, so that no line is returned twice.
      const consumedEnd = lines.lineAt(lines.current ? lines.current.number - 1 : lines.lineCount)!.contentEnd;
      for (const part of [result, ...(result.following ?? [])]) {
        if (part.status === 'ok') {
          recoveryChildren.push(part.node);
          nodeCount += part.nodeCount;
          continue;
        }
        const faultStart = blockStart(text, part.start, part.safeEnd, inlineWork);
        diagnostics.report(part.category ?? 'syntax', 'error', { message: part.message, range: spanFor(faultStart, part.safeEnd) });
        if (!state.recovery) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
        recover(part.message, part.from ?? part.start, Math.min(part.recoveryEnd ?? part.safeEnd, consumedEnd));
      }
      separatedByBlank = false;
    } else {
      let blockEnd = result.end;
      let invalidSuffix: PhysicalLine | undefined;
      const suffixLine = result.trailingBlank ? null : lines.current;
      if (suffixLine !== null) {
        const suffix = lineStart(text, suffixLine, lines.peek(1), scope, 'first');
        if (suffix.kind === 'suffix') {
          next = undefined;
          lines.advance();
          if (attachStandaloneId(result.node, suffix.id)) {
            blockEnd = suffixLine.contentEnd;
          } else {
            invalidSuffix = suffixLine;
          }
        }
      }
      if (listsJoin(previousBlock, result.node)) {
        const message = 'a footnote definition separates lists of the same kind: move the definition before or after the list';
        diagnostics.semanticError({ message, range: spanFor(result.start, blockEnd) });
        if (!state.recovery) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
        recover(message, result.start, blockEnd);
      } else {
        annotations.set(result.node, blockStart(text, result.start, result.end, inlineWork), blockEnd);
        previousBlock = result.node;
        children.push(result.node);
        recoveryChildren.push(result.node);
        nodeCount += result.nodeCount;
      }
      if (invalidSuffix) {
        const message = 'invalid block id suffix';
        diagnostics.syntaxError({ message, range: spanFor(invalidSuffix.start, invalidSuffix.contentEnd) });
        if (!state.recovery) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
        recover(message, invalidSuffix.start, invalidSuffix.contentEnd);
      }
      separatedByBlank = result.trailingBlank === true;
    }
    if (options.resourceBudget?.maxNodes !== undefined && nodeCount > options.resourceBudget.maxNodes) {
      return resource('node budget exceeded');
    }
  }

  const footnoteResolution = resolveFootnotes(children, footnoteDefinitions, diagnostics, annotations, inlineWork);
  const idsUnique = checkBlockIdUniqueness(children, footnoteDefinitions, diagnostics, annotations);

  if (failed || !footnoteResolution.ok || !idsUnique) {
    if (options.errorRecovery !== true) {
      return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
    }
    for (const duplicate of footnoteResolution.duplicates) {
      addError(`duplicate footnote definition [^${duplicate.identifier}]`, footnoteRanges.get(duplicate)!);
    }
    const recovery: RecoveryDocument = { type: 'recoveryDocument', children: recoveryChildren, footnotes: footnoteResolution.footnotes };
    annotations.set(recovery, 0, text.length);
    return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain(), recovery, annotations: annotations.seal() };
  }
  const boundary = initialContainerProblem(children[0]);
  if (boundary) {
    diagnostics.semanticError({ message: boundary, range: spanFor(0, text.length) });
    return documentFault(boundary);
  }
  const document: Document = { type: 'document', children, footnotes: footnoteResolution.footnotes };
  annotations.set(document, 0, text.length);
  if (options.strict === true || options.readBack === true) {
    const canonical = checkParsedCanonical(raw, document, annotations, options.resourceBudget, transport);
    if (canonical.status === 'resource') return { status: 'resource', offsetUnit: OFFSET_UNIT, diagnostics: canonical.diagnostics };
    if (canonical.status === 'invalid' && options.strict !== true) {
      // The errors of the check stand in source order, each at the owner of its fault. The error names the
      // first of them and keeps its range, and one error block owns the document.
      const fault = canonical.diagnostics.find(entry => entry.severity === 'error');
      const message = fault?.message ? 'source has no canonical form: ' + fault.message : 'source has no canonical form';
      diagnostics.semanticError({ message, ...(fault?.range && { range: fault.range }) });
      return documentFault(message);
    }
    if (options.strict === true && canonical.status !== 'canonical') {
      // Noncanonical input has valid semantics, so recovery has nothing to recover.
      return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: canonical.diagnostics };
    }
  }
  return { status: 'ok', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain(), document, annotations: annotations.seal() };
}

/**
 * Document-wide block-ID relation (spec §5, §6). A `Document` with a duplicate
 * or ill-formed explicit block ID is not a valid semantic AST (INVARIANTS), so
 * `parse()` rejects it here rather than leaving it to a later `validate()` —
 * the same treatment the footnote relation gets. IDs only ever sit on
 * document-level blocks, direct container children (recursing `lined -> fenced`),
 * and footnote definitions, so those are the positions walked.
 */
function checkBlockIdUniqueness(
  children: readonly DocumentBlock[], footnotes: readonly FootnoteDefinition[], diagnostics: DiagnosticSink,
  annotations: SourceAnnotationBuilder,
): boolean {
  const seen = new Set<string>();
  let ok = true;
  const register = (id: string, node: object): void => {
    const valid = isIdentifier(id);
    if (valid && !seen.has(id)) { seen.add(id); return; }
    const message = valid ? `duplicate block id {#${id}}` : `invalid block id {#${id}}`;
    const range = annotations.forNode(node)?.range;
    diagnostics.semanticError({ message, ...(range && { range }) });
    ok = false;
  };
  const walk = (block: DocumentBlock): void => {
    if ('id' in block && block.id !== undefined) register(block.id, block);
    if (block.type === 'container') {
      for (const child of (block as Container).children) {
        if (child.type !== 'grid') walk(child);
      }
    }
  };
  for (const block of children) walk(block);
  for (const definition of footnotes) if (definition.id !== undefined) register(definition.id, definition);
  return ok;
}
