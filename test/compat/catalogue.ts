export type HarnessCode = 'same' | 'reject' | 'structural' | 'import-only' | 'n/a';

export interface CatalogueRow {
  readonly construct: string;
  readonly codes: readonly HarnessCode[];
}

// Expected classifications of the current reader. Step 1 replaces this harness with the oracle comparison.
export const catalogue: readonly CatalogueRow[] = [
  { construct: 'Tabs', codes: ['same', 'structural', 'import-only', 'reject'] },
  { construct: 'Backslash escapes', codes: ['same', 'structural', 'import-only', 'reject'] },
  { construct: 'ATX headings', codes: ['same', 'reject'] },
  { construct: 'Setext headings', codes: ['reject', 'import-only', 'structural', 'same'] },
  { construct: 'Thematic break `-`/`*`', codes: ['same', 'structural', 'reject'] },
  { construct: 'Thematic break `_` form', codes: ['import-only', 'reject'] },
  { construct: 'Thematic break context collisions', codes: ['structural', 'import-only', 'reject'] },
  { construct: 'Indented code blocks', codes: ['same', 'import-only', 'structural', 'reject'] },
  { construct: 'Fenced code blocks', codes: ['same', 'structural', 'reject'] },
  { construct: 'Fence info strings', codes: ['same', 'reject'] },
  { construct: 'HTML blocks / raw inline HTML', codes: ['reject', 'n/a'] },
  { construct: 'HTML comments', codes: ['same', 'reject', 'structural'] },
  { construct: 'Block quotes', codes: ['same', 'structural', 'reject'] },
  { construct: 'Block quote starting at depth > 1', codes: ['reject'] },
  { construct: 'Paragraphs and blank separation', codes: ['same', 'structural', 'reject'] },
  { construct: 'Block/inline precedence', codes: ['structural', 'reject'] },
  { construct: 'Link reference definitions', codes: ['same', 'import-only', 'structural'] },
  { construct: 'Lists', codes: ['same', 'structural', 'reject'] },
  { construct: 'List marker leading spaces', codes: ['same', 'structural', 'reject'] },
  { construct: 'GFM task-list markers', codes: ['same'] },
  { construct: 'Inline links/images (direct)', codes: ['same', 'structural'] },
  { construct: 'Direct link/image — Markanto context restrictions', codes: ['same', 'structural', 'reject'] },
  { construct: 'Reference-style links/images + `[label]: url` definitions', codes: ['import-only', 'same'] },
  { construct: 'Emphasis / strong', codes: ['same'] },
  { construct: 'Same-kind direct nesting (`**a**b**c**`)', codes: ['reject'] },
  { construct: 'Unclosed paired delimiter', codes: ['same', 'structural', 'reject'] },
  { construct: 'Inline code, variable backticks', codes: ['same', 'reject'] },
  { construct: 'Hard/soft breaks', codes: ['same'] },
  { construct: 'Multiline CommonMark inline constructs', codes: ['same', 'structural', 'reject'] },
  { construct: 'Autolinks', codes: ['same'] },
  { construct: 'Entity & numeric character references', codes: ['same'] },
  { construct: 'Plain textual content', codes: ['same'] },
  { construct: 'Pipe tables', codes: ['same', 'structural'] },
  { construct: 'Strikethrough `~~x~~`', codes: ['same', 'structural'] },
  { construct: 'Autolink extension (bare URLs)', codes: ['same', 'structural'] },
  { construct: 'Task lists', codes: ['same'] },
];

export function catalogueRowsFor(
  rows: readonly CatalogueRow[], section: string, markdown: string, referenceKinds: ReadonlySet<string>,
): readonly CatalogueRow[] {
  const constructs = constructsFor(section, markdown, referenceKinds);
  return constructs.flatMap((construct) => rows.filter((row) => row.construct === construct));
}

