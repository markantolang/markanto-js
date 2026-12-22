/**
 * The sibling-stack procedure of §5.2, followed by paragraph promotion (§5.1 and §5.3).
 * The domain is the specification examples, the cases, and the enumerated and seeded sources used by the tests.
 */

type Kind = 'video' | 'audio' | 'embed' | 'download';
type Attrs = Record<string, string>;
type Identity = { id?: string };
type Destination = { url: string; title?: string };
type Text = { type: 'text'; value: string };
type Break = { type: 'softBreak' | 'hardBreak' };
type Emphasis = { type: 'emphasis'; children: Inline[] };
type Link = Destination & { type: 'link'; children: Inline[] };
type Image = Destination & { type: 'image'; alt: Inline[] };
type Html = { type: 'htmlInline'; value: string };
type Span = { type: 'metadataSpan'; kind?: Kind; attrs?: Attrs; children: Inline[] };
type Inline = Text | Break | Emphasis | Link | Image | Html | Span;

type Paragraph = Identity & { type: 'paragraph'; children: Inline[] };
type ImageBlock = Identity & Destination & { type: 'imageBlock'; attrs?: Attrs; alt: Inline[]; caption?: Inline[] };
type ResourceBlock = Identity & Destination & { type: `${Kind}Block`; attrs?: Attrs; label: Inline[]; caption?: Inline[] };

interface Attribute {
  name: string;
  value?: string;
}

interface Tag extends Html {
  tag: 'open' | 'close' | 'selfClosing' | 'other';
  attributes: Attribute[];
  line: number;
  offset: number;
}

type SourceInline = Text | Break | Link | Image | Tag | { type: 'emphasis'; children: SourceInline[] };
type Atom = SourceInline | { type: 'star'; opens: boolean; closes: boolean };
type Witness = (rule: string) => void;

interface Warning {
  code: 'metadata/unpaired' | 'metadata/attributes' | 'resource/content';
  line: number;
}

export interface MetadataReading {
  block: Paragraph | ImageBlock | ResourceBlock;
  warnings: Warning[];
}

export class MetadataDomainError extends Error {}

