// Writings that no example of the specification states: what stands together so that one rule of chapter 6 changes what
// another gives, faults that random sources found, and the limits of the work.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Document } from '../../src/ast.ts';
import { format, parse } from '../../src/index.ts';

function treeOf(source: string): Document {
  const reading = parse(source);
  assert.ok(reading.status === 'ok');
  return reading.document;
}

function writingOf(source: string): string {
  const writing = format(treeOf(source));
  return writing.status === 'ok' ? writing.source : writing.status;
}

function assertWritten(cases: Readonly<Record<string, string>>): void {
  for (const [source, written] of Object.entries(cases)) assert.equal(writingOf(source), written, source);
}

function assertCanonical(...sources: string[]): void {
  for (const source of sources) assert.equal(writingOf(source), source);
}

test('a text beside a construct is escaped where the run of the construct could pair with it', () => {
  assertWritten({
    // The opening `==` can close as well, so that the run in the word before it has a partner.
    'a==&#97;==字&#46;==': 'a\\=\\=a==字.==\n',
    'a++&#97;++字&#46;++': 'a\\+\\+a++字.++\n',
    '*a*\\*': '*a*\\*\n',
    '*a\\**': '*a\\**\n',
  });
  // The run of a construct ends before the escaped one of a text, so that a letter after that puts it in no word.
  assertCanonical('==a:\\=\\=b.c==\\=\\=x\n', '~~a:\\~\\~b.c~~\\~\\~x\n');
});

test('a run has no partner across the brackets of a link or of an image (§6.3)', () => {
  assertCanonical(
    '*[a*](/u)\n',
    '[*a](/u)*\n',
    '_[a_](/u)\n',
    '[\\*a\\*](/u)\n',
    '\\*[a*](/u) b\\*\n',
    '*![a*](/u)\n',
    '![\\*a\\*](/u)\n',
    '[*a ![b*](/u) c](/v)\n',
    '[\\*a ![b*](/u) c\\*](/v)\n',
    '*[https://b.de/>c*](https://b.de/>c*)\n',
    '==[a==](/u)\n',
    '[==a](/u) b==\n',
    '[\\=\\=a\\=\\=](/u)\n',
    '[*a](/u)[b*](/v)\n',
    '[*a][b] c*\n\n[b]: /u\n',
    // The label of a shortcut reference stands as stored, and its runs are none for those outside.
    '*[a*]\n\n[a*]: /u\n',
    '[*a] b*\n\n[*a]: /u\n',
    // The label of a footnote reference is no place for a run either.
    '*[^a*]\n\n[^a*]: b\n',
    '[^*a] b*\n\n[^*a]: b\n',
    // A link without brackets around its text has none to keep a run in.
    '\\*https://a.de b\\*\n',
  );
});

test('a run of 2 `=` in a link does not close the one before it for a link that stands bare (§4.2)', () => {
  assertCanonical('==a [==b==](/u) <https://c.de/d==> e==\n');
});

test('a run of 2 `+` begins after an escaped `+` and after the `+` that ends a link (§4.2)', () => {
  assertCanonical('\\+++<ftp://a++> b++\n', '\\+++www\\.a.b c++\n', '++<ftp://a++>++ ftp://b++\n');
});

test('a run that a line start escapes keeps its length for the rows of the other runs', () => {
  assertCanonical('\\~~~\n', '\\```\n', 'a\\`\\`\\`\n\\```\n', 'a``\n\\```\n', '\\***\n');
});

