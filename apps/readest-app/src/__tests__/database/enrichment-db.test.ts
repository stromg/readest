// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import type { HardcoverClient } from '@/services/hardcover';
import {
  cachedCall,
  exportApiCache,
  exportRatings,
  fetchRating,
  importRatings,
  loadRating,
  rateLibrary,
} from '@/services/enrichment/ratings';
import {
  deleteManualRating,
  importManualRatings,
  loadManualRatings,
  saveManualRating,
} from '@/services/enrichment/manualRatings';
import { exportTexts, importTexts, loadTexts, saveText } from '@/services/enrichment/texts';

/** An AppService whose openDatabase hands out one shared, migrated in-memory db. */
const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  // Keep the one in-memory db alive across the service's open/close pairs.
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};

const book = (hash: string, title: string, author: string) =>
  ({ hash, title, author, format: 'EPUB', createdAt: 0, updatedAt: 0 }) as Book;

const doc = {
  id: 7,
  title: 'Walden',
  author_names: ['Henry David Thoreau'],
  rating: 4.2,
  ratings_count: 983,
  users_count: 3821,
  slug: 'walden',
};

describe('enrichment db', () => {
  it('applies both migrations on a fresh db', async () => {
    const app = await fakeAppService();
    expect(await exportRatings(app)).toEqual([]);
    expect(await exportApiCache(app)).toEqual([]);
  });

  it('answers a repeated query from the store, without calling again', async () => {
    const app = await fakeAppService();
    const call = vi.fn(async () => [doc]);
    await cachedCall(app, 'hardcover:search', 'q', call);
    const again = await cachedCall(app, 'hardcover:search', 'q', call);
    expect(call).toHaveBeenCalledTimes(1);
    expect(again).toEqual([doc]);
  });

  it('fetches, saves and reloads a rating; a second library run makes no calls', async () => {
    const app = await fakeAppService();
    const search = vi.fn(async () => [doc]);
    const client = { searchBookDocuments: search } as unknown as HardcoverClient;
    const b = book('h1', 'Walden', 'Henry David Thoreau');

    const r = await fetchRating(app, client, b);
    expect(r.rating).toBe(4.2);
    expect((await loadRating(app, 'h1'))?.ratingsCount).toBe(983);

    const res = await rateLibrary(app, client, [b], () => {});
    expect(res).toEqual({ rated: 0, failed: 0, skipped: 1 });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('restores ratings from a backup without overwriting newer ones', async () => {
    const app = await fakeAppService();
    const base = {
      source: 'hardcover' as const,
      sourceId: '1',
      url: null,
      ratingsCount: 1,
      usersCount: 1,
    };
    await importRatings(app, [{ ...base, bookHash: 'h', rating: 3, fetchedAt: 200 }]);
    await importRatings(app, [{ ...base, bookHash: 'h', rating: 5, fetchedAt: 100 }]);
    expect((await loadRating(app, 'h'))?.rating).toBe(3);
  });
});

describe('enrichment db access', () => {
  it('never opens the database twice at once', async () => {
    const db = await NodeDatabaseService.open(':memory:');
    await migrate(db, getMigrations('enrichment'));
    let open = 0;
    let maxOpen = 0;
    const app = {
      openDatabase: async () => {
        open += 1;
        maxOpen = Math.max(maxOpen, open);
        await new Promise((r) => setTimeout(r, 5));
        return Object.assign(Object.create(db), { close: async () => void (open -= 1) });
      },
    } as unknown as AppService;
    await Promise.all([loadRating(app, 'a'), loadRating(app, 'b'), exportRatings(app)]);
    expect(maxOpen).toBe(1);
  });
});

describe('manual ratings and texts', () => {
  it('saves, edits, deletes and restores your own ratings', async () => {
    const app = await fakeAppService();
    await saveManualRating(app, {
      bookHash: 'b',
      source: 'goodreads',
      rating: 4.1,
      ratingsCount: 900,
      updatedAt: 1,
    });
    await saveManualRating(app, {
      bookHash: 'b',
      source: 'goodreads',
      rating: 4.3,
      ratingsCount: null,
      updatedAt: 2,
    });
    await saveManualRating(app, {
      bookHash: 'b',
      source: 'amazon',
      rating: 4.6,
      ratingsCount: null,
      updatedAt: 3,
    });
    expect((await loadManualRatings(app, 'b')).map((r) => [r.source, r.rating])).toEqual([
      ['amazon', 4.6],
      ['goodreads', 4.3],
    ]);
    await deleteManualRating(app, 'b', 'amazon');
    await importManualRatings(app, [
      { bookHash: 'b', source: 'goodreads', rating: 1, ratingsCount: null, updatedAt: 0 },
    ]);
    expect((await loadManualRatings(app, 'b')).map((r) => [r.source, r.rating])).toEqual([
      ['goodreads', 4.3],
    ]);
  });

  it('keeps the link to where a rating comes from, and carries it through backups', async () => {
    const app = await fakeAppService();
    const url = 'https://www.goodreads.com/book/show/1';
    await saveManualRating(app, {
      bookHash: 'b',
      source: 'goodreads',
      rating: 4.1,
      ratingsCount: 900,
      url,
      updatedAt: 1,
    });
    expect((await loadManualRatings(app, 'b'))[0]!.url).toBe(url);
    await saveManualRating(app, {
      bookHash: 'b',
      source: 'goodreads',
      rating: 4.2,
      ratingsCount: 900,
      url: null,
      updatedAt: 2,
    });
    expect((await loadManualRatings(app, 'b'))[0]!.url).toBeNull();
    await importManualRatings(app, [
      { bookHash: 'c', source: 'amazon', rating: 4.6, ratingsCount: null, url, updatedAt: 3 },
    ]);
    expect((await loadManualRatings(app, 'c'))[0]!.url).toBe(url);
  });

  it('stores texts per kind and keeps the newer one on restore', async () => {
    const app = await fakeAppService();
    await saveText(app, {
      bookHash: 'b',
      kind: 'essay',
      text: 'AI text',
      model: 'gemma',
      edited: false,
      updatedAt: 5,
    });
    await saveText(app, {
      bookHash: 'b',
      kind: 'essay',
      text: 'My text',
      model: 'gemma',
      edited: true,
      updatedAt: 6,
    });
    await importTexts(app, [
      { bookHash: 'b', kind: 'essay', text: 'old', model: null, edited: false, updatedAt: 1 },
    ]);
    const t = await loadTexts(app, 'b');
    expect(t.essay?.text).toBe('My text');
    expect(t.essay?.edited).toBe(true);
    expect(t.reviews).toBeUndefined();
    expect((await exportTexts(app)).length).toBe(1);
  });
});
