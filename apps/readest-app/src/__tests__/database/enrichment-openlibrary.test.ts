// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import {
  decodeFileTitle,
  fetchAuthorProfile,
  findBookOnOpenLibrary,
  pickOpenLibraryDoc,
  toAuthorProfile,
} from '@/services/enrichment/openlibrary';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};

const book = (title: string, author = '') => ({ hash: 'h', title, author }) as unknown as Book;

const json = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

describe('decodeFileTitle', () => {
  it('reads our Title.Of.Book-Surname.YEAR scheme back', () => {
    expect(decodeFileTitle('The.Moonstone-Collins.2015')).toEqual({
      title: 'The Moonstone',
      author: 'Collins',
      year: '2015',
    });
    expect(decodeFileTitle('Moby.Dick.Or.The.Whale')).toEqual({
      title: 'Moby Dick Or The Whale',
      author: '',
      year: '',
    });
  });
  it('leaves a normal title alone', () => {
    expect(decodeFileTitle('White Fang: A Novel')).toBeNull();
  });
});

describe('pickOpenLibraryDoc', () => {
  const docs = [
    { key: '/works/W1', title: 'Moby Grape', author_name: ['Someone'] },
    {
      key: '/works/W2',
      title: 'Moby-Dick',
      author_name: ['Design Studio Press'],
      first_publish_year: 2012,
    },
  ];
  it('takes the doc sharing the title words', () => {
    expect(pickOpenLibraryDoc(book('Moby Dick Or The Whale'), docs)?.key).toBe('/works/W2');
  });
  it('requires the surname when the book has one', () => {
    expect(pickOpenLibraryDoc(book('Moby Dick', 'Collins'), docs)).toBeNull();
  });
});

describe('toAuthorProfile', () => {
  it('reads bio as text or as {value}, and dates and photo', () => {
    const p = toAuthorProfile('OL1A', {
      name: 'Jack London',
      bio: { type: '/type/text', value: 'American writer.' },
      birth_date: '1967',
      photos: [-1, 1234],
      wikipedia: 'https://en.wikipedia.org/wiki/Jack_London',
    });
    expect(p).toMatchObject({
      name: 'Jack London',
      bio: 'American writer.',
      born: '1967',
      photoUrl: 'https://covers.openlibrary.org/a/id/1234-M.jpg',
      wikipediaTitle: 'Jack_London',
    });
    expect(toAuthorProfile('OL2A', { name: 'X', bio: 'Plain.' }).bio).toBe('Plain.');
  });
});

describe('Open Library calls', () => {
  it('asks once per query and serves the second call from the store', async () => {
    const app = await fakeAppService();
    const http = vi.fn(async (url: string) =>
      url.includes('search.json')
        ? json({
            docs: [
              {
                key: '/works/W2',
                title: 'Moby-Dick',
                author_name: ['DSP'],
                author_key: ['OL9A'],
              },
            ],
          })
        : json({ name: 'DSP', bio: 'A publisher.' }),
    );
    const b = book('Moby.Dick.Or.The.Whale');
    const hit = await findBookOnOpenLibrary(app, http as unknown as typeof fetch, b);
    expect(hit?.title).toBe('Moby-Dick');
    await findBookOnOpenLibrary(app, http as unknown as typeof fetch, b);
    expect(http).toHaveBeenCalledTimes(1);
    // the search used the decoded title, not the dotted file name
    expect(String(http.mock.calls[0]![0])).toContain('title=Moby+Dick+Or+The+Whale');

    const author = await fetchAuthorProfile(app, http as unknown as typeof fetch, 'OL9A');
    await fetchAuthorProfile(app, http as unknown as typeof fetch, 'OL9A');
    expect(author?.bio).toBe('A publisher.');
    expect(http).toHaveBeenCalledTimes(2);
  });
});

