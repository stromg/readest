// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import type { AISettings } from '@/services/ai/types';
import type { HardcoverClient } from '@/services/hardcover';

vi.mock('ai', () => ({ generateText: vi.fn(async () => ({ text: 'An essay.' })) }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import { enrichLibrary } from '@/services/enrichment/library';
import { loadTexts } from '@/services/enrichment/texts';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return {
    openDatabase: async () => shared,
    fetchBookDetails: async () => null,
  } as unknown as AppService;
};

const book = (hash: string, title: string, author: string) =>
  ({
    hash,
    title,
    author,
    format: 'EPUB',
    createdAt: 0,
    updatedAt: 0,
    metadata: { description: 'x' },
  }) as unknown as Book;

const searchDoc = {
  id: 7,
  title: 'Walden',
  author_names: ['Henry David Thoreau'],
  rating: 4.2,
  ratings_count: 983,
  users_count: 3821,
  slug: 'walden',
};
const detailsDoc = {
  slug: 'walden',
  description: 'Notes from a cabin.',
  cached_tags: {},
  list_books: [],
  user_books: [{ rating: 5, review_raw: 'Great book.', likes_count: 1, user: { username: 'u' } }],
};

const ai = {
  enabled: true,
  provider: 'openrouter',
  openrouterApiKey: 'k',
  openrouterModel: 'test',
} as unknown as AISettings;

describe('enrichLibrary', () => {
  it('rates, fetches details and writes texts once; a second run does nothing', async () => {
    const app = await fakeAppService();
    const client = {
      searchBookDocuments: vi.fn(async () => [searchDoc]),
      getBookDetails: vi.fn(async () => detailsDoc),
    } as unknown as HardcoverClient;
    const books = [book('m', 'Walden', 'Henry David Thoreau')];

    const first = await enrichLibrary(app, client, ai, books, () => {});
    expect(first).toEqual({ books: 1, rated: 1, essays: 1, summaries: 1, failed: 0 });
    expect((await loadTexts(app, 'm')).essay?.text).toBe('An essay.');

    const second = await enrichLibrary(app, client, ai, books, () => {});
    expect(second).toEqual({ books: 1, rated: 0, essays: 0, summaries: 0, failed: 0 });
    expect(client.searchBookDocuments).toHaveBeenCalledTimes(1);
    expect(client.getBookDetails).toHaveBeenCalledTimes(1);
    expect(generateText).toHaveBeenCalledTimes(2);
  });

  it('counts a failing book and carries on with the next', async () => {
    const app = await fakeAppService();
    const client = {
      searchBookDocuments: vi.fn(async (q: string) => {
        if (q.startsWith('Broken')) throw new Error('boom');
        return [searchDoc];
      }),
      getBookDetails: vi.fn(async () => detailsDoc),
    } as unknown as HardcoverClient;
    const r = await enrichLibrary(
      app,
      client,
      null,
      [book('b', 'Broken', 'X'), book('m', 'Walden', 'Henry David Thoreau')],
      () => {},
    );
    expect(r).toEqual({ books: 2, rated: 1, essays: 0, summaries: 0, failed: 1 });
  });

  it('rewrite: replaces texts by another model, keeps edited ones and its own', async () => {
    const app = await fakeAppService();
    const db = await app.openDatabase('enrichment', 'enrichment.db', 'Data');
    const put = (hash: string, kind: string, model: string, edited: number) =>
      db.execute(
        `INSERT INTO book_texts (book_hash, kind, text, model, edited, updated_at) VALUES (?, ?, 'old', ?, ?, 1)`,
        [hash, kind, model, edited],
      );
    await put('a', 'essay', 'gemma4:26b-a4b', 0); // other model -> rewritten
    await put('b', 'essay', 'gemma4:26b-a4b', 1); // edited by hand -> kept
    await put('c', 'essay', 'test', 0); // current model already -> kept
    const books = [book('a', 'A', 'X'), book('b', 'B', 'X'), book('c', 'C', 'X')];
    vi.mocked(generateText).mockClear();

    const plain = await enrichLibrary(app, null, ai, books, () => {});
    expect(plain.essays).toBe(0);

    const r = await enrichLibrary(app, null, ai, books, () => {}, undefined, { rewrite: true });
    expect(r.essays).toBe(1);
    expect(generateText).toHaveBeenCalledTimes(1);
    expect((await loadTexts(app, 'a')).essay?.text).toBe('An essay.');
    expect((await loadTexts(app, 'b')).essay?.text).toBe('old');
    expect((await loadTexts(app, 'c')).essay?.text).toBe('old');
  });

  it('never stores an empty model answer, and redoes an empty stored text', async () => {
    const app = await fakeAppService();
    const books = [book('m', 'Walden', 'Henry David Thoreau')];
    // the model answers with nothing (Ollama after its model was unloaded)
    vi.mocked(generateText).mockResolvedValueOnce({ text: '  ' } as never);
    const first = await enrichLibrary(app, null, ai, books, () => {});
    expect(first).toEqual({ books: 1, rated: 0, essays: 0, summaries: 0, failed: 1 });
    expect((await loadTexts(app, 'm')).essay).toBeUndefined();

    // an empty essay stored by an older build counts as missing
    const db = await app.openDatabase('enrichment', 'enrichment.db', 'Data');
    await db.execute(
      `INSERT OR REPLACE INTO book_texts (book_hash, kind, text, model, edited, updated_at) VALUES ('m', 'essay', '', 'x', 0, 1)`,
    );
    const second = await enrichLibrary(app, null, ai, books, () => {});
    expect(second.essays).toBe(1);
    expect((await loadTexts(app, 'm')).essay?.text).toBe('An essay.');
  });
});

describe('author bios', () => {
  it('shortens the source bio once per author and stores it under the author key', async () => {
    const { writeAuthorBio, loadAuthorBio } = await import('@/services/enrichment/texts');
    const app = await fakeAppService();
    vi.mocked(generateText).mockClear();
    vi.mocked(generateText).mockResolvedValueOnce({
      text: 'Jack London writes short fiction.',
    } as never);
    const t = await writeAuthorBio(app, ai, 'OL1A', 'Jack London', 'A very long Wikipedia intro…');
    expect(t?.text).toBe('Jack London writes short fiction.');
    expect((await loadAuthorBio(app, 'OL1A'))?.text).toBe('Jack London writes short fiction.');
    const prompt = vi.mocked(generateText).mock.calls[0]![0] as { system: string; prompt: string };
    expect(prompt.system).toMatch(/Never invent/);
    expect(prompt.prompt).toContain('A very long Wikipedia intro');
    // nothing to shorten: no call
    expect(await writeAuthorBio(app, ai, 'OL2A', 'X', '  ')).toBeNull();
    expect(generateText).toHaveBeenCalledTimes(1);
  });
});

describe('fresh sources', () => {
  it('identifies the book on Open Library before writing, and force rewrites same-model texts', async () => {
    const app = await fakeAppService();
    const http = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.includes('search.json')
          ? {
              docs: [
                {
                  key: '/works/W9',
                  title: 'Moby Dick',
                  author_name: ['Design Studio Press'],
                  first_publish_year: 2012,
                },
              ],
            }
          : { description: 'Concept art of robots.', subjects: ['Robots'] },
    }));
    // our file naming scheme carries the surname, so the author counts as known
    const books = [book('n', 'Moby.Dick.Or.The.Whale-Press.2012', '')];
    vi.mocked(generateText).mockClear();

    await enrichLibrary(app, null, ai, books, () => {}, undefined, {
      http: http as unknown as typeof fetch,
    });
    const first = vi.mocked(generateText).mock.calls[0]![0] as { prompt: string };
    expect(first.prompt).toContain('Catalogue record (Open Library, Wikipedia)');
    expect(first.prompt).toContain('Concept art of robots.');

    // same model, so a plain rewrite skips it; force rewrites it
    const plain = await enrichLibrary(app, null, ai, books, () => {}, undefined, { rewrite: true });
    expect(plain.essays).toBe(0);
    const forced = await enrichLibrary(app, null, ai, books, () => {}, undefined, { force: true });
    expect(forced.essays).toBe(1);
  });
});

