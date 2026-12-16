/**
 * A reader for the XML that cmark-gfm and commonmark.js write with `-t xml` (test/oracle/recordings/). It reads the
 * subset those writers emit: a declaration, a doctype, elements with double-quoted attributes, and text with the
 * entities `&amp;`, `&lt;`, `&gt;`, `&quot;` and numeric references. Anything else is an error, so that a recording
 * the comparison cannot read fails loudly instead of comparing a part of it.
 */

export interface XmlElement {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: XmlElement[];
  /** The text the element holds directly, for the elements that hold text instead of elements. */
  text: string;
}

const prolog = /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<!DOCTYPE document SYSTEM "CommonMark\.dtd">\n/u;
// cmark-gfm writes a node type it has no XML name for, a footnote reference or definition, as `<unknown>`.
const tag = /<(\/?)(<unknown>|[a-z_]+)((?: [a-z:]+="[^"]*")*) ?(\/?)>/uy;
const attribute = / ([a-z:]+)="([^"]*)"/gu;

function unescape(text: string): string {
  return text.replace(/&(?:(amp|lt|gt|quot)|#([0-9]+)|#x([0-9a-fA-F]+));|&/gu, (whole, name: string | undefined,
    decimal: string | undefined, hex: string | undefined) => {
    if (name !== undefined) return { amp: '&', lt: '<', gt: '>', quot: '"' }[name]!;
    if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10));
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
    throw new Error(`unexpected ${JSON.stringify(whole)} in oracle XML`);
  });
}

export function parseOracleXml(xml: string): XmlElement {
  const head = prolog.exec(xml);
  if (head === null) throw new Error('oracle XML without the expected prolog');
  const stack: XmlElement[] = [];
  let root: XmlElement | undefined;
  let position = head[0].length;
  while (position < xml.length) {
    const open = xml.indexOf('<', position);
    const between = xml.slice(position, open < 0 ? xml.length : open);
    const parent = stack.at(-1);
    if (parent !== undefined) parent.text += unescape(between);
    else if (between.trim() !== '') throw new Error(`text outside the document element: ${JSON.stringify(between)}`);
    if (open < 0) break;
    tag.lastIndex = open;
    const match = tag.exec(xml);
    if (match === null) throw new Error(`unreadable oracle XML at ${JSON.stringify(xml.slice(open, open + 40))}`);
    const [whole, closing, name, attributeText, selfClosing] = match as unknown as [string, string, string, string, string];
    position = open + whole.length;
    if (closing === '/') {
      const element = stack.pop();
      if (element?.name !== name) throw new Error(`closing ${name} does not close ${element?.name}`);
      continue;
    }
    const attributes = new Map<string, string>();
    for (const [, key, value] of attributeText.matchAll(attribute)) attributes.set(key!, unescape(value!));
    const element: XmlElement = { name, attributes, children: [], text: '' };
    if (parent !== undefined) parent.children.push(element);
    else if (root === undefined) root = element;
    else throw new Error('a second document element');
    if (selfClosing !== '/') stack.push(element);
  }
  if (root === undefined || stack.length > 0) throw new Error('oracle XML without a closed document element');
  return root;
}