test('links and constructs choose in the order of the document (§6.2 rules 3 and 5)', () => {
  assertWritten({
    '<https://a.de><https://b.de>': 'https://a.de<https://b.de>\n',
    '<https://a.de><https://b.de><https://c.de>': 'https://a.de<https://b.de>https://c.de\n',
    '<https://a.de>)<https://b.de>': 'https://a.de)<https://b.de>\n',
    '<a@b.de><c@d.de>': 'a@b.de<c@d.de>\n',
    '<a@b.de><https://c.de>': 'a@b.de<https://c.de>\n',
    // Before a `[`, a bare link would go on: the later link has no form that begins with `<`.
    '<https://a.de>[www.b.de](http://www.b.de)': '<https://a.de>[www.b.de](http://www.b.de)\n',
    // A `<` ends the first also behind a delimiter, and whitespace lets both stand bare.
    '**<https://a.de>**<https://b.de>': '**https://a.de**<https://b.de>\n',
    '<https://a.de>~<a@b.de>': 'https://a.de~<a@b.de>\n',
    '<https://a.de> <a@b.de>': 'https://a.de a@b.de\n',
    // The first cannot stand bare after a letter, so that the second can.
    'x<https://a.de><https://b.de>': 'x<https://a.de>https://b.de\n',
    // The later link would have the `<` before it escaped if it stood bare, and a bare link goes on through a backslash.
    '<https://a.de>\\<https://b.de': 'https://a.de<<https://b.de>\n',
    '<https://a.de>\\<!https://b.de/>c': 'https://a.de<\\![https://b.de/>c](https://b.de/>c)\n',
    // The later address would belong to the text that the earlier one is found in.
    'a@b.de.<c@d.de>': 'a@b.de.<c@d.de>\n',
    '<https://a.de><a@b.de><c@d.de>': 'https://a.de<a@b.de>c@d.de\n',
    '_<a@b.de><c@d.de>': '_<a@b.de>c@d.de\n',
    // A bracket is escaped before the `[` of the link after it, and one that stays open holds no bare link.
    '\\[<https://a.de> ][www.b.de](http://www.b.de)': '\\[https://a.de ][www.b.de](http://www.b.de)\n',
    '\\[<https://a.de> ]https://b.de/>c': '\\[https://a.de ][https://b.de/>c](https://b.de/>c)\n',
    '\\[<https://a.de>': '[<https://a.de>\n',
  });
  // A construct after the link gives way, and one before it does not.
  assertCanonical('https://a.de.*<b> _c_\n', '*c* <https://a.de>.\\*<b> *d*\n', 'https://a.de*_b_\n', '*b* <https://a.de>\\* c\n');
  assertCanonical('https://a.de__*__\n', 'https://a.de__*~__\n', 'https://a.de*_*<https://b.de>*_\n', '<https://a.de>==b==\n');
  // A construct before a link takes its first spelling again once the link does not stand bare.
  assertCanonical('https://a.de/_* \\__**https://b.de**\n', '\\*<https://a.de>\\***https://b.de**\n');
  // The address holds a run that has a partner in a text, in a construct before it, or in another address.
  assertCanonical('<_a@b.de>._ c\n', '*_<_a@b.de>_*\n', '_a@b.de <x_@b.de>\n', '_a@b.de *c*\n');
  // A run inside a word has no partner of its own.
  assertCanonical('a@b.de==x_==\n', '==_a@b.de==x\n');
  // A `_` directly after a domain belongs to it, unless it is the last character of the text.
  assertCanonical('<https://a.de>_ b\n', 'https://a.de_\n', 'https://a.de/_ b\n', '~~https://a.de~~\n');
  // A backslash at the end of an address escapes nothing.
  assertCanonical('https://a.de/\\<\n', 'https://a.de/\\*\n');
  // What only a text or a bracket keeps from standing bare changes no link after it, nor a `*` beside that.
  assertCanonical('[<https://a.de> b]a@b.de*! https://c.de* x\n', 'x<a@b.de>!c@d.de*! https://c.de* x\n');
  assertCanonical('_a@b.de ~~<https://c.de>~~!_www.d.de\n');
  assertCanonical('<_a@b.de>_c@d.de _\\![https://e.de/>f](https://e.de/>f)_https://g.de\n');
});

test('a link stands bare where it and what is beside it read back (§6.2 rule 5)', () => {
  assertCanonical('https://a.de\n', 'a www.b.de c\n', 'a@b.de\n', '*https://a.de* b\n', '<https://a.de>b\n', 'xmpp:a@b.de\n');
  assertWritten({
    '[www.a.de](http://www.a.de)': 'www.a.de\n',
    'a<https://b.de>': 'a<https://b.de>\n',
    '[a@b.de](mailto:a@b.de)': 'a@b.de\n',
    '[https://a.de](https://a.de "t")': '[https://a.de](https://a.de "t")\n',
  });
  // The target of an address without an `@`.
  assertCanonical('a [b.de](mailto:b.de)\n', '<mailto:b.de>\n', '<xmpp:b.de>\n', '[b.de](mailto:b.de) c@d.ef\n');
  // The reader would find an address that starts earlier, or one with another target.
  assertCanonical('mailto:<a@b.c>\n', '[xmpp:x@y.z](mailto:xmpp:x@y.z)\n');
  // The end of a link leaves out an `&`, letters and a `;` as a whole, but no `&` before anything else.
  assertCanonical('ftp://a&a;\n', '*ftp://a&a;.&B;* b\n', '<ftp://a>&a\n', '<ftp://a>&1;\n', '<ftp://a>\\&amp;\n');
});

test('a link does not stand bare where the delimiter directly before it would not read back then (§6.2 rule 5)', () => {
  // After a `.`, a `*` closes before a `<` or `[` and not before a letter.
  assertCanonical('*.*<https://a.de>\n', '*.*[www.b.de](http://www.b.de)\n', '*.*<a@b.de>\n', '*a*https://a.de\n');
});

test('a list takes another bullet than the list before it, and than one that makes a thematic break of an item', () => {
  assertCanonical('- a\n\n* b\n\n- c\n', '1. a\n\n2) b\n\n3. c\n', '* - -\n', '- -*-\n', '- ***\n', '- a\n- - b\n');
  // The first item of a list that begins an item gives the item its first line, with the same bullet only.
  assertCanonical('- - a\n  - -\n', '- - ***\n');
  // The first line of a paragraph, a heading or a term counts.
  assertCanonical('* --\n  a\n', '* --\n  a\n  ---\n', '* --\n  : a\n');
  assertWritten({ '* a\n\n- b': '- a\n\n* b\n', '+ a\n\n  b\n+ c': '- a\n\n  b\n\n- c\n' });
});