describe('author works', () => {
  it('lists main works with covers, without the current book or box sets, once per author', async () => {
    const { fetchAuthorWorks } = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (_url: string) =>
      json({
        docs: [
          { key: '/works/W0', title: 'The Time Machine', cover_i: 100 },
          { key: '/works/W1', title: 'Island of Doctor Moreau', cover_i: 111 },
          { key: '/works/W2', title: 'H. G. Wells 5 Books Collection Set', cover_i: 222 },
          { key: '/works/W3', title: 'Untitled notes' },
          { key: '/works/W4', title: 'מסעות גוליבר', cover_i: 333 },
          {
            key: '/works/W5',
            title: 'Röda rummet: skildringar ur artist- och författarlivet',
            cover_i: 444,
          },
        ],
      }),
    );
    const works = await fetchAuthorWorks(
      app,
      http as unknown as typeof fetch,
      'OL1A',
      'Island of Doctor Moreau: A Novel',
    );
    expect(works.map((w) => w.title)).toEqual([
      'The Time Machine',
      'Röda rummet: skildringar ur artist- och författarlivet',
    ]);
    expect(works[0]!.coverUrl).toBe('https://covers.openlibrary.org/b/id/100-M.jpg');
    expect(String(http.mock.calls[0]![0])).toContain('sort=editions');
    expect(new URL(String(http.mock.calls[0]![0])).searchParams.get('q')).toContain(
      'language:eng OR language:swe',
    );
    await fetchAuthorWorks(app, http as unknown as typeof fetch, 'OL1A', 'Island of Doctor Moreau');
    expect(http).toHaveBeenCalledTimes(1);
  });
});

describe('work record', () => {
  it('reads description (text or {value}) and subjects, once per work', async () => {
    const { fetchOpenLibraryWork } = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (_url: string) =>
      json({
        description: { type: '/type/text', value: 'Nine stories.' },
        subjects: ['Science fiction', 'Short stories'],
      }),
    );
    const w = await fetchOpenLibraryWork(app, http as unknown as typeof fetch, '/works/W1');
    expect(w).toEqual({
      description: 'Nine stories.',
      subjects: ['Science fiction', 'Short stories'],
    });
    await fetchOpenLibraryWork(app, http as unknown as typeof fetch, '/works/W1');
    expect(http).toHaveBeenCalledTimes(1);
    expect(String(http.mock.calls[0]![0])).toBe('https://openlibrary.org/works/W1.json');
  });
});

describe('Wikipedia book article', () => {
  it('takes a search hit about this book and author, once per query', async () => {
    const { findBookOnWikipedia } = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (url: string) =>
      json(
        url.includes('list=search')
          ? {
              query: { search: [{ title: 'White Fang (band)' }, { title: 'White Fang: A Novel' }] },
            }
          : url.includes('White%20Fang%3A%20A%20Novel')
            ? {
                title: 'White Fang: A Novel',
                extract: 'White Fang: A Novel is a 1906 novel by Jack London.',
                content_urls: { desktop: { page: 'u' } },
              }
            : { title: 'White Fang (band)', extract: 'White Fang is a metal band.' },
      ),
    );
    const w = await findBookOnWikipedia(
      app,
      http as unknown as typeof fetch,
      'White Fang',
      'Jack London',
    );
    expect(w?.title).toBe('White Fang: A Novel');
    const calls = http.mock.calls.length;
    await findBookOnWikipedia(app, http as unknown as typeof fetch, 'White Fang', 'Jack London');
    expect(http.mock.calls.length).toBe(calls);
  });
  it('returns null when no hit mentions the author or a book', async () => {
    const { findBookOnWikipedia } = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (url: string) =>
      json(
        url.includes('list=search')
          ? { query: { search: [{ title: 'Moby' }] } }
          : { title: 'Moby', extract: 'Moby is a musician.' },
      ),
    );
    expect(
      await findBookOnWikipedia(app, http as unknown as typeof fetch, 'Moby', 'Collins'),
    ).toBeNull();
  });
});

