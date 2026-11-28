import { describe, expect, it } from 'vitest';
import {
  listNames,
  listShelf,
  lockLibraryShelf,
  nextSelectionList,
  withListShelf,
} from '@/services/enrichment/lists';

describe('reading lists', () => {
  it('is a carousel shelf of the books tagged with its name', () => {
    const s = listShelf('PewDiePie');
    expect(s.name).toBe('PewDiePie');
    expect(s.layout).toBe('carousel');
    expect([s.useGlobalGrouping, s.groupBy]).toEqual([false, 'none']);
    expect(s.filters.children).toEqual([
      { type: 'rule', field: 'tags', kind: 'collection', operator: 'contains', value: 'PewDiePie' },
    ]);
  });

  it('goes first among the shelves, once', () => {
    const base = [listShelf('Old')];
    const once = withListShelf(base, 'New');
    expect(once.map((s) => s.name)).toEqual(['New', 'Old']);
    expect(withListShelf(once, 'New').map((s) => s.name)).toEqual(['New', 'Old']);
  });

  it('shows an existing list ungrouped when it is made again', () => {
    const old = { ...listShelf('My list'), useGlobalGrouping: true, groupBy: undefined };
    const [fixed] = withListShelf([old], 'My list');
    expect([fixed!.id, fixed!.useGlobalGrouping, fixed!.groupBy]).toEqual([old.id, false, 'none']);
  });

  it('finds the lists among the shelves, not category shelves', () => {
    const category = {
      ...listShelf('Fiction'),
      layout: 'grid' as const,
      useGlobalGrouping: undefined,
    };
    expect(listNames([listShelf('A'), category, listShelf('B')])).toEqual(['A', 'B']);
  });

  it('keeps the Library shelf a grid, with its folders', () => {
    const library = {
      ...listShelf('x'),
      id: 'default',
      layout: 'list' as const,
      useGlobalGrouping: true,
    };
    expect(lockLibraryShelf(library)).toMatchObject({
      layout: 'grid',
      useGlobalGrouping: true,
    });
    const other = listShelf('A');
    expect(lockLibraryShelf(other)).toBe(other);
  });

  it('only treats a selection as a list when every book was picked on that list', () => {
    const reading = listShelf('Reading');
    const other = listShelf('Other');
    const library = { ...listShelf('x'), id: 'default', layout: 'grid' as const };
    expect(nextSelectionList(undefined, reading)).toBe('Reading');
    expect(nextSelectionList('Reading', reading)).toBe('Reading');
    expect(nextSelectionList('Reading', other)).toBeNull();
    expect(nextSelectionList('Reading', library)).toBeNull();
    expect(nextSelectionList(null, reading)).toBeNull();
    expect(nextSelectionList(undefined, library)).toBeNull();
  });
});
