import { AppService } from '@/types/system';
import { withDb } from './db';

/** A review you added to a book page: a short quote and where it comes from. */
export interface AddedReview {
  id: string;
  bookHash: string;
  quote: string;
  /** Who wrote it or where, e.g. "The Guardian" or "Goodreads, @anna". */
  source: string;
  url: string | null;
  addedAt: number;
}

type Row = {
  id: string;
  book_hash: string;
  quote: string;
  source: string;
  url: string | null;
  added_at: number;
};

const fromRow = (r: Row): AddedReview => ({
  id: r.id,
  bookHash: r.book_hash,
  quote: r.quote,
  source: r.source,
  url: r.url,
  addedAt: r.added_at,
});

/** Only web links count as a review's address. */
export const cleanReviewUrl = (url: string) => {
  const u = url.trim();
  return /^https?:\/\/\S+$/.test(u) ? u : null;
};

export const loadAddedReviews = (appService: AppService, bookHash: string) =>
  withDb(appService, async (db) =>
    (
      await db.select<Row>('SELECT * FROM added_reviews WHERE book_hash = ? ORDER BY added_at', [
        bookHash,
      ])
    ).map(fromRow),
  );

export const addReview = async (
  appService: AppService,
  review: Omit<AddedReview, 'id' | 'addedAt'>,
): Promise<AddedReview> => {
  const added: AddedReview = {
    ...review,
    quote: review.quote.trim(),
    source: review.source.trim(),
    url: review.url ? cleanReviewUrl(review.url) : null,
    id: crypto.randomUUID(),
    addedAt: Date.now(),
  };
  await withDb(appService, (db) =>
    db.execute(
      'INSERT INTO added_reviews (id, book_hash, quote, source, url, added_at) VALUES (?, ?, ?, ?, ?, ?)',
      [added.id, added.bookHash, added.quote, added.source, added.url, added.addedAt],
    ),
  );
  return added;
};

export const deleteAddedReview = (appService: AppService, id: string) =>
  withDb(appService, (db) => db.execute('DELETE FROM added_reviews WHERE id = ?', [id]));
