import type { BookshelfDefinition } from '@/types/bookshelf';
import { createBookshelf, DEFAULT_BOOKSHELF_ID } from '@/services/bookshelves/definitions';

/**
 * A reading list is a tag plus a shelf that shows the books with that tag:
 * a book can be on many lists, and the shelf sits at the top of the library.
 */
export const listShelf = (name: string): BookshelfDefinition => ({
  ...createBookshelf(name),
  layout: 'carousel',
  // The books themselves, not the library's folder grouping.
  useGlobalGrouping: false,
  groupBy: 'none',
  filters: {
    type: 'group',
    match: 'all',
    children: [
      { type: 'rule', field: 'tags', kind: 'collection', operator: 'contains', value: name },
    ],
  },
});

const showsTag = (shelf: BookshelfDefinition, tag: string) =>
  shelf.filters.children.some(
    (c) => c.type === 'rule' && c.field === 'tags' && c.operator === 'contains' && c.value === tag,
  );

/** The shelves with a new list first; an existing list keeps its place, shown ungrouped. */
export const withListShelf = (shelves: BookshelfDefinition[], name: string) =>
  shelves.some((s) => showsTag(s, name))
    ? shelves.map((s) =>
        showsTag(s, name) ? { ...s, useGlobalGrouping: false, groupBy: 'none' as const } : s,
      )
    : [listShelf(name), ...shelves];

/** The reading lists among the shelves (as made by listShelf), by name. */
export const listNames = (shelves: BookshelfDefinition[]) =>
  shelves.flatMap((s) => {
    const [rule, ...rest] = s.filters.children;
    const isList =
      !rest.length &&
      s.layout === 'carousel' &&
      s.useGlobalGrouping === false &&
      rule?.type === 'rule' &&
      rule.field === 'tags' &&
      rule.operator === 'contains';
    return isList ? [String(rule.value)] : [];
  });

/**
 * The Library shelf (every book), and a folder opened from it, is always a
 * grid of full covers: as a row a long library hides almost everything.
 */
export const lockLibraryShelf = (shelf: BookshelfDefinition): BookshelfDefinition =>
  shelf.id === DEFAULT_BOOKSHELF_ID ? { ...shelf, layout: 'grid' } : shelf;

/**
 * Which list a selection belongs to, after one more book is picked on
 * `shelf`: the list while every pick is on the same list row, else null.
 * Delete only removes books from a list when this is a list.
 */
export const nextSelectionList = (
  prev: string | null | undefined,
  shelf: BookshelfDefinition,
): string | null => {
  const list = listNames([shelf])[0] ?? null;
  return prev === undefined || prev === list ? list : null;
};
