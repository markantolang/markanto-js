/**
 * The trees of the test inputs that no canonical writing reads back as, by their kind: the writer writes them as the
 * rules say, and reports `differs`. §7.2 of the specification names the kinds an author can meet, and does not claim
 * that there are no others.
 *
 * Each entry names its item, a source that reads as such a tree and the writing that the rules give. An input that
 * differs without an entry fails the property test, and so does an entry whose writing changes or starts to read back.
 */

export const items = {
  'open-html': 'a fenced container whose last child is an HTML block of the start conditions 1 to 5 that no line of it ' +
    'ends: the closer would be a line of it',
  'tight-item': 'an item of a tight list, or a definition details of a tight definition item, with a child that, ' +
    'without a blank line before it, continues or underlines the paragraph before it',
  'no-bullet': 'a list for which §6.1 rule 8.1 leaves no bullet',
  'indented-html': 'a list or a definition list whose last item is empty, or one to which both parts of §6.1 rule 6 ' +
    'apply, when 1 column is not enough',
  'html-tab': 'an HTML block whose value begins with a tab, or with spaces and a tab, when the tab reaches another ' +
    'column there than in the source, or when the block directly follows a list or a definition list whose ' +
    'last item would take it in',
  'reference-link': 'a shortcut reference or a footnote reference directly before a link written with `[`, when the ' +
    'two would read as one reference or the first as text',
  'footnote-reference': 'a footnote reference whose `[^`, label and `]` match a link reference definition',
  'definitions-task': 'a loose task item that begins with link reference definitions, and either ends with them or goes ' +
    'on with a line that begins an HTML block after a blank line',
  'no-spelling': 'a construct for which §6.4 rule 5 finds no spelling',
} as const;

export interface WritingFault {
  readonly item: keyof typeof items;
  readonly source: string;
  /** What the rules give, and what does not read back. */
  readonly written: string;
}

export const writingFaults: readonly WritingFault[] = [
  { item: 'open-html', source: ':::\n<!--', written: ':::\n<!--\n:::\n' },
  { item: 'open-html', source: '- :::\n  <pre>', written: '- :::\n  <pre>\n  :::\n' },
  { item: 'tight-item', source: 'a\n1. {#x}\n   {#y}', written: 'a\n\n1. \\{#x}\n   \\{#y}\n' },
  { item: 'tight-item', source: '> a\n- {#x}\n  --', written: '> a\n\n- \\{#x}\n  --\n' },
  { item: 'tight-item', source: '- - -| a |\n| - |\n\t:--', written: '- - -| a |\n    | - |\n    | :-- |\n' },
  { item: 'tight-item', source: 'T\n: {#x}\n  c', written: 'T\n: \\{#x}\n  c\n' },
  { item: 'no-bullet', source: '+ ***\n+ - -\n\n- ***\n- * *', written: '+ ***\n+ - -\n\n- ***\n- - -\n' },
  { item: 'indented-html', source: ' -\n    <div>\n\n  <p>', written: '-\n   <div>\n\n  <p>\n' },
  { item: 'indented-html', source: 'T\n :\n     <div>\n\n  <p>', written: 'T\n:\n    <div>\n\n  <p>\n' },
  { item: 'indented-html', source: '- \n   -\n    <div>', written: '- -\n    <div>\n' },
  { item: 'html-tab', source: '>   > \t<div>', written: '> > \t<div>\n' },
  { item: 'html-tab', source: '> -   a\n>\n> \t<p>', written: '> - a\n>\n> \t<p>\n' },
  { item: 'reference-link', source: '[^1][&#x61;](u)\n\n[a]: u\n\n[^1]: x',
    written: '[^1][a](u)\n\n[a]: u\n\n[^1]: x\n' },
  { item: 'reference-link', source: '\\[[a]http://b.c/d_e>\n\n[a]: u',
    written: '[[a][http://b.c/d_e>](http://b.c/d_e>)\n\n[a]: u\n' },
  { item: 'footnote-reference', source: '[^a ]:u\n[^a]:\n[\\^a]', written: '[^a ]: u\n\n[^a]:\n\n[^a]\n' },
  { item: 'definitions-task', source: '- [x]\n\n  [a]:u', written: '- [a]: u\n  [x] \n' },
  { item: 'definitions-task', source: '- [x]\n\n\t[a]:u\n<b>', written: '- [a]: u\n  [x] \n\n  <b>\n' },
  { item: 'no-spelling', source: '*___>_"_*', written: '*_**>*"**\n' },
  { item: 'no-spelling', source: '[<https://a.de>] *___>_"_*', written: '[https://a.de] *_**>*"**\n' },
  { item: 'no-spelling', source: '____.*&#32;a*b_**_~~', written: '__**.* a*b*\\*\\**~~\n' },
  { item: 'no-spelling', source: '**字****&#32;*&#46;*.***', written: '\\**字**** *.*.***\n' },
];