test('the length of a colon fence counts the containers without a header inside it', () => {
  assertCanonical(
    '::: a\n::: b\nx\n:::\n:::\n',
    ':::: a\n:::\nx\n:::\n::::\n',
    '::::: a\n::::\n:::\nx\n:::\n::::\n:::::\n',
    '- :::: a\n  :::\n  x\n  :::\n  ::::\n',
    ':::: a\n[^1]: :::\n    x\n    :::\n::::\n',
    ':::: a\nb\n: :::\n  x\n  :::\n::::\n',
  );
  // One whose opener stands on a line that opens a block quote or a list item closes nothing (§3.2).
  assertCanonical(
    '> ::: a\n> - :::\n>   x\n>   :::\n> :::\n',
    '- ::: a\n  1. > :::\n     > x\n     > :::\n  :::\n',
    '[^1]: ::: a\n    - [^2]: :::\n          x\n          :::\n    :::\n',
    'a\n: ::: b\n  > :::\n  > x\n  > :::\n  :::\n',
    ':::: a\n- # b\n  :::\n  x\n  :::\n::::\n',
  );
});

test('a blank line ends an HTML block before the closer of a container (§3.2 rule 6, §3.3 rule 4)', () => {
  assertCanonical(
    '- :::\n  <div>\n\n  :::\n',
    '> :::\n> <b>\n>\n> :::\n',
    '[^1]: :::\n    <div>\n\n    :::\n',
    'a\n: :::\n  <div>\n\n  :::\n',
    'Note\n___\n\n<div>\n\n___\n',
    '::::\n:::\n<div>\n\n:::\n::::\n',
    // The block ends on a line of its own, or with the item that holds it.
    ':::\n<!-- a -->\n:::\n',
    ':::\n- <div>\n:::\n',
  );
});

test('the blank lines of a footnote definition in a block quote or an alert are indented (§3.4 rule 3)', () => {
  assertCanonical(
    '> [^1]: a\n>     \n>     b\n',
    '> [^1]: ```\n>     a\n>     \n>     b\n>     ```\n',
    '> [^1]: - a\n>     \n>       b\n>     \n>     - ```\n>       c\n>     \n>       ```\n',
    '> [^1]: a\n>     \n>     : b\n>     \n>       c\n',
    '> [^1]: [^2]: a\n>         \n>         b\n>     \n>     c\n',
    '> [^1]: :::\n>     <div>\n>     \n>     :::\n',
    '> [^1]: <div>\n>     \n>     <!-- a\n>     \n>     -->\n',
    // In an item of the quote, and with a quote or an item inside it.
    '> - a\n>\n>   [^1]: b\n>       \n>       c\n>\n> - d\n',
    '> [^1]: > a\n>     >\n>     > b\n>     \n>     c\n',
    '> [^1]: - [^2]: a\n>           \n>           b\n>     \n>     - c\n',
    '[^1]: > [^2]: a\n    >     \n    >     b\n\n    c\n',
    'a\n: > [^1]: b\n  >     \n  >     c\n',
  );
  assertWritten({
    '> [!NOTE]\n> [^1]: a\n>     # b': '> [!NOTE]\n>\n> [^1]: a\n>     \n>     # b\n',
    '> [^1]: :::\n>     <div>': '> [^1]: :::\n>     <div>\n>     \n>     :::\n',
  });
  // After the footnote and without a quote around it, a blank line has no indentation of its own.
  assertCanonical('> [^1]: a\n>\n> # b\n', '[^1]: a\n\n    # b\n', '- [^1]: a\n\n      # b\n');
});

test('a line of spaces in a code block of an item keeps the spaces beyond the content of the item', () => {
  assertCanonical(
    '- ```\n    \n  ```\n',
    'a\n: ```\n     \n\n  ```\n',
    '> - ```\n>    \n>   ```\n',
    '> [^1]: ```\n>       \n>     \n>     ```\n',
  );
});

test('a `[` that would begin a definition at a line start is escaped (§6.3)', () => {
  assertCanonical(
    '\\[`a]: /u`\n',
    '- \\[`a]: /u`\n',
    '> [!NOTE]\n> \\[`a]: /u`\n',
    '[^1]: \\[`a]: /u`\n',
    'a\n: \\[`a]: /u`\n',
    '[a]: /u\n\n\\[`b]: /v`\n',
    '\\[`a]: /u`\nb\n===\n',
    '\\[`a]: /u`\n: b\n',
    '\\[ \\[^a^ `b]: c`\n',
    '\\[\\[^`a]: `]\n',
    '\\[https://a.de/]: b\n',
    '\\[^`a]: `\n',
    '- a\n  \\[^`b]: `\n',
    '\\[^[b]: x\n',
  );
  assertWritten({
    // The `^` would begin a superscript once the `[` before it is escaped.
    '[^[^1]\\: x\n\n[^1]: y': '\\[\\^[^1]: x\n\n[^1]: y\n',
  });
  // No definition begins there: it stands inside a line, after other text or a box, or before an ID.
  assertCanonical(
    'a\n[`b]: c`\n',
    'a [^`b]: `\n',
    '- [ ] [`a]: /u`\n',
    '# [`a]: /u`\n',
    '[`a]: /u b`\n',
    '[`a]: /u` {#x}\n',
    '| [^`a]: ` |\n| --- |\n',
  );
});

test('a `<` that would begin an autolink is escaped, also for an address that stands bare in it (§6.3)', () => {
  assertCanonical(
    '\\<1@b>\n',
    '\\<~a@b.de>\n',
    // Another escape, or a link that is written with a `<`, keeps it from one.
    '<\\*a@b.de>\\*\n',
    '<\\*1@b>\\*\n',
    '<1@b\n',
    // The link before the `<` chooses first.
    'https://a.de<~<a@b.de>>\n',
    '\\<1*a*@b>\n',
  );
});

