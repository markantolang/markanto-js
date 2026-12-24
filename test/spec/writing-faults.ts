/**
 * The closed list of inputs whose writing chapter 6 of the specification gets wrong: the tree that the reader gives is
 * written as the rules say, and the writing reads as another tree, so that the writer reports `differs` (§7.2).
 *
 * Each entry names the rule at fault, the source and the writing that the rules give. An input that differs without an
 * entry fails the property test, and so does an entry whose writing changes or starts to read back.
 */

export const rules = {
  'closer-in-html': '§3.2 canonical form 6: a container that the source leaves open ends with an HTML block that only ' +
    'a blank line or its own end condition ends, so that the closer becomes a line of the HTML block',
  'tag-at-line-start': '§6.1 rules 1 and 2: a tag at the start of a paragraph line without indentation, or alone on ' +
    'the first line after a definition, begins an HTML block; in the source, the indentation or the definition ' +
    'directly before it kept the tag in the paragraph',
  'indented-html': '§6.1 rules 6 and 8.3: the value of an HTML block begins with spaces, which after a list marker ' +
    'move the content of the item',
  'html-ends-loose-item': '§6.1 rule 1: no blank line follows an HTML block of the start conditions 1 to 5 that ends ' +
    'an item, although the comment has ended and only that blank line makes the list loose',
  'tight-item': '§6.1 rule 1: the blocks of a tight item follow each other without a blank line, also where the ' +
    'second would continue or underline the paragraph before it',
  'no-bullet': '§6.1 rule 8.1: a list after one of `+` whose items begin with `***` and with `- -` has no bullet left',
  'task-box-line': '§6.1 rule 8.5: the box stands on the line of the item\'s first paragraph, also where only the ' +
    'blank line after a box alone on its line makes the list loose, or where the blank line of a loose list ends the ' +
    'definitions before the box',
  'caret-label': '§6.1 rule 10: a link reference definition whose label begins with `^` is written as a footnote ' +
    'definition',
  'footnote-in-quote': '§3.4 canonical form 3: in a block quote, the blank line between two children of a footnote ' +
    'definition is a line `>`, which is no empty line and ends the footnote (§3.4, `blocks.c:929`)',
  'escape-shortens-run': '§6.3 "has a partner": the partners are found without the escapes, but the escape of a line ' +
    'start takes one character of a run, and what is left of it pairs',
  'after-reference': '§6.3: no row escapes a `(`, `[` or `:` of a text directly after a shortcut or footnote reference',
  'caret-after-bracket': '§6.3: no row escapes a `[` of a text directly before a superscript, or a `^` that begins ' +
    'the alt text of an image',
  'no-spelling': '§6.4 rule 5: no choice of delimiters and references reads back, although the source has one: it ' +
    'writes a character as a reference where the rule keeps it',
} as const;

export interface WritingFault {
  readonly rule: keyof typeof rules;
  readonly source: string;
  /** What the rules give, and what does not read back. */
  readonly written: string;
}

