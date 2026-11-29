import { AppService } from '@/types/system';
import { withDb } from './db';

/** A rating you entered yourself, e.g. copied from Goodreads or Amazon. */
export interface ManualRating {
  bookHash: string;
  source: string;
  rating: number;
  ratingsCount: number | null;
  /** fork: the page the rating comes from, when you gave one. */
  url?: string | null;
  updatedAt: number;
}

export const RATING_SOURCES = ['goodreads', 'amazon', 'storygraph', 'hardcover', 'other'] as const;

export const RATING_SOURCE_LABELS: Record<string, string> = {
  goodreads: 'Goodreads',
  amazon: 'Amazon',
  storygraph: 'StoryGraph',
  hardcover: 'Hardcover',
  other: 'Other',
};

type Row = {
  book_hash: string;
  source: string;
  rating: number;
  ratings_count: number | null;
  url: string | null;
  updated_at: number;
};

const fromRow = (r: Row): ManualRating => ({
  bookHash: r.book_hash,
  source: r.source,
  rating: r.rating,
  ratingsCount: r.ratings_count,
  url: r.url ?? null,
  updatedAt: r.updated_at,
});

const UPSERT_SQL = `INSERT INTO manual_ratings (book_hash, source, rating, ratings_count, url, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(book_hash, source) DO UPDATE SET
    rating = excluded.rating, ratings_count = excluded.ratings_count, url = excluded.url,
    updated_at = excluded.updated_at`;

const toParams = (r: ManualRating) => [
  r.bookHash,
  r.source,
  r.rating,
  r.ratingsCount,
  r.url ?? null,
  r.updatedAt,
];

export const loadManualRatings = (appService: AppService, bookHash: string) =>
  withDb(appService, async (db) =>
    (
      await db.select<Row>('SELECT * FROM manual_ratings WHERE book_hash = ? ORDER BY source', [
        bookHash,
      ])
    ).map(fromRow),
  );

export const saveManualRating = (appService: AppService, r: ManualRating) =>
  withDb(appService, (db) => db.execute(UPSERT_SQL, toParams(r)));

export const deleteManualRating = (appService: AppService, bookHash: string, source: string) =>
  withDb(appService, (db) =>
    db.execute('DELETE FROM manual_ratings WHERE book_hash = ? AND source = ?', [bookHash, source]),
  );

export const exportManualRatings = (appService: AppService) =>
  withDb(appService, async (db) =>
    (await db.select<Row>('SELECT * FROM manual_ratings')).map(fromRow),
  );

/** Restore from a backup; a newer local value is kept. */
export const importManualRatings = (appService: AppService, ratings: ManualRating[]) =>
  withDb(appService, async (db) => {
    for (const r of ratings) {
      await db.execute(
        `${UPSERT_SQL} WHERE excluded.updated_at > manual_ratings.updated_at`,
        toParams(r),
      );
    }
  });