test('the `@` of a text is escaped where the reader would find an address in the texts as they read (§6.3)', () => {
  assertCanonical(
    // The `@` comes before the `<` of an autolink and before a definition, whose destination would hold the `<`.
    '<1\\@b.de>\n',
    '[a]: <1\\@b.de>z\n',
    '\\[a\\@b.de]: /u\n',
    // Each of the two extended autolinks has an escape of its own.
    'http\\://u\\@h.de\n',
    '[http://u\\@h.de]\n',
    'www\\.a\\@b.de\n',
    // The escape of the first `@` gives the `mailto:` to the second.
    'x\\@y.mailto:\\@b.de\n',
    // The period of the first domain counts for the second `@` as well.
    'a\\@.b\\@a\n',
    // A character that is written as a reference is part of the address, and so is what runs of delimiters cut.
    '*a.*&#x62;\\@c.de\n',
    'a_b\\@c.de *d*\n',
    '# a\\@b.de {#x}\n',
    '> a\n>\n> -- a\\@b.de\n',
  );
});

test('a word has each `@` of its texts escaped, or none (§4.7)', () => {
  assertCanonical(
    // The reader would find one address in the first word, and none in the second.
    'x\\@y.de/z\\@a z@a\n',
    'x\\@y.de\nz@a\n',
    // The reader would find the bare address, with another target.
    'mailto:\\@b@c.de\n',
    // A tab and a line ending in a text end a word, and a no-break space does not.
    'x\\@b.c\tz@a\n',
    'x\\@b.c&#xA;z@a\n',
    'x\\@b.c&#xD;z@a\n',
    'x\\@b.c\u00a0z\\@a\n',
    // A character of two code units before the `@`.
    '😀a\\@b.c\n',
  );
});

test('an address does not stand bare directly after a `++`, which cmark-gfm reads as a part of it (§6.2 rule 5)', () => {
  assertCanonical('++<a@b.de>++\n', '++x++<a@b.de>\n', '++<mailto:a@b.de>++\n', '++a b@c.de++\n', '++*a@b.de*++\n', '==a@b.de==\n');
});

test('no `@` is escaped in a link or in the label of a footnote reference, where the reader looks for no address (§6.3)', () => {
  assertCanonical(
    '[*a@b.de* ![c@d.ef](v)](u)\n',
    '![*a\\@b.de*](u) c\n',
    '[^a@b.de]\n\n[^a@b.de]: x\n',
    '<m video>[a@b.de](u)</m>\n',
  );
});

test('a text with an `@` stands beside a bare address where both read back (§6.2 rule 5, §6.3)', () => {
  assertWritten({ '<b@c.de>@x.de': 'b@c.de\\@x.de\n', 'a\\@b@c.de': 'a@b@c.de\n' });
  assertCanonical(
    'a\\@b.de,c@d.ef,g\\@h.ij\n',
    // An address gives way to the one beside it that keeps it from reading back, with the escapes between them as they
    // are without it.
    'x a<b@c.de>b@c.de<b@c.de>\n',
    'b@c.de\\@x.yz\\@xmpp:h@i.jk/l<m.n@o.p>\n',
    // The first address of the text gives way alone: the last reads back once that is no part of the text.
    'a-<xmpp:h@i.jk>b@c.de\\@a/m.n@o.p\n',
  );
});

test('a blank line follows an HTML block that one of its own lines has ended (§6.1 rule 1)', () => {
  assertCanonical(
    '- <!-- a -->\n\n- b\n',
    '> - <?a?>\n>\n> - b\n',
    '[^1]: - <!-- a\n        b -->\n\n      - c\n',
    'a\n\n: - <pre>a</pre>\n\n  - b\n',
    '- <!-- a\n- b\n',
    '1. - <pre>\n2. b\n',
    '- <!-- a\n- b\n\n  c\n',
    '- <!-- a\nb\n',
    '-\n    <!-- a\n- b\n\n  c\n',
    '> <!-- a\n\nb\n',
    // The value begins with a tab, or with spaces and a tab.
    '-\n  \t<?\nb\n',
    '1.\n   \t<!-- a\n2. b\n',
    'a\n:\n   \t<?\n: b\n',
    '-\n  \t<?a?>\n\nb\n',
  );
});

test('the blank line that ends a footnote definition in a block quote ends an HTML block in it (§6.1 rule 1.1)', () => {
  assertCanonical(
    '> - [^a]: <?\n>\n> - b\n',
    '> [^a]: <?\n>\n> b\n',
    '> [^a]: - <?\n>\n> b\n',
    '> [!NOTE]\n>\n> [^a]: <?\n>\n> b\n',
    '> [^a]: [^b]: <?\n>     \n>     c\n',
    '- > [^a]: <?\n  >\n  > b\n',
    '> [^a]: <?\n>\n> -- b\n',
    // Outside a block quote the blank line would belong to both.
    '[^a]: - <?\n    - b\n',
    '[^a]: <?\nb\n',
  );
});

