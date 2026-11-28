// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import type { AISettings } from '@/services/ai/types';

vi.mock('ai', () => ({ generateText: vi.fn(async () => ({ text: 'Sci-fi, fiction, Cooking' })) }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import { categorizeLibrary, parseCategories } from '@/services/enrichment/categories';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return {
    openDatabase: async () => shared,
    fetchBookDetails: async () => null,
  } as unknown as AppService;
};

const book = (hash: string, tags?: string[]) =>
  ({
    hash,
    title: 'White Fang',
    author: 'Jack London',
    format: 'EPUB',
    tags,
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as Book;

const ai = {
  enabled: true,
  provider: 'openrouter',
  openrouterApiKey: 'k',
  openrouterModel: 'm1',
} as unknown as AISettings;

describe('parseCategories', () => {
  it('keeps only known categories, in the list spelling, at most three', () => {
    expect(parseCategories('sci-fi, Fiction,  cooking ,History, Science')).toEqual([
      'Sci-fi',
      'Fiction',
      'History',
    ]);
    expect(parseCategories('none of these')).toEqual([]);
  });
});

describe('categorizeLibrary', () => {
  it('adds category tags beside your own, once; a redo swaps only its own tags', async () => {
    const app = await fakeAppService();
    vi.mocked(generateText).mockClear();

    const first = await categorizeLibrary(app, ai, [book('e', ['favourite'])], () => {});
    expect(first.categorized).toBe(1);
    expect(first.changed[0]!.tags).toEqual(['favourite', 'Sci-fi', 'Fiction']);
    expect(first.changed[0]!.metadataUpdatedAt).toBeGreaterThan(0);

    // a second run asks nothing
    const second = await categorizeLibrary(app, ai, first.changed, () => {});
    expect(second).toMatchObject({ categorized: 0, changed: [] });
    expect(generateText).toHaveBeenCalledTimes(1);

    // a redo replaces Sci-fi/Fiction but keeps "favourite"
    vi.mocked(generateText).mockResolvedValueOnce({ text: 'Philosophy' } as never);
    const redo = await categorizeLibrary(app, ai, first.changed, () => {}, { redo: true });
    expect(redo.changed[0]!.tags).toEqual(['favourite', 'Philosophy']);
  });

  it('counts a failed model call and leaves the book untouched', async () => {
    const app = await fakeAppService();
    vi.mocked(generateText).mockRejectedValueOnce(new Error('boom'));
    const r = await categorizeLibrary(app, ai, [book('x')], () => {});
    expect(r).toMatchObject({ categorized: 0, failed: 1, changed: [] });
  });
});

describe('categoryShelves', () => {
  it('makes one tag shelf per category in use that has no shelf yet', async () => {
    const { categoryShelves } = await import('@/services/enrichment/categories');
    const { createBookshelf } = await import('@/services/bookshelves/definitions');
    const scifi = categoryShelves([], ['Sci-fi'])[0]!;
    expect(scifi.name).toBe('Sci-fi');
    expect(scifi.layout).toBe('grid');
    expect(scifi.filters.children).toEqual([
      { type: 'rule', field: 'tags', kind: 'collection', operator: 'contains', value: 'Sci-fi' },
    ]);
    const existing = [scifi, createBookshelf('Mine')];
    expect(categoryShelves(existing, ['Sci-fi', 'History']).map((s) => s.name)).toEqual([
      'History',
    ]);
  });
});
