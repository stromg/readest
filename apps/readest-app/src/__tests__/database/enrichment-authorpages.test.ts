// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import { saveText } from '@/services/enrichment/texts';
import { withDb } from '@/services/enrichment/db';
import {
  amazonSearchUrl,
  listAuthorStatuses,
  matchLibraryBooks,
  draftAuthorPage,
  loadAuthorPage,
  saveAuthorPage,
} from '@/services/enrichment/authorPages';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};

const page = {
  name: 'Edwin Abbott',
  born: '',
  died: '',
  bio: 'Teaches geometry.',
  photo: null,
  books: [{ title: 'Flatland: A Romance of Many Dimensions', cover: null }],
  updatedAt: 1,
};

describe('author pages', () => {
  it('is found by the author name however it is written on the book', async () => {
    const app = await fakeAppService();
    await saveAuthorPage(app, 'Edwin Abbott', page);
    expect(await loadAuthorPage(app, 'edwin  ABBOTT')).toEqual(page);
    expect(await loadAuthorPage(app, 'Edwin Abbey')).toBeNull();
  });

  it('reads pages saved when books were plain titles', async () => {
    const app = await fakeAppService();
    await saveAuthorPage(app, 'Edwin Abbott', { ...page, books: ['Old'] as never });
    expect((await loadAuthorPage(app, 'Edwin Abbott'))?.books).toEqual([
      { title: 'Old', cover: null },
    ]);
  });

  it('saving again replaces the page', async () => {
    const app = await fakeAppService();
    await saveAuthorPage(app, 'Edwin Abbott', page);
    await saveAuthorPage(app, 'Edwin Abbott', { ...page, bio: 'New.', updatedAt: 2 });
    expect((await loadAuthorPage(app, 'Edwin Abbott'))?.bio).toBe('New.');
  });

  it('links a missing book to an Amazon search', () => {
    expect(amazonSearchUrl('Flatland', 'Edwin Abbott')).toBe(
      'https://www.amazon.com/s?i=stripbooks&k=Flatland%20Edwin%20Abbott',
    );
  });

  it('lists your pages, bios from a source, AI-only bios and unchecked authors', async () => {
    const app = await fakeAppService();
    await saveAuthorPage(app, 'Edwin Abbott', page);
    const author = async (key: string, name: string, model: string, text: string) => {
      await withDb(app, (db) =>
        db.execute(
          'INSERT INTO api_cache (source, query, response, fetched_at) VALUES (?, ?, ?, 0)',
          ['openlibrary:author', key, JSON.stringify({ name })],
        ),
      );
      await saveText(app, {
        bookHash: `author:${key}`,
        kind: 'author',
        text,
        model,
        edited: false,
        updatedAt: 0,
      });
    };
    await author('OL1A', 'Mark Twain', 'haiku', 'Novelist.');
    await author('OL2A', 'Zed Nobody', 'haiku (general knowledge)', 'Wrote a book.');
    await author('OL3A', 'Ann Unknown', 'haiku (general knowledge)', 'UNKNOWN');
    const list = await listAuthorStatuses(app, [
      'Edwin Abbott',
      'Mark Twain',
      'Zed Nobody',
      'Ann Unknown',
      'New Person',
    ]);
    expect(list.map((a) => a.status)).toEqual(['page', 'source', 'ai', 'ai', 'unchecked']);
    expect(list[3]!.bio).toBe('');
  });
});

describe('matchLibraryBooks', () => {
  const lib = [
    { title: 'Flatland: A Romance of Many Dimensions' },
    { title: 'Flat Stanley', deletedAt: 5 },
    { title: 'Flatland Revisited' },
  ];
  it('finds library books by the words typed, skipping deleted ones', () => {
    expect(matchLibraryBooks('flat roman', lib).map((b) => b.title)).toEqual([
      'Flatland: A Romance of Many Dimensions',
    ]);
    expect(matchLibraryBooks('flatland', lib)).toHaveLength(2);
    expect(matchLibraryBooks('  ', lib)).toEqual([]);
  });
});

describe('draftAuthorPage', () => {
  it('keeps source covers, links books you own, and adds your other books', () => {
    const draft = draftAuthorPage('H. G. Wells', {
      bio: 'Novelist.',
      photo: null,
      works: [
        { title: 'The Time Machine', coverUrl: 'https://c/1.jpg' },
        { title: 'The War of the Worlds', coverUrl: 'https://c/2.jpg' },
      ],
      library: [
        { hash: 'a', title: 'The Time Machine: A Novel', author: 'H. G. Wells' },
        { hash: 'b', title: 'Island of Doctor Moreau', author: 'H. G. Wells' },
        { hash: 'c', title: 'Other', author: 'Someone Else' },
      ],
    });
    expect(draft.books).toEqual([
      { title: 'The Time Machine', cover: null, bookHash: 'a' },
      { title: 'The War of the Worlds', cover: 'https://c/2.jpg' },
      { title: 'Island of Doctor Moreau', cover: null, bookHash: 'b' },
    ]);
  });
});
