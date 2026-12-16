/**
 * Minimal tree builders for unit tests.
 *
 * These construct plain objects matching `src/ast.ts` shapes. They do not check the conditions of §7.2; a test that
 * needs a tree that breaks them builds one directly.
 */

import type { Block, Document, Heading, Inline, List, ListItem, Paragraph, Text } from '../../src/ast.ts';

export const text = (value: string): Text => ({ type: 'text', value });

export const paragraph = (children: Inline[]): Paragraph => ({ type: 'paragraph', children });

export const heading = (level: Heading['level'], children: Inline[]): Heading => ({ type: 'heading', level, children });

export const doc = (children: Block[] = []): Document => ({ type: 'document', children });

export const listItem = (children: Block[], extra: Partial<Omit<ListItem, 'type' | 'children'>> = {}): ListItem =>
  ({ type: 'listItem', ...extra, children });

export const unorderedList = (items: ListItem[]): List => ({ type: 'list', ordered: false, tight: true, children: items });

/**
 * A left-nested unordered list `depth` items deep, each item a paragraph plus
 * (except the innermost) a child list. Used to prove the traversal is not
 * bounded by the host call stack.
 */
export function deeplyNestedList(depth: number): List {
  let inner: List = unorderedList([listItem([paragraph([text(`leaf ${depth}`)])])]);
  for (let level = depth - 1; level >= 1; level -= 1) {
    inner = unorderedList([listItem([paragraph([text(`level ${level}`)]), inner])]);
  }
  return inner;
}