function constructsFor(section: string, markdown: string, referenceKinds: ReadonlySet<string>): readonly string[] {
  const outer = outerConstructs(section, markdown, referenceKinds);
  if (outer.length > 0) return outer;
  switch (section) {
    case 'Tabs': return ['Tabs'];
    case 'Backslash escapes': return ['Backslash escapes'];
    case 'Precedence': return ['Block/inline precedence'];
    case 'Thematic breaks':
      if (referenceKinds.has('heading')) return ['Thematic break context collisions', 'Setext headings'];
      return hasUnderscoreBreakCandidate(markdown) ? ['Thematic break `_` form'] : ['Thematic break `-`/`*`'];
    case 'ATX headings': return ['ATX headings'];
    case 'Setext headings': return ['Setext headings'];
    case 'Indented code blocks': return ['Indented code blocks'];
    case 'Fenced code blocks': return ['Fenced code blocks', 'Fence info strings', ...(referenceKinds.has('heading') ? ['Setext headings'] : [])];
    case 'HTML blocks':
      return markdown.trimStart().startsWith('<!--') ? ['HTML comments'] : ['HTML blocks / raw inline HTML'];
    case 'Block quotes': return ['Block quotes', 'Block quote starting at depth > 1'];
    case 'List items':
    case 'Lists': return ['Lists', 'List marker leading spaces'];
    case 'Link reference definitions': return [
      'Link reference definitions', 'Reference-style links/images + `[label]: url` definitions',
      ...(hasSetextCandidate(markdown) ? ['Setext headings'] : []),
      ...(markdown.includes('](') ? ['Direct link/image — Markanto context restrictions'] : []),
    ];
    case 'Paragraphs':
    case 'Blank lines': return ['Paragraphs and blank separation'];
    case 'Inlines': return ['Inline code, variable backticks', 'Unclosed paired delimiter'];
    case 'Code spans': return ['Inline code, variable backticks'];
    case 'Emphasis and strong emphasis': return ['Emphasis / strong', 'Same-kind direct nesting (`**a**b**c**`)'];
    case 'Links':
    case 'Images':
      return referenceKinds.has('definition') || referenceKinds.has('linkReference') || referenceKinds.has('imageReference')
        ? ['Link reference definitions', 'Reference-style links/images + `[label]: url` definitions']
        : ['Inline links/images (direct)', 'Direct link/image — Markanto context restrictions', 'Unclosed paired delimiter'];
    case 'Autolinks': return ['Autolinks'];
    case 'Raw HTML': return referenceKinds.has('html')
      ? ['HTML blocks / raw inline HTML']
      : ['Plain textual content', 'Unclosed paired delimiter'];
    case 'Hard line breaks': return ['Hard/soft breaks', 'Multiline CommonMark inline constructs'];
    case 'Soft line breaks': return ['Hard/soft breaks'];
    case 'Entity and numeric character references': return [
      'Entity & numeric character references',
      ...(markdown.includes('](') ? ['Direct link/image — Markanto context restrictions'] : []),
    ];
    case 'Textual content': return ['Plain textual content'];
    case 'Tables (extension)': return ['Pipe tables'];
    case 'Strikethrough (extension)': return ['Strikethrough `~~x~~`'];
    case 'Task list items (extension)': return ['GFM task-list markers', 'Task lists'];
    case 'Autolinks (extension)': return ['Autolink extension (bare URLs)'];
    default: return [];
  }
}

function outerConstructs(section: string, markdown: string, referenceKinds: ReadonlySet<string>): readonly string[] {
  if (section === 'HTML blocks' || section === 'Raw HTML') return [];
  if (referenceKinds.has('html')) return ['HTML blocks / raw inline HTML'];
  if (section !== 'Link reference definitions' &&
      (referenceKinds.has('definition') || referenceKinds.has('linkReference') || referenceKinds.has('imageReference'))) {
    return [
      'Link reference definitions', 'Reference-style links/images + `[label]: url` definitions',
      ...(hasSetextCandidate(markdown) ? ['Setext headings'] : []),
      ...(markdown.includes('](') ? ['Direct link/image — Markanto context restrictions'] : []),
    ];
  }
  if (section !== 'Fenced code blocks' && referenceKinds.has('code') && isIndentedCarrier(markdown)) {
    return ['Indented code blocks'];
  }
  if (referenceKinds.has('table')) return ['Pipe tables'];
  if (referenceKinds.has('blockquote')) return ['Block quotes'];
  if (referenceKinds.has('list')) return ['Lists', 'List marker leading spaces'];
  return [];
}

function hasUnderscoreBreakCandidate(markdown: string): boolean {
  for (const line of markdown.split('\n')) {
    let markers = 0;
    let valid = true;
    for (const character of line.trim()) {
      if (character === '_') markers += 1;
      else if (character !== ' ' && character !== '\t') { valid = false; break; }
    }
    if (valid && markers >= 3) return true;
  }
  return false;
}

function hasSetextCandidate(markdown: string): boolean {
  const lines = markdown.split('\n');
  for (let index = 1; index < lines.length; index += 1) {
    const underline = lines[index]!.trim();
    if (underline.length < 1 || !allSame(underline, '=') && !allSame(underline, '-')) continue;
    if (lines[index - 1]!.trim().length > 0) return true;
  }
  return false;
}

function allSame(value: string, expected: string): boolean {
  for (const character of value) if (character !== expected) return false;
  return true;
}

function isIndentedCarrier(markdown: string): boolean {
  for (const line of markdown.split('\n')) {
    if (line.startsWith('    ') || line.startsWith('\t')) return true;
  }
  return false;
}
