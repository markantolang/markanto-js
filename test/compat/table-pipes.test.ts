import assert from 'node:assert/strict';
import test from 'node:test';
import { marked } from 'marked';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { format, parse } from '../../src/index.ts';

test('micromark and marked cut canonical table headers at the same columns', () => {
  for (const cell of ['a \\\\', 'a\\|b', 'a\\\\\\|b', '`a\\|b`', '$`a\\|b`$', '^a\\|b^', '~a\\|b~',
    '<https://x.org/a\\|b>', '[a\\|b](u\\\\\\|v "t\\\\\\|w")', '<m data-x="a\\\\\\|b">x</m>']) {
    const read = parse('| ' + cell + ' | b | c |\n| --- | --- | --- |\n');
    assert.equal(read.status, 'ok', cell);
    const written = format(read.document);
    assert.equal(written.status, 'ok', cell);
    const reference = fromMarkdown(written.source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children[0];
    assert.equal(reference?.type, 'table', written.source);
    assert.equal(reference.children[0]?.children.length, 3);
    const token = marked.lexer(written.source)[0];
    assert.equal(token?.type, 'table', written.source);
    assert.equal(token.header.length, 3);
  }
});