const openTag = /^<[mM]/u;
const closeTag = /^<\/[mM] *>/u;
const tagEnd = /^ *\/?>/u;
const attribute = /^ +([A-Za-z_:][A-Za-z0-9_.:-]*)(?: *= *(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^ \t\r\n"'=<>`]+)))?/u;
const linkedImage = /^\[!\[([A-Za-z]+)\]\(([A-Za-z0-9./-]+)\)\]\(([A-Za-z0-9./-]+)\)/u;
const image = /^!\[([A-Za-z]+)\]\(([A-Za-z0-9./-]+)\)/u;
const link = /^\[([A-Za-z]+(?: +[A-Za-z]+)*)\]\(([A-Za-z0-9./-]+)(?: "([A-Za-z ]*)")?\)/u;
const plain = /^(?:[A-Za-z ]|\.(?: |$))+/u;
const lineEndId = / +\{#([A-Za-z0-9_-]+)\} *$/u;
const kinds: readonly string[] = ['video', 'audio', 'embed', 'download'];

function decodeValue(value: string): string {
  return value.replace(/&(?:([A-Za-z][A-Za-z0-9]*)|#([0-9]{1,7})|#[xX]([0-9A-Fa-f]{1,6}));/gu,
    (reference, name: string | undefined, decimal: string | undefined, hex: string | undefined) => {
      if (name === 'amp') return '&';
      if (name === 'quot') return '"';
      if (name !== undefined) throw new MetadataDomainError(`unsupported attribute reference ${reference}`);
      const scalar = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
      return scalar === 0 || scalar > 0x10ffff || (scalar >= 0xd800 && scalar <= 0xdfff)
        ? '\uFFFD' : String.fromCodePoint(scalar);
    });
}

function readTag(rest: string, line: number, offset: number): Tag | undefined {
  const close = closeTag.exec(rest);
  if (close !== null) {
    return { type: 'htmlInline', value: close[0], tag: rest[2] === 'm' ? 'close' : 'other', attributes: [], line, offset };
  }
  if (!openTag.test(rest)) return undefined;
  const attributes: Attribute[] = [];
  let at = 2;
  for (;;) {
    const end = tagEnd.exec(rest.slice(at));
    if (end !== null) {
      const value = rest.slice(0, at + end[0].length);
      const selfClosing = value.endsWith('/>');
      if (selfClosing && rest[1] === 'M') return undefined;
      const tag = rest[1] === 'M' ? 'other' : selfClosing ? 'selfClosing' : 'open';
      return { type: 'htmlInline', value, tag, attributes, line, offset };
    }
    const match = attribute.exec(rest.slice(at));
    if (match === null) return undefined;
    const [whole, name, double, single, bare] = match;
    const value = double ?? single ?? bare;
    attributes.push(value === undefined ? { name: name! } : { name: name!, value });
    at += whole.length;
  }
}

function text(value: string): Text {
  return { type: 'text', value };
}

function star(before: string, after: string): Atom {
  const punctuation = /[!-/:-@\[-`{-~]/u;
  const beforeSpace = before === '' || before === ' ';
  const afterSpace = after === '' || after === ' ';
  return {
    type: 'star',
    opens: !afterSpace && (!punctuation.test(after) || beforeSpace || punctuation.test(before)),
    closes: !beforeSpace && (!punctuation.test(before) || afterSpace || punctuation.test(after)),
  };
}

function scanLine(line: string, lineNumber: number, offset: number, atoms: Atom[], finalBackslash: boolean): void {
  for (let at = 0; at < line.length;) {
    const rest = line.slice(at);
    const tag = rest[0] === '<' ? readTag(rest, lineNumber, offset + at) : undefined;
    const linked = linkedImage.exec(rest);
    const pictured = image.exec(rest);
    const linkedWord = link.exec(rest);
    const word = plain.exec(rest);
    if (tag !== undefined) {
      // Reject unsupported reference names even in a tag that will stay raw HTML.
      for (const attr of tag.attributes) if (attr.value !== undefined) attr.value = decodeValue(attr.value);
      atoms.push(tag);
      at += tag.value.length;
    } else if (linked !== null) {
      atoms.push({
        type: 'link', url: linked[3]!,
        children: [{ type: 'image', url: linked[2]!, alt: [text(linked[1]!)] }],
      });
      at += linked[0].length;
    } else if (pictured !== null) {
      atoms.push({ type: 'image', url: pictured[2]!, alt: [text(pictured[1]!)] });
      at += pictured[0].length;
    } else if (linkedWord !== null) {
      const [, wholeLabel, url, title] = linkedWord;
      atoms.push({ type: 'link', url: url!, ...(title ? { title } : {}), children: [text(wholeLabel!)] });
      at += linkedWord[0].length;
    } else if (word !== null) {
      atoms.push(text(word[0]));
      at += word[0].length;
    } else if (rest[0] === '*' && rest[1] !== '*') {
      atoms.push(star(line[at - 1] ?? '', rest[1] ?? ''));
      at += 1;
    } else if (rest === '\\' && finalBackslash) {
      at += 1;
    } else {
      throw new MetadataDomainError(`line ${lineNumber}: unsupported form at ${JSON.stringify(rest)}`);
    }
  }
}

function scan(source: string): { id?: string; children: SourceInline[] } {
  const ended = /[\r\n]$/u.test(source);
  const lines = source.replace(/\r\n?/gu, '\n').replace(/\n$/u, '').split('\n');
  const first = lines[0]!.replace(/^ +/u, '');
  if (lines[0]!.startsWith('    ') || readTag(first, 1, 0)?.value === first.replace(/ +$/u, '')) {
    throw new MetadataDomainError(`line 1 is outside a paragraph: ${JSON.stringify(lines[0])}`);
  }
  const id = lineEndId.exec(lines.at(-1)!);
  if (id !== null) {
    lines[lines.length - 1] = lines.at(-1)!.slice(0, id.index);
    if (lines.at(-1) === '' && lines.length > 1) lines.pop();
  }
  const atoms: Atom[] = [];
  let offset = 0;
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/^ +| +$/gu, '');
    if (line === '') throw new MetadataDomainError(`line ${index + 1} is blank`);
    const continues = index + 1 < lines.length;
    const backslash = raw.endsWith('\\');
    scanLine(line, index + 1, offset, atoms, backslash && (continues || ended));
    if (continues) atoms.push({ type: backslash || raw.endsWith('  ') ? 'hardBreak' : 'softBreak' });
    else if (backslash && ended) {
      const previous = atoms.at(-1);
      if (previous?.type === 'text') previous.value += '\\';
      else atoms.push(text('\\'));
    }
    offset += raw.length + 1;
  }
  const children: SourceInline[] = [];
  let opening = -1;
  for (const [index, atom] of atoms.entries()) {
    if (atom.type !== 'star') children.push(atom);
    else if (opening >= 0 && atom.closes && children.length > opening) {
      children.push({ type: 'emphasis', children: children.splice(opening) });
      opening = -1;
    } else if (opening === -1 && atom.opens) opening = children.length;
    else throw new MetadataDomainError(`unsupported emphasis marker at inline ${index + 1}`);
  }
  if (opening >= 0) throw new MetadataDomainError('unsupported unclosed emphasis marker "*"');
  return { ...(id === null ? {} : { id: id[1]! }), children };
}

function attributesOf(attributes: readonly Attribute[], witness?: Witness): { kind?: Kind; attrs?: Attrs } | undefined {
  let kind: Kind | undefined;
  const attrs: [string, string][] = [];
  const names = new Set<string>();
  const faults = new Set<string>();
  if (attributes.length === 0) faults.add('no attributes');
  for (const { name, value } of attributes) {
    if (names.has(name)) faults.add('repeated attribute');
    names.add(name);
    if (kinds.includes(name) && value === undefined) {
      if (kind !== undefined) faults.add('multiple kinds');
      kind = name as Kind;
    } else {
      if (kinds.includes(name)) faults.add('kind with value');
      else if (name !== 'lang' && name !== 'group' && name !== 'preview' && !/^data-[a-z0-9_.-]+$/u.test(name)) {
        faults.add('unknown attribute');
      }
      if (value === undefined) faults.add('missing value');
      else attrs.push([name, value]);
    }
  }
  if (names.has('preview')) {
    if (kind === undefined) faults.add('preview without kind');
    else if (kind === 'download') faults.add('preview with download');
    else if (faults.size === 0) witness?.(`preview with ${kind}`);
  }
  for (const fault of faults) witness?.(fault);
  if (faults.size > 0) return undefined;
  return { ...(kind === undefined ? {} : { kind }), ...(attrs.length === 0 ? {} : { attrs: Object.fromEntries(attrs) }) };
}

// undefined means the tail is absent; null means that it is present but is no caption tail.
function captionAfterFirst(children: readonly Inline[]): Inline[] | null | undefined {
  if (children.length === 1) return undefined;
  const [, lineBreak, emphasis] = children;
  if (children.length === 3 && (lineBreak?.type === 'softBreak' || lineBreak?.type === 'hardBreak') &&
      emphasis?.type === 'emphasis') return emphasis.children;
  return null;
}

interface Location {
  paragraph: boolean;
  first: boolean;
  last: boolean;
}

function fits(kind: Kind, children: readonly Inline[], location: Location, witness?: Witness): boolean {
  const caption = captionAfterFirst(children);
  if (children[0]?.type !== 'link') {
    witness?.('fits: missing first link');
    return false;
  }
  if (caption === null) {
    witness?.('fits: invalid tail');
    return false;
  }
  witness?.(`fits: ${kind} ${caption === undefined ? 'alone' : 'with caption'}`);
  if (location.paragraph && location.first && location.last) return true;
  if (kind === 'download' && caption === undefined) {
    witness?.('fits: inline download');
    return true;
  }
  witness?.(`fits: outside paragraph boundary (${kind})`);
  if (location.paragraph) {
    if (!location.first) witness?.('fits: preceded by a sibling');
    if (!location.last) witness?.('fits: followed by a sibling');
  } else witness?.('fits: within an inline parent');
  return false;
}

interface Pairing {
  warnings: Warning[];
  unpaired: { tag: Tag; parent: readonly SourceInline[] }[];
  witness?: Witness;
}

function pair(nodes: readonly SourceInline[], paragraph: boolean, state: Pairing): Inline[] {
  const output: Inline[] = [];
  const stack: { tag: Tag; position: number; index: number }[] = [];
  const unpaired = (tag: Tag) => {
    state.warnings.push({ code: 'metadata/unpaired', line: tag.line });
    if (tag.tag !== 'selfClosing') state.unpaired.push({ tag, parent: nodes });
  };
  for (const [index, node] of nodes.entries()) {
    if (node.type !== 'htmlInline') {
      output.push(node.type === 'emphasis' ? { type: 'emphasis', children: pair(node.children, false, state) } : node);
      continue;
    }
    const html: Html = { type: 'htmlInline', value: node.value };
    if (node.tag === 'open') {
      state.witness?.('push');
      stack.push({ tag: node, position: output.length, index });
    } else if (node.tag === 'close') {
      const opener = stack.pop();
      if (opener === undefined) {
        state.witness?.('empty stack');
        unpaired(node);
      } else {
        state.witness?.('pop');
        if (stack.length > 0) state.witness?.('pop nested');
        const metadata = attributesOf(opener.tag.attributes, state.witness);
        const children = output.slice(opener.position + 1);
        const location = { paragraph, first: opener.index === 0, last: index === nodes.length - 1 };
        if (metadata === undefined) {
          state.witness?.('malformed attributes');
          state.warnings.push({ code: 'metadata/attributes', line: opener.tag.line });
        } else if (metadata.kind !== undefined && !fits(metadata.kind, children, location, state.witness)) {
          state.witness?.('kind does not fit');
          state.warnings.push({ code: 'resource/content', line: opener.tag.line });
        } else {
          state.witness?.('span formed');
          output.length = opener.position;
          output.push({ type: 'metadataSpan', ...metadata, children });
          continue;
        }
      }
    } else if (node.tag === 'selfClosing') {
      state.witness?.('self-closing');
      unpaired(node);
    } else {
      state.witness?.('uppercase tag');
    }
    output.push(html);
  }
  for (const { tag } of stack) {
    state.witness?.('opener left');
    unpaired(tag);
  }
  return output;
}

function promote(paragraph: Paragraph, witness?: Witness): MetadataReading['block'] {
  const { children, id: identifier } = paragraph;
  const id = identifier === undefined ? {} : { id: identifier };
  const first = children[0];
  const span = children.length === 1 && first?.type === 'metadataSpan' ? first : undefined;
  const body = span?.children ?? children;
  const caption = captionAfterFirst(body);
  const content = body[0];
  const attrs = span?.attrs === undefined ? {} : { attrs: span.attrs };
  if (content?.type === 'image' && caption !== null) {
    witness?.(span !== undefined ? '5.3 image' : caption === undefined ? '5.1 bare image' : '5.1 image caption');
    if (caption !== undefined) witness?.(`caption: ${body[1]!.type}`);
    const { type, ...picture } = content;
    return { type: 'imageBlock', ...picture, ...attrs, ...id, ...(caption === undefined ? {} : { caption }) };
  }
  if (span?.kind !== undefined) {
    if (content?.type !== 'link' || caption === null) throw new Error('resource span passed pairing without fitting');
    witness?.(`5.3 ${span.kind} block`);
    if (caption !== undefined) witness?.(`caption: ${body[1]!.type}`);
    const { url, title, children: label } = content;
    return {
      type: `${span.kind}Block`, url, ...(title === undefined ? {} : { title }), ...attrs, ...id, label,
      ...(caption === undefined ? {} : { caption }),
    };
  }
  if (content?.type === 'link' && content.children[0]?.type === 'image') witness?.('linked image stays');
  witness?.(span === undefined ? '5.1 paragraph stays' : '5.3 paragraph stays');
  return paragraph;
}

export function readMetadata(source: string, witness?: Witness): MetadataReading {
  const { children, ...id } = scan(source);
  const state: Pairing = { warnings: [], unpaired: [], ...(witness === undefined ? {} : { witness }) };
  const paragraph: Paragraph = { type: 'paragraph', ...id, children: pair(children, true, state) };
  if (state.unpaired.some((opener) => opener.tag.tag === 'open' && state.unpaired.some((closer) =>
    closer.tag.tag === 'close' && opener.tag.offset < closer.tag.offset && opener.parent !== closer.parent))) {
    witness?.('pair across parents refused');
  }
  return { block: promote(paragraph, witness), warnings: state.warnings };
}
