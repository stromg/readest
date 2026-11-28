import { AppService } from '@/types/system';
import type { HardcoverClient } from '@/services/hardcover';
import { cachedCall } from './db';

/** What Hardcover says about a book beyond its rating. */
export interface BookDetails {
  description: string;
  genres: string[];
  moods: string[];
  lists: Array<{ name: string; booksCount: number; likes: number; url: string }>;
  reviews: Array<{ rating: number | null; text: string; likes: number; user: string }>;
  reviewsUrl: string | null;
}

type RawList = {
  list?: {
    name?: string;
    slug?: string;
    books_count?: number;
    likes_count?: number;
    user?: { username?: string };
  };
};
type RawReview = {
  rating?: number | null;
  review_raw?: string | null;
  likes_count?: number;
  user?: { username?: string };
};
type RawTag = { tag?: string };

/** Parse a raw `books_by_pk` document (as stored in api_cache) into BookDetails. */
export const toBookDetails = (raw: Record<string, unknown> | null): BookDetails | null => {
  if (!raw) return null;
  const slug = (raw['slug'] as string | undefined) ?? null;
  const tags = (raw['cached_tags'] as Record<string, RawTag[]> | undefined) ?? {};
  return {
    description: String(raw['description'] ?? '').trim(),
    genres: (tags['Genre'] ?? []).map((t) => t.tag ?? '').filter(Boolean),
    moods: (tags['Mood'] ?? []).map((t) => t.tag ?? '').filter(Boolean),
    lists: ((raw['list_books'] as RawList[] | undefined) ?? [])
      .map(({ list }) => list)
      .filter((l): l is NonNullable<RawList['list']> => !!l?.name)
      .map((l) => ({
        name: l.name ?? '',
        booksCount: l.books_count ?? 0,
        likes: l.likes_count ?? 0,
        url: `https://hardcover.app/@${l.user?.username ?? ''}/lists/${l.slug ?? ''}`,
      })),
    reviews: ((raw['user_books'] as RawReview[] | undefined) ?? [])
      .filter((r) => (r.review_raw ?? '').trim())
      .map((r) => ({
        rating: r.rating ?? null,
        text: (r.review_raw ?? '').trim(),
        likes: r.likes_count ?? 0,
        user: r.user?.username ?? '',
      })),
    reviewsUrl: slug ? `https://hardcover.app/books/${slug}/reviews` : null,
  };
};

/** Hardcover details for a matched book, fetched once and then served from the store. */
export const fetchBookDetails = async (
  appService: AppService,
  client: HardcoverClient,
  hardcoverBookId: string,
  refresh = false,
) =>
  toBookDetails(
    await cachedCall(
      appService,
      'hardcover:book',
      hardcoverBookId,
      () => client.getBookDetails(Number(hardcoverBookId)),
      refresh,
    ),
  );

/** Details already in the store, without any network call (null when never fetched). */
export const loadBookDetails = async (appService: AppService, hardcoverBookId: string) => {
  try {
    return toBookDetails(
      await cachedCall(appService, 'hardcover:book', hardcoverBookId, () => {
        throw new Error('not cached');
      }),
    );
  } catch {
    return null;
  }
};
