// The validator (spec §7.2): each condition is broken alone in a tree that holds every node type and field of §7.1, and
// found with its number and its path.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import type { Document, Inline } from '../../src/ast.ts';
import { format, parse, validate } from '../../src/index.ts';
import { type Field, fieldsByType, type Path } from '../../src/validator/fields.ts';
import { deeplyNestedList, doc, heading, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';
import { nodesOf } from '../helpers/children.ts';
import { recordedInputs } from '../helpers/recordings.ts';

type Fields = Record<string | number, unknown>;

const resource = (type: string): Fields => ({ type, url: 'u', title: 't', reference: { kind: 'full', label: 'r' },
  attrs: { 'data-a': '1', preview: 'p' }, id: 'r', label: [text('l')], caption: [text('c')] });

/** A valid tree with every node type of §7.1 and every field of each; the comments number the blocks. */
function everything(): Fields {
  const target = () => ({ url: 'u', title: 't', reference: { kind: 'shortcut', label: 'r' } });
  const wrappers = ['emphasis', 'strong', 'strikethrough', 'mark', 'insert'].map((type) => ({ type, children: [text('w')] }));
  const values = ['codeSpan', 'superscript', 'subscript', 'inlineMath'].map((type) => ({ type, value: 'v' }));
  return {
    type: 'document',
    children: [
      { type: 'paragraph', id: 'p', children: [text('a'), { type: 'softBreak' }, text('b'), { type: 'hardBreak' }, ...wrappers, ...values] }, // 0
      { type: 'paragraph', children: [ // 1
        { type: 'link', ...target(), children: [text('l')] },
        { type: 'image', ...target(), alt: [text('i')] },
        { type: 'htmlInline', value: '<b>' },
        { type: 'footnoteReference', label: 'N ' },
        { type: 'metadataSpan', attrs: { lang: 'fr', 'data-a': '1' }, children: [text('m')] },
        { type: 'metadataSpan', kind: 'download', attrs: { group: 'g' }, children: [{ type: 'link', url: 'u', children: [] }] },
      ] },
      { type: 'heading', level: 1, id: 'h', children: [text('h')] }, // 2
      { type: 'thematicBreak', id: 't' }, // 3
      { type: 'blockQuote', id: 'q', attribution: [text('a')], children: [paragraph([text('q')])] }, // 4
      { type: 'list', ordered: true, start: 1, tight: true, id: 'l', children: [ // 5
        { type: 'listItem', checked: true, children: [paragraph([text('i')])] }] },
      { type: 'codeBlock', info: 'js', id: 'c', value: 'x\n' }, // 6
      { type: 'htmlBlock', value: '<div>\na\n' }, // 7
      { type: 'definition', label: 'r', url: 'u', title: 't' }, // 8
      { type: 'table', align: ['none', 'left'], id: 't', // 9
        head: { type: 'tableRow', children: [{ type: 'tableCell', children: [text('a')] }, { type: 'tableCell', children: [] }] },
        body: [{ type: 'tableRow', children: [{ type: 'tableCell', children: [] }, { type: 'tableCell', children: [text('b')] }] }] },
      { type: 'footnoteDefinition', label: 'n', id: 'f', children: [paragraph([text('n')])] }, // 10
      { type: 'container', form: 'fenced', containerType: '1a', title: 't', attrs: { any: '1' }, id: 'c', children: [] }, // 11
      { type: 'container', form: 'lined', containerType: 'Note', children: [] }, // 12
      { type: 'container', form: 'alert', containerType: 'tip', children: [] }, // 13
      { type: 'definitionList', id: 'd', children: [ // 14
        { type: 'definitionItem', tight: true, id: 'i', term: [text('t')], children: [{ type: 'definitionDetails', children: [] }] }] },
      { type: 'mathBlock', info: 'i', id: 'm', value: 'x\n' }, // 15
      { type: 'imageBlock', url: 'u', title: 't', reference: { kind: 'collapsed', label: 'r' }, attrs: { lang: 'fr' }, id: 'i', // 16
        alt: [text('a')], caption: [text('c')] },
      resource('videoBlock'), resource('audioBlock'), resource('embedBlock'), resource('downloadBlock'), // 17 to 20
    ],
  };
}

/** `everything`, with `value` at `path`; `undefined` stands for a field that is absent. */
function treeWith(path: Path, value: unknown): unknown {
  const tree = everything();
  if (path.length === 0) return value;
  let holder = tree;
  for (const name of path.slice(0, -1)) holder = holder[name] as Fields;
  holder[path.at(-1)!] = value;
  return tree;
}

/** The conditions that a tree breaks, each with its path. */
function brokenBy(tree: unknown): [number, Path][] {
  const result = validate(tree);
  if (result.status === 'resource') throw new Error(result.message);
  return result.status === 'ok' ? [] : result.problems.map(({ condition, path }) => [condition, path]);
}

const child = (index: number, ...path: Path): Path => ['children', index, ...path];

interface Fault {
  readonly condition: number;
  /** Where the tree changes, and to what. */
  readonly at: Path;
  readonly value: unknown;
  /** The path that the validator names, when it is not `at`. */
  readonly named?: Path;
}

const faults: Readonly<Record<string, Fault>> = {
  // Condition 1, for each kind of field.
  'a tree that is no node': { condition: 1, at: [], value: null },
  'a root that is no document': { condition: 1, at: [], value: { type: 'paragraph', children: [text('a')] } },
  'a string that is a number': { condition: 1, at: child(6, 'value'), value: 7 },
  'a string that is null': { condition: 1, at: child(8, 'title'), value: null },
  'a required field that is absent': { condition: 1, at: child(8, 'url'), value: undefined },
  'a boolean that is a string': { condition: 1, at: child(5, 'tight'), value: 'true' },
  'an optional boolean that is null': { condition: 1, at: child(5, 'children', 0, 'checked'), value: null },
  'an id that is no identifier': { condition: 1, at: child(3, 'id'), value: 'a b' },
  'an id that is empty': { condition: 1, at: child(3, 'id'), value: '' },
  'an id that is no string': { condition: 1, at: child(3, 'id'), value: 7 },
  'a level of 7': { condition: 1, at: child(2, 'level'), value: 7 },
  'a level between two': { condition: 1, at: child(2, 'level'), value: 1.5 },
  'a start that is no whole number': { condition: 1, at: child(5, 'start'), value: 1.5 },
  'a start of a list that is not ordered': { condition: 1, at: child(5, 'ordered'), value: false, named: child(5, 'start') },
  'an align that is no array': { condition: 1, at: child(9, 'align'), value: 'none' },
  'an alignment that is none': { condition: 1, at: child(9, 'align', 1), value: 'centre' },
  'a form that is none': { condition: 1, at: child(11, 'form'), value: 'open' },
  'attrs that are an array': { condition: 1, at: child(11, 'attrs'), value: ['a'] },
  'an attribute that is no string': { condition: 1, at: child(11, 'attrs', 'any'), value: 1 },
  'a reference that is a string': { condition: 1, at: child(1, 'children', 0, 'reference'), value: 'r' },
  'a reference of no kind': { condition: 1, at: child(1, 'children', 0, 'reference', 'kind'), value: 'inline' },
  'a reference without a label': { condition: 1, at: child(1, 'children', 0, 'reference', 'label'), value: undefined },
  'a field that a reference does not have': { condition: 1, at: child(1, 'children', 0, 'reference', 'url'), value: 'u' },
  'a kind that is none': { condition: 1, at: child(1, 'children', 5, 'kind'), value: 'picture' },
  'a field that §7.1 does not list': { condition: 1, at: child(0, 'level'), value: 1 },
  'a field of the prototype\'s name': { condition: 1, at: child(3), value: JSON.parse('{ "type": "thematicBreak", "__proto__": {} }') as unknown,
    named: child(3, '__proto__') },
  'children that are no array': { condition: 1, at: child(4, 'children'), value: { 0: paragraph([text('a')]), length: 1 } },
  'children that are absent': { condition: 1, at: child(4, 'children'), value: undefined },
  'an optional list of nodes that is null': { condition: 1, at: child(16, 'caption'), value: null },
  'a block that is null': { condition: 1, at: child(3), value: null },
  'a block that is an array': { condition: 1, at: child(3), value: [] },
  'a hole among the blocks': { condition: 1, at: child(3), value: undefined },
  'a node of no type': { condition: 1, at: child(3, 'type'), value: undefined, named: child(3) },
  'a node of an unknown type': { condition: 1, at: child(3), value: { type: 'constructor' } },
  'an inline where a block stands': { condition: 1, at: child(3), value: text('a') },
  'a block where an inline stands': { condition: 1, at: child(0, 'children', 0), value: paragraph([text('a')]) },
  'a document in a document': { condition: 1, at: child(3), value: doc([]) },
  'a block where a list item stands': { condition: 1, at: child(5, 'children', 0), value: paragraph([text('a')]) },
  'a list item where a block stands': { condition: 1, at: child(3), value: { type: 'listItem', children: [] } },
  'a cell where the head stands': { condition: 1, at: child(9, 'head'), value: { type: 'tableCell', children: [] } },
  'a head that is absent': { condition: 1, at: child(9, 'head'), value: undefined },
  'a cell where a row stands': { condition: 1, at: child(9, 'body', 0), value: { type: 'tableCell', children: [] } },
  'a row where a cell stands': { condition: 1, at: child(9, 'head', 'children', 1), value: { type: 'tableRow', children: [] } },
  'a details where an item stands': { condition: 1, at: child(14, 'children', 0), value: { type: 'definitionDetails', children: [] } },
  'a block where a details stands': { condition: 1, at: child(14, 'children', 0, 'children', 0), value: paragraph([text('a')]) },
  'an inline that is a string': { condition: 1, at: child(14, 'children', 0, 'term', 0), value: 'a' },

  'an empty paragraph': { condition: 2, at: child(0, 'children'), value: [] },
  ...Object.fromEntries(['emphasis', 'strong', 'strikethrough', 'mark', 'insert'].map((type, index): [string, Fault] =>
    [`an empty node \`${type}\``, { condition: 2, at: child(0, 'children', 4 + index, 'children'), value: [] }])),
  'an empty text': { condition: 2, at: child(2, 'children', 0, 'value'), value: '' },
  'an empty code span': { condition: 2, at: child(0, 'children', 9, 'value'), value: '' },
  'an empty superscript': { condition: 2, at: child(0, 'children', 10, 'value'), value: '' },
  'an empty subscript': { condition: 2, at: child(0, 'children', 11, 'value'), value: '' },
  'an empty formula': { condition: 2, at: child(0, 'children', 12, 'value'), value: '' },
  'an empty list': { condition: 2, at: child(5, 'children'), value: [] },
  'an empty definition list': { condition: 2, at: child(14, 'children'), value: [] },
  'an empty term': { condition: 2, at: child(14, 'children', 0, 'term'), value: [] },
  'a definition item without details': { condition: 2, at: child(14, 'children', 0, 'children'), value: [] },

  'two texts of a paragraph': { condition: 3, at: child(0, 'children', 3), value: text('c') },
  'two texts of a cell': { condition: 3, at: child(9, 'head', 'children', 1, 'children'), value: [text('a'), text('b')],
    named: child(9, 'head', 'children', 1, 'children', 1) },
  'two texts of an emphasis': { condition: 3, at: child(0, 'children', 4, 'children', 1), value: text('c') },
  'two texts of an attribution': { condition: 3, at: child(4, 'attribution', 1), value: text('c') },
  'two texts of a term': { condition: 3, at: child(14, 'children', 0, 'term', 1), value: text('c') },
  'two texts of an alt': { condition: 3, at: child(16, 'alt', 1), value: text('c') },
  'two texts of a label': { condition: 3, at: child(17, 'label', 1), value: text('c') },
  'two texts of a caption': { condition: 3, at: child(17, 'caption', 1), value: text('c') },

  'code without its last line ending': { condition: 4, at: child(6, 'value'), value: 'x\ny' },
  'a formula without its last line ending': { condition: 4, at: child(15, 'value'), value: 'x' },

  'a head of fewer cells': { condition: 5, at: child(9, 'head', 'children'), value: [], named: child(9, 'head') },
  'a row of more cells': { condition: 5, at: child(9, 'body', 0, 'children', 2), value: { type: 'tableCell', children: [] },
    named: child(9, 'body', 0) },

  'an ordered list without a start': { condition: 6, at: child(5, 'start'), value: undefined },
  'a start below 0': { condition: 6, at: child(5, 'start'), value: -1 },
  'a start above 999,999,999': { condition: 6, at: child(5, 'start'), value: 1_000_000_000 },

  'a footnote reference without a definition': { condition: 7, at: child(1, 'children', 3, 'label'), value: 'm' },
  'a footnote definition of another key': { condition: 7, at: child(10, 'label'), value: 'm', named: child(1, 'children', 3, 'label') },

  // The nodes that can have a `reference`: a link, an image, an image block and the four resource blocks.
  ...Object.fromEntries([child(1, 'children', 0), child(1, 'children', 1), ...[16, 17, 18, 19, 20].map((index) => child(index))]
    .flatMap((node): [string, Fault][] => [
      [`a reference without a definition at ${node.join('.')}`, { condition: 7, at: [...node, 'reference', 'label'], value: 'q' }],
      [`a url that is not the definition's at ${node.join('.')}`, { condition: 7, at: [...node, 'url'], value: 'v' }],
      [`a title that is not the definition's at ${node.join('.')}`, { condition: 7, at: [...node, 'title'], value: 'T' }],
      [`a title that only the definition has at ${node.join('.')}`, { condition: 7, at: [...node, 'title'], value: undefined }],
    ])),

  'an attribution of an empty quote': { condition: 8, at: child(4, 'children'), value: [], named: child(4, 'attribution') },

  'a type with a space': { condition: 9, at: child(11, 'containerType'), value: 'a b' },
  'a type with a bracket': { condition: 9, at: child(11, 'containerType'), value: 'a[' },
  'a type of a lined container with a space': { condition: 9, at: child(12, 'containerType'), value: 'a b' },
  'a type of a lined container that begins with a digit': { condition: 9, at: child(12, 'containerType'), value: '1a' },
  'a lined container without a type': { condition: 9, at: child(12, 'containerType'), value: undefined },
  'a lined container in a quote': { condition: 9, at: child(4, 'children', 0),
    value: { type: 'container', form: 'lined', containerType: 'Note', children: [] } },
  'an alert of another type': { condition: 9, at: child(13, 'containerType'), value: 'TIP' },
  'an alert without a type': { condition: 9, at: child(13, 'containerType'), value: undefined },
  'an alert with attributes': { condition: 9, at: child(13, 'attrs'), value: { a: '1' } },

  'a metadata span without a kind and attributes': { condition: 10, at: child(1, 'children', 4, 'attrs'), value: undefined,
    named: child(1, 'children', 4) },
  'a metadata span with no attribute': { condition: 10, at: child(1, 'children', 4, 'attrs'), value: {} },
  'an attribute of another name': { condition: 10, at: child(1, 'children', 4, 'attrs', 'title'), value: 't' },
  'a preview without a kind': { condition: 10, at: child(1, 'children', 4, 'attrs', 'preview'), value: 'p' },
  'a preview beside a download': { condition: 10, at: child(1, 'children', 5, 'attrs', 'preview'), value: 'p' },
  'a video that is an inline': { condition: 10, at: child(1, 'children', 4, 'kind'), value: 'video' },
  'an audio that is an inline': { condition: 10, at: child(1, 'children', 4, 'kind'), value: 'audio' },
  'an embed that is an inline': { condition: 10, at: child(1, 'children', 4, 'kind'), value: 'embed' },
  'a download of a text': { condition: 10, at: child(1, 'children', 5, 'children', 0), value: text('a'), named: child(1, 'children', 5, 'children') },
  'a download of a link and more': { condition: 10, at: child(1, 'children', 5, 'children', 1), value: text('a'),
    named: child(1, 'children', 5, 'children') },
  'an empty download': { condition: 10, at: child(1, 'children', 5, 'children'), value: [] },

  'an HTML block that is a paragraph': { condition: 11, at: child(7, 'value'), value: 'a\n' },
  'an HTML block that is empty': { condition: 11, at: child(7, 'value'), value: '' },
  'an HTML block and a paragraph': { condition: 11, at: child(7, 'value'), value: '<!-- a -->\nb\n' },
  'an HTML block that a blank line ends': { condition: 11, at: child(7, 'value'), value: '<div>\n\n' },
  'an HTML block without its last line ending': { condition: 11, at: child(7, 'value'), value: '<div>' },
  'an HTML block behind a definition': { condition: 11, at: child(7, 'value'), value: '[a]: /u\n<div>\n' },
  'raw HTML that is text': { condition: 11, at: child(1, 'children', 2, 'value'), value: 'b' },
  'raw HTML that is not closed': { condition: 11, at: child(1, 'children', 2, 'value'), value: '<!-- a' },
  'raw HTML and a text': { condition: 11, at: child(1, 'children', 2, 'value'), value: '<b>a' },
  'raw HTML with a NUL': { condition: 11, at: child(1, 'children', 2, 'value'), value: '<?\0?>' },
  'raw HTML with a carriage return': { condition: 11, at: child(1, 'children', 2, 'value'), value: '<?\r?>' },
  'raw HTML with a lone surrogate': { condition: 11, at: child(1, 'children', 2, 'value'), value: '<?\ud800?>' },
};

test('a tree of every node type and field is valid', () => {
  assert.deepEqual(brokenBy(everything()), []);
  const nodes = nodesOf(everything() as unknown as Document);
  for (const [type, fields] of Object.entries(fieldsByType)) {
    const given = new Set(nodes.filter((node) => node.type === type).flatMap((node) => Object.keys(node)));
    assert.deepEqual(new Set(['type', ...Object.keys(fields)]), given, type);
  }
});

for (const [name, { condition, at, value, named = at }] of Object.entries(faults)) {
  test(`condition ${condition}: ${name}`, () => {
    assert.deepEqual(brokenBy(treeWith(at, value)), [[condition, named]]);
  });
}

test('each condition of §7.2 has a fault', () => {
  assert.deepEqual([...new Set(Object.values(faults).map(({ condition }) => condition))], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test('the fields of each node are those of the tables of §7.1, in their order', () => {
  const specification = readFileSync(join(import.meta.dirname, '../../vendor/spec/spec.md'), 'utf8');
  const section = specification.slice(specification.indexOf('### 7.1 '), specification.indexOf('### 7.2 '));
  const roles: Readonly<Record<string, string>> = { blocks: 'block', inlines: 'inline' };
  const stated: Record<string, string[]> = {};
  for (const [, types, fields] of section.matchAll(/^\| (`.*?) \| (.*) \|$/gmu)) {
    // A field is `name` or `name?`, and what it holds follows in parentheses.
    const list = [...fields!.matchAll(/`(\w+\??)`(?: \(`?(\w+))?/gu)].map(([, field, holds = '']) => `${field} ${roles[holds] ?? holds}`);
    for (const [, type] of types!.matchAll(/`(\w+)`/gu)) stated[type!] = list;
  }
  // What the tables say of a value is in the faults above.
  const nodeRole = (field: Field) => (field.kind === 'value' ? '' : field.role);
  const isNodeField = (entry: string) => Object.hasOwn(fieldsByType, entry.split(' ')[1]!) || /(?:block|inline)$/u.test(entry);
  assert.deepEqual(
    Object.fromEntries(Object.entries(fieldsByType).map(([type, fields]) =>
      [type, Object.entries(fields).map(([name, field]) => `${name}${field.isOptional ? '?' : ''} ${nodeRole(field)}`)])),
    Object.fromEntries(Object.entries(stated).map(([type, list]) =>
      [type, list.map((entry) => (isNodeField(entry) ? entry : `${entry.split(' ')[0]} `))])),
  );
});

test('a reference names the first definition of its key in document order, and an absent title is an empty one', () => {
  const definition = (label: string, url: string, title?: string): Fields => ({ type: 'definition', label, url, title });
  const link = (url: string, title?: string): Fields =>
    paragraph([{ type: 'link', url, title, reference: { kind: 'full', label: ' R' }, children: [] }] as never) as unknown as Fields;
  const brokenIn = (...children: Fields[]) => brokenBy({ type: 'document', children });
  const at = (...path: Path): Path => child(0, 'children', 0, ...path);

  // The one in the quote comes first, also behind the reference.
  const quote = { type: 'blockQuote', children: [definition('r', 'u')] };
  assert.deepEqual(brokenIn(link('u'), quote, definition('r', 'v', 't')), []);
  assert.deepEqual(brokenIn(link('v', 't'), quote, definition('r', 'v', 't')), [[7, at('url')], [7, at('title')]]);

  assert.deepEqual(brokenIn(link('u', ''), definition('r', 'u')), []);
  assert.deepEqual(brokenIn(link('u'), definition('r', 'u', '')), []);
  // A footnote definition is none.
  assert.deepEqual(brokenIn(link('u'), { type: 'footnoteDefinition', label: 'r', children: [] }), [[7, at('reference', 'label')]]);
  // A definition with a fault of its own is there, and has no target to compare with.
  assert.deepEqual(brokenIn(link('u'), { ...definition('r', 'v'), url: 7 }), [[1, child(1, 'url')]]);
  assert.deepEqual(brokenIn(link('u'), { ...definition('r', 'u'), label: 7 }), [[1, child(1, 'label')], [7, at('reference', 'label')]]);
});

test('a target that is not the definition\'s says what to change', () => {
  const messagesOf = (path: Path, value: unknown): string[] => {
    const result = validate(treeWith(path, value));
    return result.status === 'invalid' ? result.problems.map(({ message }) => message) : [];
  };
  const link = child(1, 'children', 0);
  assert.deepEqual(messagesOf([...link, 'url'], 'v'),
    ['must be the `url` of the `definition` that the `reference` names: change the definition too, or drop the `reference`']);
  assert.deepEqual(messagesOf([...link, 'title'], 'v'),
    ['must be the `title` of the `definition` that the `reference` names: change the definition too, or drop the `reference`']);
  assert.deepEqual(messagesOf([...link, 'reference', 'label'], 'q'),
    ['no `definition` of the document has the key of this label: add the definition, or drop the `reference`']);
});

test('the inlines and blocks that a reading gives empty may be empty', () => {
  const inlines: Inline[] = [{ type: 'link', url: 'u', children: [] }, { type: 'image', url: 'u', alt: [] },
    { type: 'metadataSpan', attrs: { lang: 'fr' }, children: [] }];
  assert.deepEqual(brokenBy(doc([paragraph(inlines), heading(1, []), { type: 'blockQuote', children: [] }])), []);
});

test('every condition is named at each place, the faults of the fields first', () => {
  const tree = doc([paragraph([]), { type: 'blockQuote', children: [{ type: 'heading', level: 7 as 6, children: [text('a'), text('')] }] },
    paragraph([text('b'), text('c')])]);
  assert.deepEqual(brokenBy(tree), [
    [1, child(1, 'children', 0, 'level')],
    [2, child(0, 'children')],
    // The other conditions of the heading are not checked, those of its text are.
    [2, child(1, 'children', 0, 'children', 1, 'value')],
    [3, child(2, 'children', 1)],
  ]);
  assert.deepEqual(brokenBy(treeWith(child(9, 'body', 0), { type: 'tableRow', children: [], id: 'a' })), [[1, child(9, 'body', 0, 'id')]]);
  // A node at a wrong place is checked like any other.
  assert.deepEqual(brokenBy(doc([text('') as unknown as Document['children'][0]])), [[1, child(0)], [2, child(0, 'value')]]);
});

test('a type that no node has is one fault, and so is the type that no alert has', () => {
  assert.deepEqual(brokenBy({ type: 'unknown', children: [] }), [[1, []]]);
  assert.deepEqual(brokenBy(doc([{ type: 'unknown' } as unknown as Document['children'][0]])), [[1, child(0)]]);
  // The rule on the characters of a type holds for a container that is no alert.
  const alert = { type: 'container', form: 'alert', containerType: 'a]', children: [] };
  assert.deepEqual(brokenBy({ type: 'document', children: [alert] }), [[9, child(0, 'containerType')]]);
});

test('an HTML block may begin with each indentation that the reader gives one, and with no other', () => {
  let indentations = [''];
  for (let length = 1; length <= 4; length += 1) indentations = indentations.flatMap((each) => ['', ' ', '\t'].map((next) => each + next));
  const read = new Set<string>();
  // What stands before the block decides how far a tab reaches: here from each of the 4 columns between two tab stops.
  for (const before of ['', '10.  a\n     ', '> ', '1. a\n   ']) {
    for (const indentation of indentations) {
      const reading = parse(`${before}${indentation}<div>\n`);
      assert.ok(reading.status === 'ok');
      for (const node of nodesOf(reading.document)) if (node.type === 'htmlBlock') read.add(node.value);
    }
  }
  const valid = indentations.map((indentation) => `${indentation}<div>\n`).filter((value) => brokenBy(doc([{ type: 'htmlBlock', value }])).length === 0);
  assert.deepEqual(new Set(valid), read);
  assert.ok(read.has('  \t<div>\n') && !read.has('    <div>\n'));
});

/**
 * What a full reading says of condition 11: whether it gives one HTML block and nothing else, with this value. A tab in
 * the indentation of the first line reaches 1 column where the block stands at some place, so it is read as a space.
 */
function readsAsHtmlBlock(value: string): boolean {
  const source = value.replace(/^( *)\t/u, '$1 ');
  const reading = parse(source);
  assert.ok(reading.status === 'ok');
  const block = reading.document.children[0];
  return block?.type === 'htmlBlock' && block.value === source;
}

test('condition 11 says of a value what a full reading says: the HTML blocks of CommonMark and small changes of them', () => {
  const values = new Set<string>();
  for (const { bytes } of recordedInputs('commonmark-0.31.2')) {
    const reading = parse(bytes);
    assert.ok(reading.status === 'ok');
    for (const node of nodesOf(reading.document)) if (node.type === 'htmlBlock') values.add(node.value);
  }
  assert.ok(values.size > 30, `${values.size} values`);
  const inserted = ['', ' ', '\t', '\n', '\r', '\v\n', '<', '>', '/', '-', 'a', '\0', '\ud800', '\ufeff', '-->', '</pre>', '<div>\n', '<!--\n'];
  const verdicts = { valid: 0, invalid: 0 };
  const compare = (value: string): void => {
    const isValid = brokenBy(doc([{ type: 'htmlBlock', value }])).length === 0;
    assert.equal(isValid, readsAsHtmlBlock(value), JSON.stringify(value));
    verdicts[isValid ? 'valid' : 'invalid'] += 1;
  };
  for (const value of values) {
    compare(value);
    for (let index = 0; index <= value.length; index += 1) {
      for (const text of inserted) compare(value.slice(0, index) + text + value.slice(index));
      compare(value.slice(0, index) + value.slice(index + 1));
    }
  }
  assert.ok(verdicts.valid > 1000 && verdicts.invalid > 1000, JSON.stringify(verdicts));
});

test('a tree is read by its own enumerable fields and its arrays by length and index, undefined as absent', () => {
  class Break {
    readonly type = 'thematicBreak';
    get id() { return 'a b'; }
  }
  const children = [new Break() as unknown as Document['children'][0]];
  assert.deepEqual(brokenBy({ type: 'document', children: Object.assign(children, { other: 1 }) }), []);
  assert.deepEqual(brokenBy(Object.create(doc([]))), [[1, []]], 'the fields of a prototype');
  assert.deepEqual(brokenBy({ ...doc([]), [Symbol('a')]: 1, other: undefined }), []);
  assert.deepEqual(brokenBy({ ...doc([]), other: null }), [[1, ['other']]]);
  const attrs = JSON.parse('{ "__proto__": "a" }') as Record<string, string>;
  assert.deepEqual(brokenBy(doc([{ type: 'container', form: 'fenced', attrs, children: [] }])), []);
  // The copy keeps the attribute, so that the writing is found to differ.
  assert.equal(format(doc([{ type: 'container', form: 'fenced', attrs, children: [] }])).status, 'differs');
});

test('an error that a getter of the caller throws passes through, but a RangeError', () => {
  const treeThatThrows = (fault: Error) => doc([{ type: 'codeBlock', get value(): string { throw fault; } }]);
  const fault = new TypeError('of the caller');
  assert.throws(() => validate(treeThatThrows(fault)), fault);
  assert.throws(() => format(treeThatThrows(fault)), fault);
  // The host throws one when it refuses a string or a call, and nothing tells the two apart.
  assert.deepEqual(validate(treeThatThrows(new RangeError('refused'))), { status: 'resource', message: 'refused' });
});

test('a node that holds itself is a fault, and one that stands at two places is two nodes', () => {
  const quote: { type: 'blockQuote'; children: Document['children'] } = { type: 'blockQuote', children: [paragraph([text('a')])] };
  quote.children.push(unorderedList([{ type: 'listItem', children: [quote] }]));
  assert.deepEqual(brokenBy(doc([quote])), [[1, child(0, 'children', 1, 'children', 0, 'children', 0)]]);
  const twice = paragraph([text('a')]);
  assert.deepEqual(format(doc([twice, { type: 'blockQuote', children: [twice, twice] }])), { status: 'ok', source: 'a\n\n> a\n>\n> a\n' });
});

test('format gives the problems of a tree that is not valid, and writes the tree as it was checked', () => {
  const broken = doc([paragraph([])]);
  assert.deepEqual(format(broken), validate(broken));
  assert.equal(format(broken).status, 'invalid');
  assert.throws(() => format(doc([]), { maxNodes: -1 }), /maxNodes must be a number/u);

  // Each field is read once, so that a value that changes after the check does not reach the writing.
  let reads = 0;
  const changing = { type: 'text', get value() { reads += 1; return reads === 1 ? 'checked' : ''; } } as const;
  assert.deepEqual(format(doc([paragraph([changing])])), { status: 'ok', source: 'checked\n' });
  assert.equal(reads, 1);
});

test('the block that differs is the node of the caller\'s tree', () => {
  const touching = paragraph(['a', 'b'].map((value) => ({ type: 'mark', children: [text(value)] })));
  const result = format(doc([{ type: 'blockQuote', children: [touching] }]));
  assert.ok(result.status === 'differs');
  assert.equal(result.block, touching);
});

test('a tree with a NUL or a lone surrogate in a string has no writing', () => {
  for (const character of ['\0', '\ud800', '\udc00']) {
    const value = `a${character}b`;
    const link = (fields: object) => doc([paragraph([{ type: 'link', url: 'u', children: [text('l')], ...fields }])]);
    const trees: Record<string, Document> = {
      text: doc([paragraph([text(value)])]),
      code: doc([{ type: 'codeBlock', value: value + '\n' }]),
      destination: link({ url: value }),
      title: link({ title: value }),
      attribute: doc([paragraph([{ type: 'metadataSpan', attrs: { 'data-a': value }, children: [text('m')] }])]),
      label: doc([paragraph([{ type: 'footnoteReference', label: value }]),
        { type: 'footnoteDefinition', label: value, children: [paragraph([text('n')])] }]),
    };
    for (const [name, tree] of Object.entries(trees)) assert.equal(format(tree).status, 'differs', name);
    assert.equal(format(doc([{ ...paragraph([text('a')]), id: value }])).status, 'invalid');
    assert.equal(format(doc([paragraph([{ type: 'htmlInline', value: `<?${character}?>` }])])).status, 'invalid');
  }
});

test('an ordered list may start at 0 and at 999,999,999 (condition 6)', () => {
  const list = (start: number) => doc([{ type: 'list', ordered: true, start, tight: true,
    children: [{ type: 'listItem', children: [paragraph([text('a')])] }] }]);
  for (const start of [0, 999_999_999]) assert.deepEqual(format(list(start)), { status: 'ok', source: `${start}. a\n` });
});

test('an HTML block holds a surrogate pair of each corner of the range', () => {
  for (const character of ['\u{10000}', '\u{103ff}', '\u{10fc00}', '\u{10ffff}']) {
    const value = `<div>${character}\n`;
    assert.deepEqual(format(doc([{ type: 'htmlBlock', value }])), { status: 'ok', source: value });
  }
});

test('maxNodes bounds the nodes of a tree and maxFrames the nesting of its blocks, as in a reading', () => {
  const table = '> | a |\n> | - |\n> | b |';
  const reading = parse(table);
  assert.ok(reading.status === 'ok');
  // Besides the document: the quote, the table, two rows, two cells and two texts.
  assert.deepEqual(validate(reading.document, { maxNodes: 8 }), { status: 'ok' });
  assert.deepEqual(validate(reading.document, { maxNodes: 7 }),
    { status: 'resource', message: 'the tree holds more nodes than maxNodes (7)' });
  // The document, the quote and the table: the rows and the cells of a table do not count in the reader either.
  assert.equal(parse(table, { maxFrames: 3 }).status, 'ok');
  assert.deepEqual(validate(reading.document, { maxFrames: 3 }), { status: 'ok' });
  assert.deepEqual(validate(reading.document, { maxFrames: 2 }),
    { status: 'resource', message: 'the blocks nest deeper than maxFrames (2)' });
  // Each list is two blocks; without the limit, no depth is too much for the walk.
  assert.equal(validate(doc([deeplyNestedList(500)])).status, 'resource');
  assert.equal(validate(doc([deeplyNestedList(20_000)]), { maxFrames: Infinity }).status, 'ok');
});
