import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import { formatTitle } from '@/utils/book';
import type { HardcoverClient } from '@/services/hardcover';

/**
 * Community ratings for library books, cached in a local database
 * (enrichment.db in the Data dir) and included in Readest backups.
 *
 * The UI only ever reads the cache; fetching is an explicit action (a button
 * on the book page, or "Fetch ratings for library"), so opening a page never
 * hits the network. A miss is cached too (rating null) so unmatched books are
 * not searched again on every run.
 */
export interface BookRating {
  bookHash: string;
  source: 'hardcover';
  sourceId: string | null;
  url: string | null;
  rating: number | null;
  ratingsCount: number;
  usersCount: number;
  fetchedAt: number;
}

/** The fields of a Hardcover search document that ratings use. */
export interface HardcoverRatingHit {
  bookId: number;
  title: string;
  authors: string[];
  releaseYear: number | null;
  rating: number;
  ratingsCount: number;
  usersCount: number;
  slug: string | null;
}

export const toRatingHit = (d: Record<string, unknown>): HardcoverRatingHit => ({
  bookId: Number(d['id']),
  title: String(d['title'] ?? ''),
  authors: (d['author_names'] as string[] | undefined) ?? [],
  releaseYear: (d['release_year'] as number | undefined) ?? null,
  rating: (d['rating'] as number | undefined) ?? 0,
  ratingsCount: (d['ratings_count'] as number | undefined) ?? 0,
  usersCount: (d['users_count'] as number | undefined) ?? 0,
  slug: (d['slug'] as string | undefined) ?? null,
});

const DB_SCHEMA = 'enrichment';
const DB_PATH = 'enrichment.db';
const RATING_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

type Row = {
  book_hash: string;
  source: string;
  source_id: string | null;
  url: string | null;
  rating: number | null;
  ratings_count: number | null;
  users_count: number | null;
  fetched_at: number;
};

const UPSERT_SQL = `INSERT INTO book_ratings
    (book_hash, source, source_id, url, rating, ratings_count, users_count, fetched_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(book_hash, source) DO UPDATE SET
    source_id = excluded.source_id, url = excluded.url, rating = excluded.rating,
    ratings_count = excluded.ratings_count, users_count = excluded.users_count,
    fetched_at = excluded.fetched_at`;

// One open at a time: on the web the database is an OPFS file that allows a single
// access handle, so a second concurrent open fails (NoModificationAllowedError).
let dbQueue: Promise<unknown> = Promise.resolve();

const withDb = <T>(
  appService: AppService,
  fn: (db: Awaited<ReturnType<AppService['openDatabase']>>) => Promise<T>,
): Promise<T> => {
  const run = dbQueue.then(async () => {
    const db = await appService.openDatabase(DB_SCHEMA, DB_PATH, 'Data');
    try {
      return await fn(db);
    } finally {
      await db.close();
    }
  });
  dbQueue = run.catch(() => {});
  return run;
};

const toParams = (r: BookRating) => [
  r.bookHash,
  r.source,
  r.sourceId,
  r.url,
  r.rating,
  r.ratingsCount,
  r.usersCount,
  r.fetchedAt,
];

const fromRow = (r: Row): BookRating => ({
  bookHash: r.book_hash,
  source: 'hardcover',
  sourceId: r.source_id,
  url: r.url,
  rating: r.rating,
  ratingsCount: r.ratings_count ?? 0,
  usersCount: r.users_count ?? 0,
  fetchedAt: r.fetched_at,
});

export const loadRating = (appService: AppService, bookHash: string) =>
  withDb(appService, async (db) => {
    const rows = await db.select<Row>(
      'SELECT * FROM book_ratings WHERE book_hash = ? AND source = ?',
      [bookHash, 'hardcover'],
    );
    return rows[0] ? fromRow(rows[0]) : null;
  });

/** Every cached rating, for backups. */
export const exportRatings = (appService: AppService) =>
  withDb(appService, async (db) =>
    (await db.select<Row>('SELECT * FROM book_ratings')).map(fromRow),
  );

/** Restore from a backup: a row replaces the local one only if it was fetched later. */
export const importRatings = (appService: AppService, ratings: BookRating[]) =>
  withDb(appService, async (db) => {
    for (const r of ratings) {
      await db.execute(
        `${UPSERT_SQL} WHERE excluded.fetched_at > book_ratings.fetched_at`,
        toParams(r),
      );
    }
  });

const saveRating = (appService: AppService, r: BookRating) =>
  withDb(appService, (db) => db.execute(UPSERT_SQL, toParams(r)));

export interface ApiCacheEntry {
  source: string;
  query: string;
  response: string;
  fetchedAt: number;
}

/**
 * Run a service call at most once per (source, query): the whole response is
 * stored and every later call is answered from the store. `refresh` forces a
 * new call and replaces the stored answer.
 */
