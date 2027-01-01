/**
 * The closed list of recorded inputs whose tree differs from cmark-gfm's in the comparable form (decision 1).
 *
 * Each entry names the row it follows, a row of the §1.1 table or of §1.3, and how its expected tree is checked: by
 * commonmark.js's recording when the input holds no GFM construct; by cmark-gfm's own recording, with each paragraph of
 * one image alone as an image block, when the input differs by §5.1 alone; otherwise by the spec example of the same
 * source, or by a tree stated here in the lines of §1.4, which the oracle test checks. An input that differs without an
 * entry fails the gate, and so does an entry that no longer differs.
 *
 * The files of test/corpus-realistic/ that read with one of Markanto's own constructs stand in
 * test/oracle/corpus-own-blocks.ts instead: they leave the comparison.
 */

export const rows = {
  'shared-core': '§1.1 the shared core: CommonMark 0.31.2, then commonmark.js 0.31.2; the reference reader reads ' +
    'CommonMark 0.29',
  'unicode-version': '§1.1 a character whose properties differ between Unicode 18.0.0 and the reader\'s data',
  'task-later-x': '§1.1 an unchecked task list item whose first line holds `[x]` or `[X]` later on',
  'task-marker-place': '§1.1 a task list item marker in a list item that starts inside a block quote or another ' +
    'list item on the same line, that starts with an empty line or with link reference definitions, or with no space ' +
    'or tab after the marker',
  'task-first-block': '§1.1 a list item whose first block is not a paragraph',
  'task-marker-alone': '§1.1 a task list item marker alone on its line, followed by a blank line and an indented block',
  'task-definition': '§1.1 a task list item marker followed by a link reference definition',
  'table-ends-item': '§1.1 a table without body rows in a list item, followed by another block of the item or by the ' +
    'next item, with no blank line between them',
  'footnote-empty-first-line': '§1.1 a footnote definition in a list item with nothing after its label, followed by ' +
    'another line of the item',
  'footnote-around-link': '§1.1 the brackets of a footnote reference that hold a link, with another `[` after the link',
  'emphasis-beside-tilde': '§1.1 a run of `*` or `_` beside a `~`',
  'autolink-in-link': '§1.1 a link whose text holds an angle autolink',
  'definitions-kept': '§1.3 definitions-kept: every definition stays in the tree, in its place',
  'footnote-binding': '§1.3 footnote-binding: the definition that starts first binds',
  'footnote-blank-line': '§1.3 footnote-blank-line: a line of spaces is blank, as in CommonMark',
  'footnote-text': '§1.3 footnote-text: no text is lost from brackets that hold more than a label',
  'block-id': '§1.3 block-id: a block ID names a block for links and tracking',
  'fenced-container': '§1.3 fenced-container: a fenced container groups blocks anywhere, nested',
  'container-attributes': '§1.3 container-attributes: a brace group addresses and configures a container',
  'lined-container': '§1.3 lined-container: a lined container groups top-level blocks under a readable header',
  'definition-list': '§1.3 definition-list: a definition list keeps a term with its definitions',
  'attribution': '§1.3 attribution: an attribution keeps the source with its quotation',
  'alert': '§1.3 alert: a note or warning as a box, as on GitHub',
  'math-block': '§1.3 math-block: a math block holds a formula as its own node',
  'highlight': '§1.3 highlight: `==` marks a passage',
  'insertion': '§1.3 insertion: `++` marks added wording',
  'superscript': '§1.3 superscript: `^` raises an exponent in plain text',
  'subscript': '§1.3 subscript: a run of 1 `~` lowers an index in plain text, and is no strikethrough delimiter',
  'inline-math': '§1.3 inline-math: a formula inside a sentence',
  'cjk-flanking': '§1.3 cjk-flanking: emphasis beside CJK punctuation without spaces',
  'email-text': '§1.3 email-text: an e-mail address can stand as text',
  'image-block': '§1.3 image-block: an image as a block of its own',
  'caption': '§1.3 caption: a caption keeps a description with its image',
  'metadata-span': '§1.3 metadata-span: a span states the language or data of a passage',
  'resource-block': '§1.3 resource-block: a video, audio, embed or download as a block of its own',
} as const;

export type Row = keyof typeof rows;