describe('trust and rejection', () => {
  it('uses the catalogue record only when the author is known, and never a rejected match', async () => {
    const ol = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (url: string) =>
      json(
        url.includes('search.json')
          ? {
              docs: [
                {
                  key: '/works/YA',
                  title: 'The Island of Doctor Moreau',
                  author_name: ['Mary Shelley'],
                },
              ],
            }
          : { description: 'A YA novel.', subjects: [] },
      ),
    );
    const f = http as unknown as typeof fetch;
    // no author in the file: a title-only match is a guess, not material for the essay
    expect(
      await ol.gatherCatalogueRecord(app, f, book('The Island of Doctor Moreau', '')),
    ).toBeNull();
    // but it is still offered as a suggestion
    expect(
      (await ol.findBookOnOpenLibrary(app, f, book('The Island of Doctor Moreau', '')))?.key,
    ).toBe('/works/YA');
    // once rejected, it is never offered again
    await ol.rejectOpenLibraryMatch(app, 'h', '/works/YA');
    expect(
      await ol.findBookOnOpenLibrary(app, f, book('The Island of Doctor Moreau', '')),
    ).toBeNull();
  });
});

describe('book languages', () => {
  it('parses language codes from the settings field', async () => {
    const { parseLanguageCodes } = await import('@/services/enrichment/openlibrary');
    expect(parseLanguageCodes('eng, SWE  ger;xx, english')).toEqual(['eng', 'swe', 'ger']);
    expect(parseLanguageCodes('')).toEqual([]);
  });
  it('asks for the chosen languages and keeps their scripts', async () => {
    const { fetchAuthorWorks } = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (_url: string) =>
      json({ docs: [{ key: '/works/R', title: 'Война и мир', cover_i: 9 }] }),
    );
    const works = await fetchAuthorWorks(app, http as unknown as typeof fetch, 'OL5A', 'X', [
      'eng',
      'rus',
    ]);
    expect(works.map((w) => w.title)).toEqual(['Война и мир']);
    expect(new URL(String(http.mock.calls[0]![0])).searchParams.get('q')).toContain('language:rus');
    // a different language choice is a different stored query
    await fetchAuthorWorks(app, http as unknown as typeof fetch, 'OL5A', 'X', ['eng']);
    expect(http).toHaveBeenCalledTimes(2);
  });
});

describe('author portraits', () => {
  it('reads the Wikidata id from the Open Library author', () => {
    const p = toAuthorProfile('OL1A', {
      name: 'Wilkie Collins',
      remote_ids: { wikidata: 'Q1000001' },
    });
    expect(p.wikidataId).toBe('Q1000001');
  });
  it('finds the exact Wikipedia article through Wikidata, once', async () => {
    const { wikipediaTitleFromWikidata } = await import('@/services/enrichment/openlibrary');
    const app = await fakeAppService();
    const http = vi.fn(async (_url: string) =>
      json({ entities: { Q1000001: { sitelinks: { enwiki: { title: 'Wilkie Collins' } } } } }),
    );
    expect(await wikipediaTitleFromWikidata(app, http as unknown as typeof fetch, 'Q1000001')).toBe(
      'Wilkie_Collins',
    );
    await wikipediaTitleFromWikidata(app, http as unknown as typeof fetch, 'Q1000001');
    expect(http).toHaveBeenCalledTimes(1);
  });
  it('accepts a page found by name only when it fits the author', async () => {
    const { isAboutAPerson } = await import('@/services/enrichment/openlibrary');
    const p = (description: string, extract = '') => ({ description, extract });
    expect(isAboutAPerson(p('British biochemist'), [])).toBe(true);
    expect(isAboutAPerson(p('American author and investor'), [])).toBe(true);
    expect(isAboutAPerson(p('American illustrator and art teacher'), [])).toBe(true);
    // a namesake: Edwin Abbott the guitarist is not the geometry teacher
    expect(
      isAboutAPerson(p('American guitarist'), ['Flatland: A Romance of Many Dimensions']),
    ).toBe(false);
    expect(isAboutAPerson(p('English footballer'), [])).toBe(false);
    expect(isAboutAPerson(p('Topics referred to by the same term'), [])).toBe(false);
    // any description is fine when the article names one of the author's books
    expect(
      isAboutAPerson(p('Canadian artist', 'Abbott wrote Flatland: A Romance of Many Dimensions.'), [
        'Flatland: A Romance of Many Dimensions',
      ]),
    ).toBe(true);
  });
});