export const writingFaults: readonly WritingFault[] = [
  { rule: 'closer-in-html', source: ':::\n<b>', written: ':::\n<b>\n:::\n' },
  { rule: 'closer-in-html', source: ':::\n<div>', written: ':::\n<div>\n:::\n' },
  { rule: 'closer-in-html', source: ':::\n<!--', written: ':::\n<!--\n:::\n' },
  { rule: 'closer-in-html', source: '::: <!--a\n\n![a](b)<div> {#a}<m>___字~\n\n\nAb\n___\n</m>',
    written: '::: <!--a\n![a](b)<div> {#a}<m>___字~\n\nAb\n\n***\n\n</m>\n:::\n' },
  { rule: 'closer-in-html', source: ': [^1]: <m video>~~~>     ___\n字[a]: /u<ab:c>#\r::::</m>\n\n<div>[a]`____',
    written: ': \\[^1]: <m video>~~~>     ___\n字\\[a]: /u<ab:c>#\n\n::: </m>\n<div>[a]`____\n:::\n' },
  { rule: 'closer-in-html', source: '::::\r\r<div>[a]- **-->$*-->[a]---<div>\n|-|',
    written: ':::\n<div>[a]- **-->$*-->[a]---<div>\n|-|\n:::\n' },
  { rule: 'closer-in-html', source: '::: ~$|-|<!--~~Ab\n___\n{#a}\v\n\n> [!NOTE]\n> ^:::\n</m> \r\n<div>[^1]: ',
    written: '::: ~$ |-|<!--~~Ab\n***\n\n{#a}\v\n\n> [!NOTE]\n> ^:::\n> </m>\n\n<div>[^1]: \n:::\n' },
  { rule: 'closer-in-html', source: ':::~<m lang=a>~~~\n> [!NOTE]\n> ~~\n\n<div>\n> [!NOTE]\n> `\\-- ',
    written: '::: ~ <m lang=a>~~~\n> [!NOTE]\n> ~~\n\n<div>\n> [!NOTE]\n> `\\-- \n:::\n' },
  { rule: 'closer-in-html', source: '$\n\n::: [^1]Ab\n___\n</m>\n[a]: /u *b \t\n`',
    written: '$\n\n::: [^1]Ab\n***\n\n</m>\n[a]: /u *b \t\n`\n:::\n' },
  { rule: 'closer-in-html', source: '  ::::\r\n<div>[ ] ~![a](b)![a](b)',
    written: ':::\n<div>[ ] ~![a](b)![a](b)\n:::\n' },
  { rule: 'closer-in-html', source: '> $$$::::\twww.a.bc\r:::: {x=1}\n\n</m>\n\n',
    written: '> $$$::::\twww.a.bc\n\n::: {x=1}\n</m>\n:::\n' },
  { rule: 'tag-at-line-start', source: 'b\n    <div>', written: 'b\n<div>\n' },
  { rule: 'tag-at-line-start', source: '> [!NOTE]\n>     <div>', written: '> [!NOTE]\n> <div>\n' },
  { rule: 'tag-at-line-start', source: '[a]: /u\n<b>', written: '[a]: /u\n\n<b>\n' },
  { rule: 'tag-at-line-start', source: '[a]: /u\n</b>', written: '[a]: /u\n\n</b>\n' },
  { rule: 'tag-at-line-start', source: '\n\n[a]: /u\n</m>\n\n[^1]: <m video>: : ~-->\t\n> ',
    written: '[a]: /u\n\n</m>\n\n[^1]: <m video>: : ~-->\n\n>\n' },
  { rule: 'tag-at-line-start',
    source: '</m>=={#a}\n> [!NOTE]\n>     <div>[x] <m lang=a>\\^a#  {x=1}Ab\n\n<m video>[a](b)[a](b)```math {x=1}Ab\n___\n ',
    written: '</m>=={#a}\n\n> [!NOTE]\n> <div>[x] <m lang=a>^a#  {x=1}Ab\n\n<m video>[a](b)[a](b)```math {x=1}Ab\n\n***\n' },
  { rule: 'indented-html', source: '- \n   <!--', written: '-  <!--\n' },
  { rule: 'indented-html', source: '+ \n\t<div>', written: '-   <div>\n' },
  { rule: 'html-ends-loose-item', source: '- <!-- a -->\n\n- b', written: '- <!-- a -->\n- b\n' },
  { rule: 'tight-item', source: '\\```math\n* {#x}\n\t--', written: '\\```math\n\n- \\{#x}\n  --\n' },
  { rule: 'tight-item', source: '- - -| a |\n| - |\n\t:--', written: '- - -| a |\n    | - |\n    | :-- |\n' },
  { rule: 'no-bullet', source: '+ ***\n+ - -\n\n- ***\n- * *', written: '+ ***\n+ - -\n\n- ***\n- - -\n' },
  { rule: 'task-box-line', source: '+ [ ] \n\n  a', written: '- [ ] a\n' },
  { rule: 'task-box-line', source: '- [a]: /u\n  [b]: /v\n  [x] c\n\n  d',
    written: '- [a]: /u\n\n  [b]: /v\n  [x] c\n\n  d\n' },
  { rule: 'caret-label', source: '[a]: /u\n    [^1]: # ', written: '[a]: /u\n\n[^1]: #\n' },
  { rule: 'footnote-in-quote', source: '> [^1]: [a]: /u\nx', written: '> [^1]: [a]: /u\n>\n>     x\n' },
  { rule: 'escape-shortens-run', source: '__## \n\t___', written: '__##\n\\___\n' },
  { rule: 'escape-shortens-run', source: '***```math\n    ***', written: '***```math\n\\***\n' },
  { rule: 'escape-shortens-run', source: '> [!NOTE] t\n==| a |\n| - |\n===',
    written: '> [!NOTE] t\n> ==| a |\n> | - |\n> \\===\n' },
  { rule: 'after-reference', source: '[a]\\()\n\n[a]: /u', written: '[a]()\n\n[a]: /u\n' },
  { rule: 'after-reference', source: '[a]\\[]\n\n[a]: /u', written: '[a][]\n\n[a]: /u\n' },
  { rule: 'after-reference', source: '[a]\\:a\n\n[a]: /u', written: '[a]:a\n\n[a]: /u\n' },
  { rule: 'after-reference', source: '[a]: /u\n| a |\n| - |\n\n[a]: /u',
    written: '[a]: /u\n\n| a |\n| --- |\n\n[a]: /u\n' },
  { rule: 'after-reference', source: '[^1]\\:\n\n[^1]: n', written: '[^1]:\n\n[^1]: n\n' },
  { rule: 'after-reference', source: '[^1]\\()\n\n[^1]: n', written: '[^1]()\n\n[^1]: n\n' },
  { rule: 'caret-after-bracket', source: '\\[^b^', written: '[^b^\n' },
  { rule: 'caret-after-bracket', source: '![\\^a](u)', written: '![^a](u)\n' },
  { rule: 'no-spelling', source: '____.*&#32;a*b_**_~~', written: '__**.* a*b*\\*\\**~~\n' },
  { rule: 'no-spelling', source: '**字****&#32;*&#46;*.***', written: '\\**字**** *.*.***\n' },
];