describe('author bios without a source', () => {
  it('writes from general knowledge with the books as context, marked as such', async () => {
    const { writeAuthorBio, isFromGeneralKnowledge } = await import('@/services/enrichment/texts');
    const app = await fakeAppService();
    vi.mocked(generateText).mockClear();
    vi.mocked(generateText).mockResolvedValueOnce({
      text: 'Edwin Abbott is an artist and teacher.',
    } as never);
    const t = await writeAuthorBio(app, ai, 'OL7A', 'Edwin Abbott', '', [
      'Flatland: A Romance of Many Dimensions',
    ]);
    const call = vi.mocked(generateText).mock.calls[0]![0] as { system: string; prompt: string };
    expect(call.prompt).toContain('Flatland: A Romance of Many Dimensions');
    expect(call.prompt).toContain('UNKNOWN');
    expect(t && isFromGeneralKnowledge(t)).toBe(true);
  });
  it('remembers an UNKNOWN answer and shows nothing', async () => {
    const { writeAuthorBio, loadAuthorBio } = await import('@/services/enrichment/texts');
    const app = await fakeAppService();
    // not known, and not even the book can be described
    vi.mocked(generateText)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never);
    expect(await writeAuthorBio(app, ai, 'OL8A', 'Nobody', '', ['A Book'])).toBeNull();
    const stored = await loadAuthorBio(app, 'OL8A');
    expect(stored?.text).toBe('UNKNOWN');
  });
});

describe('backup model for unknown authors', () => {
  it('asks the backup model when the main one does not know, and records who wrote it', async () => {
    const { writeAuthorBio } = await import('@/services/enrichment/texts');
    const app = await fakeAppService();
    vi.mocked(generateText).mockClear();
    vi.mocked(generateText)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never)
      .mockResolvedValueOnce({ text: 'Edwin Abbott is a geometry teacher.' } as never);
    const withBackup = { ...ai, backupModel: 'big/model' } as unknown as AISettings;
    const t = await writeAuthorBio(app, withBackup, 'OL9A', 'Edwin Abbott', '', [
      'Flatland (2009)',
    ]);
    expect(t?.text).toBe('Edwin Abbott is a geometry teacher.');
    expect(t?.model).toContain('big/model');
    expect(generateText).toHaveBeenCalledTimes(2);
  });
  it('falls back to describing the author through the book when nobody knows', async () => {
    const { writeAuthorBio } = await import('@/services/enrichment/texts');
    const app = await fakeAppService();
    vi.mocked(generateText).mockClear();
    vi.mocked(generateText)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never)
      .mockResolvedValueOnce({ text: 'Edwin Abbott is the author of Flatland.' } as never);
    const t = await writeAuthorBio(app, ai, 'OL10A', 'Edwin Abbott', '', [
      'Flatland (2009)',
    ]);
    expect(t?.text).toBe('Edwin Abbott is the author of Flatland.');
    const second = vi.mocked(generateText).mock.calls[1]![0] as { prompt: string };
    expect(second.prompt).toMatch(/only through/);
  });
});