test('no line `>` stands before an attribution where it would belong to an HTML block (§3.6 rule 1)', () => {
  assertCanonical(
    '> - <?\n> -- a\n',
    '> a\n> : <?\n> -- b\n',
    // The end of the block quote in the item ends the HTML block.
    '> - > <?\n>\n> -- a\n',
    '> - <?a?>\n>\n> -- a\n',
  );
});

test('two definitions follow each other where the blank line between them makes nothing loose (§6.1 rule 1.3)', () => {
  assertCanonical(
    '[a]: /u\n[b]: /v\n\nc\n',
    '> [a]: /u\n> [b]: /v\n',
    '> [!NOTE]\n>\n> [a]: /u\n> [b]: /v\n',
    '[^1]: [a]: /u\n    [b]: /v\n',
    '::: x\n[a]: /u\n[b]: /v\n:::\n',
    '- [a]: /u\n  [b]: /v\n',
    '- [a]: /u\n\n  [b]: /v\n',
    'a\n: [b]: /u\n  [c]: /v\n',
    'a\n\n: [b]: /u\n\n  [c]: /v\n',
  );
});

test('a blank line separates two details of a loose item, but after an open HTML block (§3.5 rule 6)', () => {
  assertCanonical(
    'a\n\n: b\n\n: c\n',
    'a\n\n:\n\n: b\n',
    'a\n\n: <!--\n: b\n',
    'a\n\n: > <!--\n\n: b\n',
    'a\n: b\n: c\n',
  );
});

test('a paragraph that begins with a tag goes on from the definition before it (§6.1 rule 1)', () => {
  assertCanonical(
    '[a]: /u\n</b>\n',
    '- [a]: /u\n  <b>\n',
    '> [a]: /u\n> <b>\n',
    '[^1]: [a]: /u\n    <b>\n',
    'a\n: [a]: /u\n  <b>\n',
    '[a]: /u\n<b>\nc\n===\n',
    '[a]: /u\n<b>\n: c\n',
    '[a]: /u\n    <div>\n',
    '- [a]: /u\n      <!-- a -->\n',
    // Its paragraph has no line that these would underline or define.
    '- [a]: /u\n  ===\n',
    '- [a]: /u\n  : b\n',
    // No HTML block begins there, also after a blank line.
    '[a]: /u\n\n<b> c\n',
    '[a]: /u\n\n# <b>\n',
    '[a]: /u\n\n<https://a.de>b\n',
  );
});

test('a line that would begin a block and whose first character is no text is indented (§6.1 rule 2)', () => {
  assertCanonical(
    '- a\n      <div>\n',
    '> a\n>     <!-- b -->\n',
    '[^1]: a\n        <div>\n',
    'a\n: b\n      <div>\n',
    '> [!NOTE]\n>     <div>\n',
    'a\n    <div>\nb\n===\n',
    'a\n    <div>\n: b\n',
    '> a\n>\n> -- b\n>     <div>\n',
    'a\n    <div> {#x}\n',
  );
  // Each line of a tag that would begin a block, and none that would not.
  const values = ['>', '# b', '#', ':::', '~~~', '```', '- b', '+ b', '* b', '1. b', '01) b', ': b', ':', '***', '- - -',
    '___', '=', '--', '<div', '[^b]:'];
  assertCanonical(...values.map((value) => `x <a title="\n    ${value}\n">\n`));
  const others = ['#b', '::', '~~', '```b`', '-b', '+', '2. b', '1.', ':b', '= b', '<b', '[b]:', '[^b c]:'];
  assertCanonical(...others.map((value) => `x <a title="\n${value}\n">\n`));
  assertCanonical('a|b <c title="\n    -|-\n">\n', 'a <c title="\n-|-\n">\n');
});

test('the box of a task item and the `-- ` of an attribution are a part of the first line (§6.3)', () => {
  assertCanonical(
    // A thematic break.
    '> a\n>\n> -- \\-\n',
    '> a\n>\n> -- \\- -\n',
    '- [x] - - -\n',
    // The header row of a table: the cells of the whole line count.
    '- [x] |\n  \\|-\n',
    '- [x] |a\n  |-\n',
    '- [x] |a\n  -\\|-\n',
    '> a\n>\n> -- |\n> \\|-\n',
    '> a\n>\n> -- |a\n> |-\n',
    // Its delimiter row, an HTML block and a block-ID line.
    '- [a]: /u|b\n  [x] |-|-\n',
    '- [a]: /u\n  [x] <div>\n',
    '- [a]: /u\n  [x] {#x}\n  b\n',
    // A math block.
    '- [ ] $$a\n  b$$\n',
  );
});

test('the first line of an alert goes on with the paragraph of its marker (§3.8 rule 2)', () => {
  assertCanonical('> [!NOTE]\n> \\===\n', '> [!NOTE]\n> \\: a\n', '> [!NOTE] a|b\n> \\|-|-\n');
});

