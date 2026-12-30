// The definitions that bind (spec §3.4), as the package gives them for a tree.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Block, Definition, FootnoteDefinition } from '../../src/ast.ts';
import { definitions } from '../../src/index.ts';
import { doc, listItem, paragraph, text, unorderedList } from '../helpers/ast-builders.ts';

const link = (label: string, url: string): Definition => ({ type: 'definition', label, url });
const footnote = (label: string, ...children: Block[]): FootnoteDefinition => ({ type: 'footnoteDefinition', label, children });

test('of the definitions with one key, the first in the document binds', () => {
  const [first, second] = [link('a', '/1'), link('A', '/2')];
  assert.equal(definitions(doc([first, second])).link('a'), first);
  assert.equal(definitions(doc([second, first])).link('a'), second);
  const [note, other] = [footnote('1', paragraph([text('a')])), footnote('1', paragraph([text('b')]))];
  assert.equal(definitions(doc([note, other])).footnote('1'), note);
});

test('a label binds by its key: letters of another case and other whitespace are the same', () => {
  const [definition, note] = [link('Two  Words', '/u'), footnote('Straße')];
  const { link: linkOf, footnote: footnoteOf } = definitions(doc([definition, note]));
  assert.equal(linkOf(' two\nwords '), definition);
  assert.equal(footnoteOf('STRASSE'), note);
  // An escape is a part of the key.
  assert.equal(linkOf('two\\ words'), undefined);
});

test('a link and a footnote definition of the same label are apart', () => {
  const [definition, note] = [link('a', '/u'), footnote('a')];
  const both = definitions(doc([note, definition]));
  assert.equal(both.link('a'), definition);
  assert.equal(both.footnote('a'), note);
  assert.equal(definitions(doc([note])).link('a'), undefined);
  assert.equal(definitions(doc([definition])).footnote('a'), undefined);
});

test('a definition binds from inside a block quote, a list item and a footnote definition', () => {
  const [quoted, listed, noted, inner] = [link('a', '/a'), link('b', '/b'), link('c', '/c'), footnote('2')];
  const outer = footnote('1', noted, inner);
  const all = definitions(doc([
    { type: 'blockQuote', children: [quoted] },
    unorderedList([listItem([paragraph([text('x')]), listed])]),
    outer,
    link('a', '/later'),
  ]));
  assert.deepEqual([all.link('a'), all.link('b'), all.link('c')], [quoted, listed, noted]);
  assert.equal(all.link('a'), quoted);
  assert.equal(all.footnote('1'), outer);
  assert.equal(all.footnote('2'), inner);
  // A definition starts before the ones inside it.
  const around = footnote('1', footnote('1'));
  assert.equal(definitions(doc([around])).footnote('1'), around);
});

test('a label that no definition has binds to nothing', () => {
  const none = definitions(doc([paragraph([text('[a]: /u')]), link('b', '/u')]));
  assert.equal(none.link('a'), undefined);
  assert.equal(none.footnote('b'), undefined);
  assert.equal(none.link('constructor'), undefined);
});