export const cachedCall = async <T>(
  appService: AppService,
  source: string,
  query: string,
  call: () => Promise<T>,
  refresh = false,
): Promise<T> => {
  if (!refresh) {
    const hit = await withDb(appService, (db) =>
      db.select<{ response: string }>(
        'SELECT response FROM api_cache WHERE source = ? AND query = ?',
        [source, query],
      ),
    );
    if (hit[0]) return JSON.parse(hit[0].response) as T;
  }
  const response = await call();
  await withDb(appService, (db) =>
    db.execute(
      `INSERT INTO api_cache (source, query, response, fetched_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(source, query) DO UPDATE SET
         response = excluded.response, fetched_at = excluded.fetched_at`,
      [source, query, JSON.stringify(response), Date.now()],
    ),
  );
  return response;
};

/** Every stored service response, for backups. */
export const exportApiCache = (appService: AppService) =>
  withDb(appService, async (db) =>
    (
      await db.select<{ source: string; query: string; response: string; fetched_at: number }>(
        'SELECT * FROM api_cache',
      )
    ).map((r) => ({
      source: r.source,
      query: r.query,
      response: r.response,
      fetchedAt: r.fetched_at,
    })),
  );

/** Restore stored responses from a backup; a newer local answer is kept. */
export const importApiCache = (appService: AppService, entries: ApiCacheEntry[]) =>
  withDb(appService, async (db) => {
    for (const e of entries) {
      await db.execute(
        `INSERT INTO api_cache (source, query, response, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(source, query) DO UPDATE SET
           response = excluded.response, fetched_at = excluded.fetched_at
         WHERE excluded.fetched_at > api_cache.fetched_at`,
        [e.source, e.query, e.response, e.fetchedAt],
      );
    }
  });

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Main title only: "Little Women: Meg, Jo..." -> "Little Women". */
const mainTitle = (title: string) => title.split(/\s*[:_]\s+|\s+-\s+/)[0] ?? title;

/**
 * Pick the hit that is this book: its title must share the book's main-title
 * words, the author's surname must match when both are known, and among those
 * the most-read edition wins.
 */
export const pickRatingHit = (book: Book, hits: HardcoverRatingHit[]) => {
  const want = words(mainTitle(formatTitle(book.title)));
  const surname = words(book.author || '').pop();
  const matches = hits.filter((h) => {
    const got = new Set(words(mainTitle(h.title)));
    const shared = want.filter((w) => got.has(w)).length;
    if (shared < Math.min(want.length, 2) && shared < want.length) return false;
    if (surname && h.authors.length) {
      return h.authors.some((a) => words(a).includes(surname));
    }
    return true;
  });
  return matches.sort((a, b) => b.usersCount - a.usersCount)[0] ?? null;
};

export const fetchRating = async (
  appService: AppService,
  client: HardcoverClient,
  book: Book,
  refresh = false,
): Promise<BookRating> => {
  const title = mainTitle(formatTitle(book.title));
  const surname =
    (book.author || '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .pop() ?? '';
  const query = `${title} ${surname}`.trim();
  const documents = await cachedCall(
    appService,
    'hardcover:search',
    query,
    () => client.searchBookDocuments(query),
    refresh,
  );
  const hit = pickRatingHit(book, documents.map(toRatingHit));
  const rating: BookRating = {
    bookHash: book.hash,
    source: 'hardcover',
    sourceId: hit ? String(hit.bookId) : null,
    url: hit?.slug ? `https://hardcover.app/books/${hit.slug}` : null,
    rating: hit && hit.ratingsCount > 0 ? hit.rating : null,
    ratingsCount: hit?.ratingsCount ?? 0,
    usersCount: hit?.usersCount ?? 0,
    fetchedAt: Date.now(),
  };
  await saveRating(appService, rating);
  return rating;
};

/**
 * Rate every book without a rating from the last 30 days, one at a time. The
 * Hardcover client's rate-limit gate paces the calls; `signal` stops between books.
 */
export const rateLibrary = async (
  appService: AppService,
  client: HardcoverClient,
  books: Book[],
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
) => {
  const fresh = new Set(
    (await exportRatings(appService))
      .filter((r) => Date.now() - r.fetchedAt < RATING_MAX_AGE_MS)
      .map((r) => r.bookHash),
  );
  const todo = books.filter((b) => !b.deletedAt && !fresh.has(b.hash));
  let done = 0;
  let failed = 0;
  for (const book of todo) {
    if (signal?.aborted) break;
    try {
      await fetchRating(appService, client, book);
    } catch (e) {
      failed += 1;
      console.warn('[ratings] failed for', book.title, e);
    }
    onProgress(++done, todo.length);
  }
  return { rated: done - failed, failed, skipped: books.length - todo.length };
};
