import { InlineWork, InlineWorkExceeded, inlineWorkLimit } from './inline/work.ts';
import type { Container, Document, DocumentBlock, ErrorBlock, FootnoteDefinition, RecoveryDocument } from '../ast.ts';
import { DiagnosticSink } from '../diagnostics.ts';
import { createSourceAnnotationBuilder, type ParserOptions, type ParseResult, type SourceAnnotationBuilder } from '../parser-contract.ts';
import { openSource } from '../source/index.ts';
import { frameLimitExceeded, recognizeBlock, sequenceScope, type BlockState, type BlockWork, type NextLine } from './blocks.ts';
import { lineStart } from './line-start.ts';
import { attachStandaloneId, isIdentifier } from './block-id.ts';
import { readFootnoteDefinition, resolveFootnotes } from './footnotes.ts';
import { checkParsedCanonical } from './canonical.ts';
import { matrixSlotLimit } from './grid.ts';

interface RecoveryRange {
  start: number;
  end: number;
  error?: ErrorBlock;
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
    if (error instanceof InlineWorkExceeded) return resource(error.message);
    throw error;
  }
}

function resource(message: string): ParseResult {
  return {
    status: 'resource', offsetUnit: OFFSET_UNIT,
    diagnostics: [{ category: 'resource', severity: 'error', message }],
  };
}

function readDocument(raw: string, options: ParserOptions, inlineWork: InlineWork, work?: BlockWork): ParseResult {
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
  // Keep source order here. Duplicate definitions become error blocks later, in diagnostic order.
  const recoveryRanges: RecoveryRange[] = [];
  const footnoteRanges = new Map<FootnoteDefinition, RecoveryRange>();
  let failed = false;
  let nodeCount = 0;
  let separatedByBlank = true;

  function addError(reason: string, range: RecoveryRange): void {
    range.error = { type: 'errorBlock', reason, rawContent: '' };
    recoveryChildren.push(range.error);
  }
  function recover(reason: string, start: number, end: number): void {
    const range = { start, end };
    recoveryRanges.push(range);
    addError(reason, range);
    failed = true;
    nodeCount += 1;
  }

  if (options.resourceBudget?.maxSourceBytes !== undefined && utf8ByteLength(raw) > options.resourceBudget.maxSourceBytes) {
    return resource('source byte budget exceeded');
  }
  const frameLimit = options.resourceBudget?.maxFrames ?? 1000;
  if (frameLimit < 0) return resource(frameLimitExceeded.message);
  const transportFault = transport.loneCrOffsets.length > 0
    ? 'lone CR is not valid Markanto transport'
    : transport.firstLoneSurrogateOffset >= 0
      ? 'lone UTF-16 surrogate is not a valid Unicode scalar value'
      : null;
  if (transportFault !== null) {
    const transportOffset = transport.loneCrOffsets.length > 0 ? transport.loneCrOffsets[0]! : transport.firstLoneSurrogateOffset;
    diagnostics.syntaxError({ message: transportFault, range: spanFor(transportOffset, transportOffset + 1) });
    if (options.errorRecovery !== true) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
    const error: ErrorBlock = { type: 'errorBlock', reason: transportFault, rawContent: text };
    annotations.set(error, 0, text.length);
    const recovery: RecoveryDocument = { type: 'recoveryDocument', children: [error], footnotes: [] };
    annotations.set(recovery, 0, text.length);
    return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain(), recovery, annotations: annotations.seal() };
  }

  const state: BlockState = { text, annotations, onAdvisory, inlineWork, frameLimit, matrixLimit: matrixSlotLimit(options.resourceBudget) };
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
          const range = { start: current.start, end: footnote.end };
          recoveryRanges.push(range);
          footnoteRanges.set(footnote.node, range);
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
      for (const part of [result, ...(result.following ?? [])]) {
        if (part.status === 'ok') {
          recoveryChildren.push(part.node);
          nodeCount += part.nodeCount;
          continue;
        }
        diagnostics.report(part.category ?? 'syntax', 'error', { message: part.message, range: spanFor(part.start, part.safeEnd) });
        if (!state.recovery) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
        recover(part.message, part.from ?? part.start, part.recoveryEnd ?? part.safeEnd);
      }
      separatedByBlank = false;
    } else {
      let blockEnd = result.end;
      const suffixLine = result.trailingBlank ? null : lines.current;
      if (suffixLine !== null) {
        const suffix = lineStart(text, suffixLine, lines.peek(1), scope, 'first');
        if (suffix.kind === 'suffix') {
          next = undefined;
          lines.advance();
          if (attachStandaloneId(result.node, suffix.id)) {
            blockEnd = suffixLine.contentEnd;
          } else {
            annotations.set(result.node, result.start, result.end);
            children.push(result.node);
            recoveryChildren.push(result.node);
            nodeCount += result.nodeCount;
            const message = 'invalid block id suffix';
            diagnostics.syntaxError({ message, range: spanFor(suffixLine.start, suffixLine.contentEnd) });
            if (options.errorRecovery !== true) return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain() };
            recover(message, suffixLine.start, suffixLine.contentEnd);
            separatedByBlank = false;
            if (options.resourceBudget?.maxNodes !== undefined && nodeCount > options.resourceBudget.maxNodes) return resource('node budget exceeded');
            continue;
          }
        }
      }
      annotations.set(result.node, result.start, blockEnd);
      children.push(result.node);
      recoveryChildren.push(result.node);
      nodeCount += result.nodeCount;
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
    // Lookahead can diagnose through a closer the scanner has yet to consume. Give the
    // next error its own source, slicing only after all owners (including duplicates) are known.
    let nextStart = text.length;
    for (let i = recoveryRanges.length - 1; i >= 0; i -= 1) {
      const { error, start, end } = recoveryRanges[i]!;
      if (error === undefined) continue;
      const ownedEnd = Math.min(end, nextStart);
      error.rawContent = text.slice(start, ownedEnd);
      annotations.set(error, start, ownedEnd);
      nextStart = start;
    }
    const recovery: RecoveryDocument = { type: 'recoveryDocument', children: recoveryChildren, footnotes: footnoteResolution.footnotes };
    annotations.set(recovery, 0, text.length);
    return { status: 'invalid', offsetUnit: OFFSET_UNIT, diagnostics: diagnostics.drain(), recovery, annotations: annotations.seal() };
  }
  const document: Document = { type: 'document', children, footnotes: footnoteResolution.footnotes };
  annotations.set(document, 0, text.length);
  if (options.strict === true) {
    const canonical = checkParsedCanonical(raw, document, inlineWork, transport);
    if (canonical.status === 'resource') return { status: 'resource', offsetUnit: OFFSET_UNIT, diagnostics: canonical.diagnostics };
    if (canonical.status !== 'canonical') {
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
    const range = annotations.forNode(node)?.range;
    const rangeInit = range === undefined ? {} : { range };
    if (!isIdentifier(id)) {
      diagnostics.semanticError({ message: `invalid block id {#${id}}`, ...rangeInit });
      ok = false;
    } else if (seen.has(id)) {
      diagnostics.semanticError({ message: `duplicate block id {#${id}}`, ...rangeInit });
      ok = false;
    } else {
      seen.add(id);
    }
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

/**
 * UTF-8 byte length of a JS (UTF-16) string, computed directly so the Rust port
 * measures the same quantity `ResourceBudget.maxSourceBytes` names (bytes, not
 * code units). A surrogate pair is one 4-byte scalar; a lone surrogate — which
 * `parse()` rejects a few lines below — is counted as 3 for the size gate only.
 */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const low = text.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) { bytes += 4; index += 1; } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}