/** An input whose writing reads back, where §6.2 rule 5 allows another writing with more links that stand bare. */
export interface UndecidedBareLink {
  readonly source: string;
  readonly written: string;
  readonly alsoReadsBack: string;
}

/**
 * §6.2 rule 5 says that a link stands bare where it reads back, but not which of two links gives way when the one can
 * only stand bare where the other does not; rule 3 has such an order for delimiters. The writer lets the earlier one of
 * two stand bare when they touch, or when only characters that the end of a bare link leaves out stand between them.
 * Otherwise it judges a link beside the later ones as they stand bare.
 */
export const undecidedBareLinks: readonly UndecidedBareLink[] = [
  // The later link stands bare after a `<`, which is then escaped, and a bare link goes on through a backslash.
  { source: 'https://a.de<<https://b.de>', written: '<https://a.de>\\<https://b.de\n', alsoReadsBack: 'https://a.de<<https://b.de>\n' },
  // Postprocessing finds an e-mail address in the text around it, which holds the later one while that stands bare.
  { source: 'a@b.de.<c@d.de>', written: '<a@b.de>.<c@d.de>\n', alsoReadsBack: 'a@b.de.<c@d.de>\n' },
  // The second address gives way to the first, and the first to the link before it.
  { source: '<https://a.de><a@b.de><c@d.de>', written: 'https://a.de<a@b.de><c@d.de>\n', alsoReadsBack: 'https://a.de<a@b.de>c@d.de\n' },
];