export type ExpectedBy =
  | { readonly by: 'commonmark.js' }
  | { readonly by: 'cmark-gfm-with-image-blocks' }
  | { readonly by: 'spec-example'; readonly example: string }
  | { readonly by: 'stated-tree'; readonly tree: readonly string[] };

export interface Deviation {
  /** The id of the recorded input. */
  readonly id: string;
  readonly row: Row;
  readonly expected: ExpectedBy;
}

/** Entries for recorded spec examples that each read as their own example states. */
function asTheirExamples(row: Row, ids: readonly string[]): Deviation[] {
  return ids.map((id) => ({ id, row, expected: { by: 'spec-example', example: id } }));
}

/** Entries for suite inputs that differ only in their paragraphs of one image alone (§5.1). */
function withImageAlone(prefix: string, numbers: readonly number[]): Deviation[] {
  return numbers.map((number) => ({
    id: `${prefix}-${number}`, row: 'image-block', expected: { by: 'cmark-gfm-with-image-blocks' },
  }));
}

export const deviations: readonly Deviation[] = [
  // `&#87654321;` has more than 7 digits, so it is no character reference (CommonMark 0.31.2 example 28).
  { id: 'cm-28', row: 'shared-core', expected: { by: 'commonmark.js' } },
  // £ and € are Unicode punctuation since CommonMark 0.31.2, which flanking takes into account (example 354).
  { id: 'cm-354', row: 'shared-core', expected: { by: 'commonmark.js' } },
  // A space from a character reference stays in the info string.
  { id: 'writing.info-edge-space', row: 'shared-core', expected: { by: 'commonmark.js' } },
  { id: 'source-text.unicode-version', row: 'unicode-version',
    expected: { by: 'spec-example', example: 'source-text.unicode-version' } },
  // cmark-gfm finds the `[x]` after the item's text (`tasklist.c:92`).
  { id: 'baseline.task-later-x', row: 'task-later-x',
    expected: { by: 'spec-example', example: 'baseline.task-later-x' } },
  // cmark-gfm scans the item's first line from its first character, the `>` included (`tasklist.c:83`).
  { id: 'baseline.task-in-quote', row: 'task-marker-place',
    expected: { by: 'spec-example', example: 'baseline.task-in-quote' } },
  // cmark-gfm finds no list marker on the line of the task list item marker.
  { id: 'baseline.task-blank-first', row: 'task-marker-place',
    expected: { by: 'spec-example', example: 'baseline.task-blank-first' } },
  // cmark-gfm takes the marker from the first line before the underline makes it a heading.
  { id: 'baseline.task-setext', row: 'task-first-block',
    expected: { by: 'spec-example', example: 'baseline.task-setext' } },
  // cmark-gfm reads `12 [x] ` on the second line as a list marker and a task list item marker.
  { id: 'baseline.task-later-line', row: 'task-first-block',
    expected: { by: 'spec-example', example: 'baseline.task-later-line' } },
  // cmark-gfm takes the marker before the paragraph's definitions.
  { id: 'baseline.task-definition', row: 'task-definition',
    expected: { by: 'spec-example', example: 'baseline.task-definition' } },
  // cmark-gfm takes what is left of the delimiter row for a blank line (`table.c:419`), which loosens the list.
  { id: 'baseline.table-ends-item', row: 'table-ends-item',
    expected: { by: 'spec-example', example: 'baseline.table-ends-item' } },
  // The same, with a heading after the table in the item.
  { id: 'baseline.table-then-block', row: 'table-ends-item',
    expected: { by: 'spec-example', example: 'baseline.table-then-block' } },
  // cmark-gfm takes the line of the empty footnote definition for a blank line, which loosens the list.
  { id: 'baseline.footnote-empty-first-line', row: 'footnote-empty-first-line',
    expected: { by: 'spec-example', example: 'baseline.footnote-empty-first-line' } },
  // cmark-gfm finds no list marker on the line of the task list item marker after the definition.
  ...asTheirExamples('task-marker-alone', ['writing.task-heading-loose', 'writing.task-box-alone']),
  { id: 'writing.task-definition-first', row: 'task-marker-place',
    expected: { by: 'spec-example', example: 'writing.task-definition-first' } },
  { id: 'writing.task-definitions-loose', row: 'task-marker-place',
    expected: { by: 'spec-example', example: 'writing.task-definitions-loose' } },
  // A newer `[` clears cmark-gfm's `no_link_openers` (`inlines.c:564`), and the brackets form a footnote reference.
  { id: 'baseline.footnote-around-link', row: 'footnote-around-link',
    expected: { by: 'spec-example', example: 'baseline.footnote-around-link' } },
  // cmark-gfm looks past the `~` to the next character (`SKIP_CHARS`, `inlines.c:429`), so the underscores stand
  // between two letters.
  { id: 'baseline.emphasis-beside-tilde', row: 'emphasis-beside-tilde',
    expected: { by: 'spec-example', example: 'baseline.emphasis-beside-tilde' } },
  { id: 'definitions.footnote-unused', row: 'definitions-kept',
    expected: { by: 'spec-example', example: 'definitions.footnote-unused' } },
  { id: 'writing.html-ends-footnote', row: 'definitions-kept',
    expected: { by: 'spec-example', example: 'writing.html-ends-footnote' } },
  { id: 'writing.definitions', row: 'definitions-kept',
    expected: { by: 'spec-example', example: 'writing.definitions' } },
  { id: 'writing.definitions-loose-item', row: 'definitions-kept',
    expected: { by: 'spec-example', example: 'writing.definitions-loose-item' } },
  { id: 'definitions.footnote-duplicate', row: 'definitions-kept',
    expected: { by: 'spec-example', example: 'definitions.footnote-duplicate' } },
  { id: 'definitions.footnote-nested-duplicate', row: 'footnote-binding',
    expected: { by: 'spec-example', example: 'definitions.footnote-nested-duplicate' } },
  { id: 'definitions.footnote-space-line', row: 'footnote-blank-line',
    expected: { by: 'spec-example', example: 'definitions.footnote-space-line' } },
  { id: 'definitions.footnote-other-inline', row: 'footnote-text',
    expected: { by: 'spec-example', example: 'definitions.footnote-other-inline' } },
  { id: 'definitions.footnote-nested', row: 'footnote-text',
    expected: { by: 'spec-example', example: 'definitions.footnote-nested' } },
  // The definition `[^unused]` stays.
  {
    id: 'gfm-extensions-23',
    row: 'definitions-kept',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    text "This is some text!"',
        '    footnoteReference label="1"',
        '    text ". Other text."',
        '    footnoteReference label="footnote"',
        '    text "."',
        '  paragraph',
        '    text "Here\'s a thing"',
        '    footnoteReference label="other-note"',
        '    text "."',
        '  paragraph',
        '    text "And another thing"',
        '    footnoteReference label="codeblock-note"',
        '    text "."',
        '  paragraph',
        '    text "This doesn\'t have a referent[^nope]."',
        '  footnoteDefinition label="other-note"',
        '    paragraph',
        '      text "no code block here (spaces are stripped away)"',
        '  footnoteDefinition label="codeblock-note"',
        '    codeBlock "this is now a code block (8 spaces indentation)\\n"',
        '  footnoteDefinition label="1"',
        '    paragraph',
        '      text "Some "',
        '      emphasis',
        '        text "bolded"',
        '      text " footnote definition."',
        '  paragraph',
        '    text "Hi!"',
        '  footnoteDefinition label="footnote"',
        '    blockQuote',
        '      paragraph',
        '        text "Blockquotes can be in a footnote."',
        '    codeBlock "as well as code blocks\\n"',
        '    paragraph',
        '      text "or, naturally, simple paragraphs."',
        '  footnoteDefinition label="unused"',
        '    paragraph',
        '      text "This is unused."',
      ],
    },
  },
  // The brackets hold HTML tags, so they make no footnote reference, and the definition stays in the tree, unused
  // (`definitions-kept`).
  {
    id: 'gfm-extensions-25',
    row: 'footnote-text',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    text "Hello[^\\">"',
        '    htmlInline "<script>"',
        '    text "alert(1)"',
        '    htmlInline "</script>"',
        '    text "]"',
        '  footnoteDefinition label="\\"><script>alert(1)</script>"',
        '    paragraph',
        '      text "pwned"',
      ],
    },
  },
  // Two unused footnote definitions, the second inside the first.
  {
    id: 'gfm-regression-25',
    row: 'definitions-kept',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    text "Hello world"',
        '  footnoteDefinition label="a"',
        '    footnoteDefinition label="b"',
      ],
    },
  },
  // Markanto's own blocks of spec chapter 3: each recorded example that differs reads as the example states, and so
  // does a paragraph of §5.1 that is no image block, with its block ID.
  ...asTheirExamples('block-id', [
    'block-id.heading', 'block-id.block-quote', 'block-id.later-brace', 'block-id.code-block', 'block-id.duplicate',
    'block-id.duplicate-case', 'block-id.duplicate-container', 'block-id.extra',
    'block-id.footnote-definition', 'block-id.heading-empty', 'block-id.line-after-paragraph', 'block-id.list',
    'block-id.list-item-indented', 'block-id.list-item-paragraph', 'block-id.paragraph', 'block-id.paragraph-lines',
    'block-id.second-line', 'block-id.setext-last-line', 'block-id.table', 'block-id.thematic-break',
    'image-block.not-caption',
  ]),
  ...asTheirExamples('fenced-container', [
    'fenced.anonymous', 'fenced.bracket-title', 'fenced.closer-outside-item', 'fenced.empty', 'fenced.html-last',
    'fenced.id-line-after', 'fenced.in-list-item', 'fenced.interrupts-paragraph', 'fenced.nested',
    'fenced.nested-longer', 'fenced.no-space', 'fenced.opener-in-new-quote', 'fenced.title', 'fenced.title-escaped',
    'fenced.typed', 'fenced.unclosed', 'fenced.longer-closer', 'fenced.title-trailing-tab',
  ]),
  ...asTheirExamples('container-attributes', [
    'fenced.attributes', 'fenced.attributes-malformed', 'fenced.attributes-no-space', 'fenced.braces-first',
    'fenced.escaped-title', 'fenced.key-digit', 'fenced.key-id', 'fenced.repeated-key', 'fenced.two-ids',
    'fenced.value-backslash', 'fenced.value-equals-sign',
  ]),
  ...asTheirExamples('lined-container', [
    'lined.after-heading', 'lined.empty', 'lined.fenced-inside', 'lined.id-line-after', 'lined.inside-fenced',
    'lined.html-last', 'lined.no-blank-line', 'lined.title-and-id', 'lined.typed',
  ]),
  ...asTheirExamples('definition-list', [
    'definition-list.blocks', 'definition-list.empty-details', 'definition-list.item-id', 'definition-list.lazy',
    'definition-list.list-id', 'definition-list.loose', 'definition-list.reference-only-after-list',
    'definition-list.several-details', 'definition-list.several-details-loose', 'definition-list.several-items',
    'definition-list.task-marker-loose-term', 'definition-list.task-marker-term',
    'definition-list.term-lines', 'definition-list.term-reference-later', 'definition-list.tight',
    'definition-list.item-id-line', 'writing.break-in-details', 'writing.html-after-details',
  ]),
  ...asTheirExamples('alert', [
    'alert.note', 'alert.case', 'alert.lazy', 'alert.blocks', 'alert.empty', 'alert.id', 'alert.in-list', 'alert.credit',
    'alert.definition-first', 'alert.table', 'alert.title', 'alert.title-edge-space', 'alert.title-text',
  ]),
  ...asTheirExamples('attribution', [
    'attribution.credit', 'attribution.credit-id', 'attribution.credit-id-extra', 'attribution.id',
    'attribution.leading-space', 'attribution.lines', 'attribution.marker-break', 'attribution.nested',
    'writing.html-before-attribution',
  ]),
  ...asTheirExamples('math-block', [
    'math.block', 'math.double-dollar', 'math.double-dollar-id', 'math.double-dollar-line', 'math.empty', 'math.id',
    'math.info', 'math.tilde',
  ]),
  // Markanto's own inlines and resources of spec chapters 4 and 5.
  ...asTheirExamples('highlight', ['writing.delimiter-outside', 'writing.delimiter-link']),
  ...asTheirExamples('highlight', [
    'highlight.autolink', 'highlight.autolink-not-open', 'highlight.autolink-punctuation', 'highlight.autolink-www',
    'highlight.basic', 'highlight.beside-cjk', 'highlight.inside-word', 'highlight.inside-word-cjk',
    'highlight.autolink-trimmed-again', 'highlight.soft-break',
  ]),
  ...asTheirExamples('insertion', ['writing.delimiter-both-sides']),
  ...asTheirExamples('insertion', ['insertion.basic', 'insertion.inside-word', 'writing.autolink-insertion']),
  ...asTheirExamples('superscript', [
    'superscript.basic', 'superscript.escaped-space', 'superscript.literal', 'writing.beside-delimiter',
    'writing.bracket-superscript',
  ]),
  ...asTheirExamples('subscript', [
    'strikethrough.subscript-inside', 'strikethrough.text-tildes', 'subscript.basic', 'subscript.space',
  ]),
  ...asTheirExamples('inline-math', [
    'inline-math.code', 'inline-math.digit-after', 'inline-math.dollar-before', 'inline-math.dollars',
    'inline-math.double-dollar', 'inline-math.double-dollar-nested', 'inline-math.escaped-dollar', 'math.double-dollar-task',
    'inline-math.code-spaces', 'inline-math.double-dollar-spaces', 'math.double-dollar-text-after',
  ]),
  ...asTheirExamples('cjk-flanking', [
    'cjk.ambiguous-punctuation', 'cjk.chinese-strong', 'cjk.korean-strong', 'cjk.strikethrough',
    'cjk.before-punctuation', 'cjk.ideographic-selector', 'cjk.variation-selector',
  ]),
  ...asTheirExamples('autolink-in-link', ['link.autolink-inside', 'link.autolink-between-texts']),
  ...asTheirExamples('email-text', ['email.escaped', 'writing.addresses', 'writing.address-uncovered']),
  ...asTheirExamples('image-block', ['image-block.alone', 'image-block.id', 'image-block.reference', 'writing.caret-in-alt',
    'writing.bracket-in-alt']),
  ...asTheirExamples('caption', ['image-block.caption', 'image-block.caption-id', 'image-block.caption-soft-break']),
  ...asTheirExamples('metadata-span', [
    'metadata.as-written', 'metadata.lines', 'metadata.nested', 'metadata.reference', 'metadata.single-quotes',
    'metadata.ampersand', 'metadata.both-quotes', 'metadata.span', 'metadata.warns-once', 'resource.download-inline',
  ]),
  ...asTheirExamples('resource-block', [
    'resource.caption', 'resource.download-block', 'resource.embed', 'resource.image', 'resource.video',
  ]),
  // The images of the suites, and the image between the extended autolinks of `gfm-extensions-19`.
  ...withImageAlone('cm', [520, 572, 573, 574, 575, 576, 577, 578, 580, 581, 582, 583, 584, 585, 586, 588, 589, 591]),
  ...withImageAlone('gfm', [528, 580, 581, 582, 583, 584, 585, 586, 588, 589, 590, 591, 592, 593, 594, 596, 597, 599]),
  ...withImageAlone('gfm-extensions', [19]),
  // cmark-gfm reads a run of 1 `~` as a strikethrough delimiter.
  {
    id: 'gfm-extensions-17',
    row: 'subscript',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    text "A proper "',
        '    subscript "strikethrough"',
        '    text "."',
      ],
    },
  },
  // A space ends the scan of the first marker of `~is ~ legit~`, of the second, and of the third.
  {
    id: 'gfm-extensions-18',
    row: 'subscript',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    text "These are ~not strikethroughs."',
        '  paragraph',
        '    text "No, they are not~"',
        '  paragraph',
        '    text "This ~is ~ legit~ isn\'t ~ legit."',
        '  paragraph',
        '    text "This is not ~~~~~one~~~~~ huge strikethrough."',
        '  paragraph',
        '    subscript "one"',
        '    text " "',
        '    strikethrough',
        '      text "two"',
        '    text " ~~~three~~~"',
        '  paragraph',
        '    text "No ~mismatch~~"',
      ],
    },
  },
  {
    id: 'gfm-regression-10',
    row: 'subscript',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    subscript "Hi"',
        '    text " Hello, world!"',
      ],
    },
  },
  {
    id: 'gfm-regression-11',
    row: 'subscript',
    expected: {
      by: 'stated-tree',
      tree: [
        'document',
        '  paragraph',
        '    text "This "',
        '    subscript "text"',
        '    text " "',
        '    strikethrough',
        '      text "is"',
        '    text " ~~~curious~~~."',
      ],
    },
  },
];
