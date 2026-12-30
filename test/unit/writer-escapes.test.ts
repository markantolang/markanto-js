// The table of spec §6.3, row by row. A canonical source is its own writing, so that each source here checks both
// sides of a row: a backslash that no row gives would be gone in the writing, and one that is missing would read
// otherwise.
import assert from 'node:assert/strict';
import test from 'node:test';

import { format, parse } from '../../src/index.ts';

function writingOf(source: string): string {
  const reading = parse(source);
  assert.ok(reading.status === 'ok');
  const writing = format(reading.document);
  return writing.status === 'ok' ? writing.source : `${writing.status} ${JSON.stringify(writing)}`;
}

const rows: readonly { readonly row: string; readonly canonical: readonly string[] }[] = [
  { row: '`\\` before ASCII punctuation or a line ending',
    canonical: ['a\\\\.', 'a\\\\\nb', 'a\\\\', 'a\\b', 'a\\ b', '`a\\`'] },
  { row: '`*` and `_`: a run with a partner', canonical: [
    '\\*a\\*', '\\*\\*a\\*\\*', '\\_a\\_', '\\*a\\*\\*', '\\*a *b*', '*a* \\*b\\*',
    '2 * 3 * 4', '*a', 'a*', 'a* b*', '*a _b', 'snake_case_name', '** a **', 'a_b_',
    // The escape of a line start takes one character of a run, and the rest of it can pair.
    '\\*\\*\\*a\n\\*\\*\\*', '\\_\\_\\_a\n\\_\\_\\_', 'a\n\\***', '***a\nb',
  ] },
  { row: '`~`: a run of 2 with a partner, a marker, one between letters or digits', canonical: [
    '\\~\\~a\\~\\~', '\\~a~', 'a\\~b', '1\\~2', '\\~\\~a ~~b~~',
    '~~a', 'a ~ b', '~100', '~a b~', 'a ~~~~b~~~~', 'a~~ ~~b',
    '\\~\\~\\~a~ b\\~\\~', 'a~~\n\\~~~b',
  ] },
  { row: '`^`: a marker, or first in an alternative text', canonical: [
    '\\^a^', 'a\\^2^', 'a^2', 'a ^ b', '^a b^', '^^a^^',
    'x ![\\^a](u)', 'x ![\\^^a](u)', 'x ![\\^a^b](u)', 'x ![\\^a][b]\n\n[b]: u', 'x ![a ^b](u)', '[^a](u)', 'x\n[^a](u)', '![^ a',
  ] },
  { row: '`=` and `+`: a run of 2 with a partner', canonical: [
    '\\=\\=a\\=\\=', '\\+\\+a\\+\\+', 'a\\=\\=b\\=\\=c',
    'C++', 'C++ und D++', 'a == b == c', '==a', '=a=', '===a===', 'a==b c==d',
    '\\=\\=a\n\\=\\=\\=', 'a==\n\\===',
  ] },
  { row: '`$`: a run that begins a formula or joins one', canonical: [
    '\\$a$', '\\$\\$a$$', '\\$$a$', '\\$`a`$',
    '$5 and $6', 'US$ 5', '$ a$', '$a $', '$a$1', '$$$a$$$', '$a\nb$',
  ] },
  { row: '`` ` ``: a run that one of the same length follows', canonical: [
    '\\`a`', '\\`\\`a``', '\\`a \\`b`', '\\`a `b`', '`a', '`a``', 'a `` b `',
    // A backslash keeps the last run from opening, not from closing the one before it.
    'a\\`\\`\\`\n\\```',
    // The last backtick of an escaped run joins the code span after it, whose length it adds to.
    '\\`\\`\\`a\\``b`', 'a\\`\\``b` ``` c',
    '\\`a \\`\\`b``',
  ] },
  { row: '`[`: a link, a reference, a definition, a marker', canonical: [
    '\\[a](u)', '\\[a][b]', '\\[a]: /u', '\\[a [b](u)](v)', '\\[^a]',
    '\\[a]\n\n[a]: /u', '[a\\[a]]\n\n[a]: /u', '- \\[x] a', '- \\[ ] a', '> \\[!NOTE]\n> a',
    'a\\[^2^', '\\[^2^ b]', '- a\\[^2^', '[ ^2^', 'a]^2^',
    '[a]', '[a] (b)', '[b]\n\n[a]: /u', '[x] a', 'a [x] b', '- [y] a', '- a [x]', '[!NOTE]', '> [!NOTICE]',
  ] },
  { row: '`[` and `]` in the children of a link and in an alternative text',
    canonical: ['[\\[a\\]](u)', '[a \\[ b](u)', 'x ![a \\] b](u)', '[*\\[*](u)'] },
  { row: '`(` and `[` after a shortcut or a footnote reference', canonical: [
    '[a]\\(b) ![a]\\(b)\n\n[a]: /u', '[a]\\[b] ![a]\\[b]\n\n[a]: /u', '# [a]\\(b)\n\n[a]: /u',
    '[^1]\\(b) [^1]\\[b]\n\n[^1]: n', '| [a]\\(b) |\n| --- |\n\n[a]: /u',
    '[a] (b)\n\n[a]: /u', '**[a]**(b)\n\n[a]: /u', '[a][](b)\n\n[a]: /u', '[b][a](c)\n\n[a]: /u', '[a](/u)(b)',
  ] },
  { row: '`:` after a reference at the start of a paragraph or a line', canonical: [
    '[a]\\: b\n\n[a]: /u', '[a]\\: b\nc\n===\n\n[a]: /u', '[a]\\: b\n: c\n\n[a]: /u', '- [a]\\: b\n\n[a]: /u',
    '> [!NOTE]\n> [a]\\: b\n\n[a]: /u', '[^1]\\: b\n\n[^1]: n', 'a\n[^1]\\: b\n\n[^1]: n',
    'a\n[a]: b\n\n[a]: /u', 'a [a]: b\n\n[a]: /u', '# [a]: b\n\n[a]: /u', '- [ ] [a]: b\n\n[a]: /u',
    '![a]: b\n\n[a]: /u', '[a][]: b\n\n[a]: /u', 'a [^1]: b\n\n[^1]: n', '# [^1]: b\n\n[^1]: n',
    '> a\n>\n> -- [^1]: b\n\n[^1]: n',
  ] },
  { row: '`!` before a link', canonical: [
    '\\![a](u)', 'a\\![a]\n\n[a]: /u', '![a](u) b', 'a! [a](u)', '!\\[a](u)', '![a]', 'a![^1]\n\n[^1]: b',
  ] },
  { row: '`<` before a letter, `/`, `!` or `?`', canonical: [
    'a \\<b>', 'a \\</b>', 'a \\<!-- b', 'a \\<?', '\\<https://a.de>', 'a < b', 'a <3', 'a <- b', 'a <',
  ] },
  { row: '`&` that begins a character reference',
    canonical: ['\\&amp;', '\\&#32;', '\\&#x20;', 'AT&T', 'a & b', '&amp', '&nothing;', '&#;'] },
  { row: '`:` and `.` of an extended autolink', canonical: [
    'http\\://a.de', 'HTTPS\\://a.de', 'ftp\\://a.de', 'www\\.a.de', 'a@b.de c http\\://a.de',
    'http:// a', 'xhttp://a.de', 'mailto:', 'www.', 'awww.a.de', 'a: b',
  ] },
  { row: '`@` of an extended e-mail autolink', canonical: [
    'a\\@b.de', 'a\\@b.c\\@d.e x@y', 'mailto:a\\@b.de', 'xmpp:a\\@b.de/c', 'a\\@b.de c@d.ef', '| a\\@b.de \\| c |\n| --- |',
    'root@localhost', 'a@b', 'a @b.de', 'a@ b.de', '@b.de', 'a@b.d1',
  ] },
  { row: '`:` at a line start', canonical: ['\\:::', 'a\n\\::: b', 'a\n\\: b', '::a', ': a', ':a', 'a\n:b'] },
  { row: '`{` of an ID brace', canonical: [
    '# a \\{#x}', 'a \\{#x}', '# a\n\n\\{#x}', '- # a\n  \\{#x}\n  b', '# a\n\n{#x}\nb', 'a {#x} b', '{#x', 'a{#x}', '# a {x}',
  ] },
  { row: '`|`, `:` and `-` of a delimiter row', canonical: [
    'a|b\n---\\|---', '| a |\n\\| - |', 'a\n\\:-', 'a|b\n:--', 'a\n| - | - |', '| - |',
  ] },
  { row: '`|` in a cell', canonical: ['| a\\|b |\n| --- |\n| `a\\|b` |', 'a|b'] },
  { row: '`#` at a line start and at the end of a heading', canonical: [
    '\\# a', '\\#', '\\###### a', 'a\n\\## b', '#a', '####### a', 'a # b',
    '# a \\#', '# a \\##', '# \\#', '# a#', '# # a', '# a # b',
  ] },
  { row: '`>` at a line start', canonical: ['\\> a', '\\>a', 'a\n\\> b', 'a > b'] },
  { row: '`-`, `+` and `*` at a line start', canonical: [
    '\\- a', '\\+ a', '\\* a', '\\-', 'a\n\\- b', 'a\n\\+', '-a', '- -a', '+1', 'a - b',
    '\\---', '\\***', '\\- - -', 'a\n\\***', 'a\n\\--', 'a\n\\-', '--', '--a', '-- a',
  ] },
  { row: '`-` of a credit', canonical: ['> a\n>\n> \\-- b', '> a\n>\n> -- b', '> a\n>\n> --b', 'a\n\n-- b'] },
  { row: '`=` and `_` of a line', canonical: ['a\n\\===', 'a\n\\=', '===', '\\___', '\\_ _ _', 'a\n\\___', 'a\n= b', '__'] },
  { row: '`.` and `)` after digits', canonical: [
    '1\\. a', '1\\) a', '123456789\\. a', 'a\n1\\. b', 'a\n2\\) b', '1\\.', '1.a', '1234567890. a', 'a 1. b', '1.5 a',
  ] },
  { row: '`` ` `` and `~` of a fence', canonical: ['\\```', '\\~~~', 'a\n\\```', '``', '~~', 'a ``` b'] },
];

for (const { row, canonical } of rows) {
  test(`§6.3 ${row}`, () => {
    const actual = canonical.map((source) => writingOf(source));
    assert.deepEqual(actual, canonical.map((source) => source + '\n'));
  });
}
