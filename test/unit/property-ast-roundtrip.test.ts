import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import type { Document, DocumentBlock, Inline } from '../../src/ast.ts';
import { format, parse, validate, walkBlockScopes } from '../../src/index.ts';
import { writeDocument } from '../../src/formatter/write.ts';
import { InlineWork } from '../../src/parser/inline/work.ts';
import { domainDiagnostics, spell } from '../../src/validator/validate.ts';
import { generateAst, mulberry32 } from '../helpers/generate-ast.ts';
import { hostileTree } from '../helpers/hostile-tree.ts';
import { writtenClosureFault } from '../helpers/block-closure.ts';
import { shrink } from '../helpers/shrink-tree.ts';
import { withWritingFaults } from '../helpers/writer-seam.ts';

type BlockKind = Document['children'][number]['type'];

function closureProblem(tree: Document, expectValid: boolean, formatted = format(tree)): string | null {
  try {
    return checkClosure(tree, expectValid, formatted);
  } catch (error) {
    return String(error);
  }
}

function checkClosure(tree: Document, expectValid: boolean, formatted: ReturnType<typeof format>): string | null {
  if (validate(tree).status !== formatted.status) return 'validate and format disagree';
  const work = new InlineWork(Infinity);
  const candidate = writeDocument(tree, work);
  if (candidate.status === 'ok') {
    const read = parse(candidate.source);
    if (read.status === 'ok' && isDeepStrictEqual(read.document, tree)) {
      const objection = domainDiagnostics(tree, work)[0];
      if (objection) return 'domain rule rejected the reading: ' + objection.message;
      if (formatted.status !== 'ok') return 'rejected a tree that reads back';
    }
  }
  // The error of a failed spelling is a safety net for a gap between the rules and the writer, and no draw may
  // reach it. Each step has its own: the writer's refusal, the failed reading and the other tree.
  const spelled = spell(tree, new InlineWork(Infinity), undefined, undefined);
  if (spelled.status === 'invalid' && spelled.diagnostics.some(own => formatted.diagnostics.some(told => isDeepStrictEqual(told, own)))) {
    return `no rule gives an error for a spelling that fails at the ${spelled.step} step`;
  }
  if (formatted.status !== 'ok') return expectValid ? 'rejected a constructively valid tree' : null;
  return writtenClosureFault(tree, formatted);
}

for (const generate of [generateAst, hostileTree]) {
  for (const seed of [0x5eed_a57, 7, 11]) {
    test(`${generate.name} obeys the read-back and domain laws, seed ${seed}`, { timeout: 120_000 }, () => {
      const random = mulberry32(seed);
      const draws = generate === hostileTree ? 8000 : 800;
      const writtenKinds = new Map<BlockKind, number>();
      const multilineSpans = new Set<Inline['type']>();
      for (let i = 0; i < draws; i++) {
        const tree = generate(random);
        const result = format(tree);
        if (result.status === 'ok') {
          for (const block of tree.children) writtenKinds.set(block.type, (writtenKinds.get(block.type) ?? 0) + 1);
          walkBlockScopes(tree, block => {
            if (block.type !== 'paragraph') return;
            for (const node of block.children) {
              const content = node.type === 'inlineImage' ? node.alt : 'children' in node ? node.children : undefined;
              if (content?.some(child => child.type === 'softBreak')) multilineSpans.add(node.type);
            }
          });
        }
        const problem = closureProblem(tree, generate === generateAst, result);
        if (problem === null) continue;
        const smallest = shrink(tree, candidate => closureProblem(candidate, generate === generateAst) === problem);
        assert.fail(`${problem} at draw ${i}: ${JSON.stringify(smallest)}`);
      }
      assert.deepEqual([...multilineSpans].sort(), ['deletion', 'em', 'inlineImage', 'link', 'mark', 'metadataSpan', 'strong']);
      if (generate === hostileTree) {
        for (const kind of ['paragraph', 'heading', 'horizontalRule', 'list', 'quoteRegion', 'table', 'container',
          'codeBlock', 'mathBlock', 'commentBlock', 'imageBlock', 'downloadBlock', 'videoBlock', 'audioBlock', 'embedBlock'] as const) {
          assert.ok((writtenKinds.get(kind) ?? 0) > 0, kind);
        }
      }
    });
  }
}

test('shrinking a read-back failure isolates the block and the characters that it needs', () => {
  const tree: Document = { type: 'document', footnotes: [], children: [
    { type: 'container', form: 'lined', containerType: 'T', title: null, children: [
      { type: 'heading', level: 1, children: [{ type: 'em', children: [{ type: 'inlineCode', value: 'x {#a' }] }, { type: 'text', value: '}' }] },
    ] },
  ] };
  // The seam stands for a writer fault: a heading that holds ` {#` anywhere is written as a line the reader refuses.
  const unreadable = (block: DocumentBlock) => block.type === 'heading' && JSON.stringify(block.children).includes(' {#') ? { written: '#' } : undefined;
  const failedReading = (candidate: Document) => withWritingFaults(unreadable,
    () => format(candidate).diagnostics.some(d => d.message === 'the written source fails to parse: empty heading'));
  assert.ok(failedReading(tree));
  const minimal = shrink(tree, failedReading);
  assert.deepEqual(minimal.children, [{ type: 'heading', level: 1, children: [{ type: 'inlineCode', value: ' {#' }] }]);
});