test('a line `{#a}` is escaped only where a block-ID line could stand (§3.1 step 1)', () => {
  assertCanonical(
    // It goes on with an open paragraph.
    '> [!NOTE]\n> {#a}\n> b\n',
    '- [x]: /u\n  {#a}\n  b\n',
    // The box of the task item stands before it.
    '- [ ] a\n- [x] {#a}\n  b\n',
    // The line before it is blank after its block quote markers.
    '- a\n  >\n  {#a}\n  b\n',
    '- a\n  > >\n  {#a}\n  b\n',
    '- a\n  > <!--\n  >   \n  {#a}\n  b\n',
    // These are not blank: another marker stands in them.
    '- >\n  \\{#a}\n  b\n',
    '- a\n  > - >\n  \\{#a}\n  b\n',
    '- a\n- \\{#a}\n  b\n',
    '- # a\n  -\n  \\{#a}\n  b\n',
  );
});

test('the term of a later item follows the item before it, not the block before the list (§6.3)', () => {
  assertCanonical('[a]: /u\n\nb\n: <!--\n:--\n: c\n', '[a]: /u|b\n\nc\n: <!--\n|-|-\n: d\n', 'a\n: b\n\n\\: c\n: d\n');
});

test('the box of a task item alone on its line is a term for a `:` after it (§3.5 step 2)', () => {
  assertCanonical(
    '- [ ] \n\n  \\: a\n',
    '- [b]: /u\n  [x] \n\n  \\: a\n',
    '- [ ] \n\n  \\: a\n  b\n  ===\n',
    '- [ ] \n\n  \\: a\n  : b\n',
    '- [ ] : a\n',
    '- [ ] \n\n  # a\n\n  : b\n',
    // The lines after it go on with no definition.
    '- [a]: /u|b\n  [x] \n\n  |-|-\n',
  );
});

test('an HTML block that begins with spaces stands on the line after a marker (§6.1 rule 6)', () => {
  assertCanonical(
    '-\n    <div>\n',
    '1.\n     <div>\n',
    '> -\n>    <div>\n',
    '- -\n     <div>\n',
    '[^1]:\n     <div>\n',
    'a\n:\n    <div>\n',
    '- # a\n  -\n     <div>\n',
    '-\n  \t<div>\n',
    '1.\n   \t<div>\n',
    'a\n:\n  \t<div>\n',
    '> [^1]:\n>     \t<div>\n',
  );
});

test('a list before an HTML block that begins with spaces has its content to the right of that (§6.1 rule 6)', () => {
  assertCanonical(
    '-  a\n\n  <div>\n',
    '-   a\n-   # b\n    - c\n\n   <div>\n',
    '1. a\n\n  <div>\n',
    '1.  a\n\n   <div>\n',
    '- a\n\n <div>\n',
    'a\n:   b\n\n   <div>\n',
    '- -  a\n\n    <div>\n',
    '> -  a\n>\n>   <div>\n',
    '-  [ ] a\n\n  <div>\n',
    // An item that begins with such a block has it 1 column after its marker (rule 6.1).
    '-\n   <div>\n-   b\n\n   <p>\n',
    '1.\n    <div>\n2.  b\n\n   <p>\n',
    '-\n   <div>\n\n  b\n\n-   c\n\n   <p>\n',
    'a\n:\n   <div>\n:   b\n\n   <p>\n',
    '[^1]: -\n       <div>\n    -   b\n\n       <p>\n',
    // An ID line ends the list.
    '- a\n{#x}\n\n  <div>\n',
  );
});

test('the box of a task item stands alone where only the blank line after it makes the list loose (§6.1 rule 8.5)', () => {
  assertCanonical(
    '- [ ] \n\n  a\n',
    '- [ ] \n\n  ![a](u)\n',
    '- [ ] \n\n  # a\n',
    '- [a]: /u\n  [b]: /v\n  [x] \n\n  c\n',
    '> - [ ] \n>\n>   a\n',
    '- - [ ] \n\n    a\n',
    '- [ ] \n\n  \\# a\n',
    // Another blank line makes it loose.
    '- [ ] a\n\n  b\n',
    '- [ ] a\n\n- b\n',
    '- [a]: /u\n  [b]: /v\n  [ ] c\n\n- d\n',
  );
});

test('a definition that would read as a footnote definition goes on from the line before it (§6.1 rule 10)', () => {
  assertCanonical(
    '[a]: /u\n    [^b]: /v\n',
    '> [!NOTE]\n>     [^b]: /v\n',
    '- [a]: /u\n      [^b]: /v\n',
    '[^1]: [a]: /u\n        [^b]: /v\n        [^c]: /w\n',
    'a\n: [a]: /u\n      [^b]: /v\n',
    // These are no footnote definitions.
    '[^]: /u\n',
    '[^a b]: /u\n',
    '[a]: /u\n[^b\\]c]: /v\n',
  );
});

test('a further line of a label on which a block would begin is indented (§6.1 rule 10)', () => {
  const lines = [': b', '- b', '1. b', '# b', '> b', '<div>', '::: b', '```', '***', '-', '===', '| - |'];
  assertCanonical(...lines.map((line) => `[a\n    ${line}\nc]: /u\n`));
  const others = ['b', '-b', '2. b', '<b>', '{#x}', '| - | - |'];
  assertCanonical(...others.map((line) => `[a\n${line}\nc]: /u\n`));
  assertCanonical(
    '- [a\n      - b]: /u\n',
    '> [a\n>     : b]: /u\n',
    '[^1]: [a\n        # b]: /u\n',
    'a\n: [b\n      # c]: /u\n',
    '[a]: /u\n[b\n    - c]: /v\n',
  );
});

