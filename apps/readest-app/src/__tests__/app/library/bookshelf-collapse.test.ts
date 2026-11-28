import { describe, expect, it } from 'vitest';
import { buildBookshelfRows, type ShelfSection } from '@/app/library/components/BookshelfStream';
import type { Book } from '@/types/book';
import { listShelf } from '@/services/enrichment/lists';

const books = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ hash: `b${i}`, title: `b${i}` }) as unknown as Book);

describe('opening out a list', () => {
  it('shows one carousel row, or every book in grid rows when opened out', () => {
    const shelf = listShelf('Reading');
    const folded: ShelfSection = { definition: shelf, items: books(6), expandable: true };
    const opened: ShelfSection = {
      ...folded,
      expanded: true,
      definition: { ...shelf, layout: 'grid' },
    };
    expect(buildBookshelfRows([folded], 4).map((r) => r.type)).toEqual(['heading', 'carousel']);
    expect(buildBookshelfRows([opened], 4).map((r) => r.type)).toEqual([
      'heading',
      'items',
      'items',
    ]);
  });
});
