import assert from 'node:assert/strict';

import type { ParseResult } from '../../src/index.ts';

export function sectionNumbers(citation: string): string[] {
  return citation.split(', ');
}

export function numberedHeading(line: string) {
  return /^#{1,6} (\d+(?:\.\d+)*[a-z]?)\.? (.+)$/u.exec(line);
}

export function specificationHeadings(draft: string, parsed: Extract<ParseResult, { status: 'ok' }>) {
  const lines = draft.split('\n');
  return parsed.document.children.flatMap((block, index) => {
    if (block.type !== 'heading') return [];
    const range = parsed.annotations.forNode(block)?.range;
    assert.ok(range);
    const line = range.start.line;
    const match = numberedHeading(lines[line - 1]!);
    return [{ index, line, section: match?.[1], title: match?.[2] }];
  });
}