test('a line with an ID is no thematic break and no setext underline', () => {
  assertCanonical('a\n*** {#x}\n', 'a\n--- {#x}\n');
});

test('an attribute of a metadata span is quoted by what its value holds (§5.2)', () => {
  assertCanonical(
    '<m data-x=a>b</m>\n',
    '<m data-x="a b">c</m>\n',
    '<m data-x=\'a"b\'>c</m>\n',
    '<m data-x="a\'b&quot;c">d</m>\n',
    '<m data-x="a/">b</m>\n',
    '<m data-x=a/ data-y=b>c</m>\n',
  );
  assertWritten({ '<m data-x="a">b</m>': '<m data-x=a>b</m>\n' });
});

test('a variation selector alone in its text stands after the character before it (§4.5)', () => {
  assertCanonical('*a*\uFE0E*b*\n', '**字**\uFE00\n');
});

test('a backslash before a space escapes it for the scan of a superscript (§4.3)', () => {
  assertCanonical('\\^a\\ b^\n');
});

test('U+FEFF at the start of the text is a reference, and nowhere else (§2.3)', () => {
  assertCanonical('&#xFEFF;a\n', 'a\uFEFF\n', '# \uFEFFa\n');
});

test('an empty document has an empty writing', () => {
  assert.equal(writingOf(''), '');
  assert.equal(writingOf('\n\n'), '');
});

test('the budget holds for the tree and for the reading of the writing', () => {
  const document = treeOf('> > a');
  assert.deepEqual(format(document, { maxFrames: 2 }),
    { status: 'resource', message: 'the blocks nest deeper than maxFrames (2)' });
  assert.deepEqual(format(document, { maxSourceBytes: 5 }),
    { status: 'resource', message: 'the source of 6 bytes exceeds maxSourceBytes (5)' });
  assert.equal(format(document, { maxFrames: 4 }).status, 'ok');
});

test('the search for the delimiters of a paragraph ends at its limit', () => {
  // Nine emphases with a writing that takes 135,233 looks.
  assertWritten({ '__*!**!**!*!*!*!*!*!*;******!**!*!*!__': '**_!__!__!_!*!*!*!*!*;*\\**___!__!_!*!**\n' });
  // Ten with a writing that would take 342,069.
  assert.deepEqual(format(treeOf('__*!*!*!*!*!*!*!*!*!*_*!****__a_**!*!*__')), {
    status: 'resource',
    message: 'the delimiters of a paragraph take more work than the writer does for its length',
  });
});

test('a thematic break is `---`, but `***` first in the document and in an item or a details (§6.1 rule 4)', () => {
  assertCanonical('***\n\n---\n', '***\n{#a}\n\n---\n{#b}\n', '> ---\n>\n> a\n>\n> ---\n',
    '::: tip\n---\n:::\n', '- ***\n', '- a\n  ***\n', '1. a\n\n   ***\n', 'a\n: ***\n', 'a\n: b\n  ***\n', '- > ---\n',
    '[^a]\n\n[^a]: ---\n', '[a]: /u\n\n---\n\n[a]\n');
  assertWritten({ '---': '***\n', 'a\n***\n___': 'a\n\n---\n\n---\n', '- - -\n* * *': '***\n\n---\n' });
});

test('the brackets of a text are compared with the definitions without the escapes of either (§6.3)', () => {
  assertWritten({ 'x [a\\~b]: z\n\n[a~b]: /u': 'x \\[a\\~b]: z\n\n[a~b]: /u\n' });
  assertCanonical(
    '\\[a]: \\<1@b>z\n',
    'x \\[a\\~b]: z\n\n[a\\~b]: /u\n',
    'x \\[a\\`b] z`\n\n[a\\`b]: /u\n',
    'x \\[a\\^b^]\n\n[a\\^b^]: /u\n',
    // The `^` could begin a superscript only once both brackets before it are escaped.
    'x \\[\\^\\[a\\~b]c^\n\n[a\\~b]: /u\n',
    'x \\[\\[\\^\\[a]:^\n\n[a]: u\n[\\[\\^\\[a]: v\n',
    // The `|` is escaped last, when the lines are written.
    'x \\[a\n\\|-|\nb]:z\n\n[a \\|-| b]: u\n',
    '[\\[a]](\n\n[a]: u\n',
    'x \\[a\\\\~b]\n\n[a\\\\~b]: /u\n',
    // A label holds at most 999 characters.
    `x [a${' '.repeat(999)}]\n\n[a]: /u\n`,
  );
});

test('a scan for the end of a superscript or a formula skips what a backslash in an address escapes (§4.3, §4.4)', () => {
  assertCanonical(
    '\\$http://a\\`$\n',
    '$$http://a\\$$\n',
    '\\^http://a\\^^\n',
    // Of what follows a link that ends with a backslash, the scan skips a space, but no tab; a marker begins one.
    'x\\^http://a\\ b^\n',
    '<http://a\\>\\~?~\n',
    // The `^` could begin a superscript only once the `[` before it is escaped, as it would begin a definition.
    '\\[\\^x^ `]:u`\n',
    // With the escape of the `^`, the `<` begins no autolink.
    '<\\^x^1@b>\n',
  );
  assertWritten({ '^http://a\\\t^': '^http://a\\\t^\n' });
});

test('a backslash is doubled before a punctuation character and a line ending, and nowhere else (§6.3)', () => {
  assertCanonical(
    // The first and the last character of each range of ASCII punctuation.
    ...Array.from('!/:@[`{~', (character) => `a\\\\${character}b\n`),
    'a\\b\n',
    // In the strings of a node: an info string and a destination, where the character after its last is a `)`.
    '```a\\\\<b\n```\n',
    '[a](/u\\\\)\n',
    // Before the space that a cell and a block ID put after the text.
    '| \\ |\n| --- |\n',
    '\\ {#a}\n',
    // After the escape of another character.
    '\\*^\\*\\x\n',
  );
  assertWritten({
    '\\  \nb': '\\\\\\\nb\n',
    // A link that ends with a backslash stands in brackets before an escaped `*`.
    'www.\\*! g\\*': '[www.\\\\](http://www.\\\\)\\*! g\\*\n',
  });
});

test('a tab at the end of a line is a character reference, and a title may begin with a bracket', () => {
  assertWritten({ 'a\t\nb': 'a&#x9;\nb\n', ':::][\n:::': '::: ][\n:::\n' });
});

test('a `www.` where the reader finds no link is not escaped (§6.3)', () => {
  // After a run of 3, which is no run of 2 (§4.2), and after a character that no autolink follows.
  assertCanonical('===www.a.b\n', '+++www.a.b\n', '``www.a.b\n', 'x``www.a.b\n');
});

test('an address that begins with `www.` stands bare (§6.2 rule 5)', () => {
  assertCanonical(']www.@.o\n');
});

test('a `^` after a `[` begins no superscript and is not escaped (§4.3 step 2)', () => {
  assertCanonical('[^2^\n');
});

test('a `$$` is escaped where the paragraph would read as a math block, and not where no formula would form (§3.7, §4.4)', () => {
  assertCanonical('--a$$\n', '$$a\n', '$$\\ ~~\n', '$$a\n$$b\n', '$\\\n$\n');
  // Over several lines only the math block reads it, and no inline formula.
  assertCanonical('\\$\\$\na\n$$\n', '\\$\\$a\nb\n$$\n');
});

test('a line ending in a destination is a character reference (§6.4 rule 3)', () => {
  assertCanonical('[l](<a&#xA;b>)\n', '[l](<a&#xD;b>)\n', '[l](<&#xD;>)\n');
});

test('an address stands bare in the alt of an image (§6.2 rule 5)', () => {
  assertCanonical('x![a@b.de](u)\n');
});

test('a letter between two delimiters is a reference only where the run beside it would not read back (§6.2, §6.4)', () => {
  assertCanonical(
    '@d.de******w****c**\n',
    '[&#x61;**__w__&#x61;**&#x77;ord](u)\n',
    '==c\\@d.de==&#x63;\n',
    '==a@b.de==&#x63;\n',
    '***a@*&#x63;@*d***\n',
  );
});

test('a paragraph that would begin an HTML block after a heading differs, and format does not throw', () => {
  const document: Document = { type: 'document', children: [
    { type: 'heading', level: 1, children: [{ type: 'text', value: 'a' }] },
    { type: 'paragraph', children: [{ type: 'htmlInline', value: '<!-- b -->' }, { type: 'text', value: 'c' }] },
  ] };
  const result = format(document);
  assert.ok(result.status === 'differs');
  assert.equal(result.block, document.children[1]);
  assert.deepEqual(result.path, [1]);
});

test('a `~` is escaped between a letter and a digit, and not before punctuation (§6.3)', () => {
  assertCanonical('a\\~0\n', 'a\\~9\n', '0\\~z\n', 'a~/\n', 'a~:\n');
});

test('a code span is padded and a superscript escaped where the reader would take a part of them (§4.3, §6.2 rule 4)', () => {
  assertCanonical('`` a` ``\n', '`` `a ``\n', '`  a  `\n', 'a^b\\\\c^\n', 'a^b\\^c^\n', 'a^b\\ c^\n');
});

test('a formula keeps the form that reads back before a digit, with a space at its end and after a `$` (§4.4)', () => {
  assertCanonical('$`x`$0\n', '$`x`$9\n', '$`a `$\n', '$t $\\}$\n');
});

test('the first paragraph after a definition in an item is escaped where a box would begin it (§1.1 item 3)', () => {
  // After a blank line it is a block of its own behind the definition's, which begins no task item.
  assertCanonical('- [a]: u\n  \\[x] b\n', '- [b]: v\n\n  [x]\n');
});

test('the bullets of a line count from the item that begins it (§6.1)', () => {
  assertCanonical('- a\n  - -\n', '- # a\n  - -\n', '- [ ] a\n  - -\n');
});

test('a strong emphasis in an emphasis stands beside a letter without a reference (§6.2 rule 3)', () => {
  assertCanonical('***a***b\n', 'b***a***\n');
});

test('a run of 2 inside a word is the partner of one before it across word characters alone (§4.2)', () => {
  assertWritten({ '==a\\=\\=b': '\\=\\=a\\=\\=b\n' });
});

test('a line feed in a text is a reference, also after the last character of one code unit', () => {
  assertCanonical('\uffff&#xA;b\n', '\u{1F600}&#xA;b\n');
});
