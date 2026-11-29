import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import type { BookMetadata } from '@/libs/document';
import type { AISettings } from '@/services/ai/types';
import type { HardcoverClient } from '@/services/hardcover';
import { formatAuthors, formatPublisher, formatTitle, getContributorNames } from '@/utils/book';
import { fetchRating, loadRating } from './ratings';
import { fetchBookDetails, loadBookDetails } from './details';
import { gatherCatalogueRecord } from './openlibrary';
import { BookMaterial, BookText, loadTexts, modelName, reviewSources, writeText } from './texts';
import { readBookSample } from './bookSample';
import { loadAddedReviews } from './addedReviews';
import { typeFromCategories } from './bookType';

/** What the AI gets about a book from its own file metadata. */
export const materialFromBook = (
  book: Book,
  metadata: BookMetadata | null | undefined,
): Omit<BookMaterial, 'details'> => {
  const year = metadata?.published?.match(/\d{1,4}/)?.[0];
  return {
    title: formatTitle(book.title).replace(/ /g, ' '),
    author: formatAuthors(book.author, book.primaryLanguage),
    year: year ? String(Number(year)) : '',
    publisher: metadata?.publisher ? formatPublisher(metadata.publisher) : '',
    subjects: getContributorNames(metadata?.subject),
    fileDescription: metadata?.description,
  };
};

export interface EnrichProgress {
  done: number;
  total: number;
  title: string;
}

export interface EnrichResult {
  books: number;
  rated: number;
  essays: number;
  summaries: number;
  failed: number;
}

/**
 * The overnight run: for every book, the Hardcover rating and details (served
 * from the store when already fetched), then the AI essay and review summary
 * when missing. One book at a time; one failing book is counted and skipped.
 * `client` null skips Hardcover; `ai` null skips the texts. `rewrite` also
 * replaces AI texts written by another model, `force` every AI text; texts
 * edited by hand are always kept. With `http` the book is first identified on
 * Open Library and its catalogue record goes into the AI material.
 */
export const enrichLibrary = async (
  appService: AppService,
  client: HardcoverClient | null,
  ai: AISettings | null,
  books: Book[],
  onProgress: (p: EnrichProgress) => void,
  signal?: AbortSignal,
  {
    rewrite = false,
    force = false,
    http,
  }: { rewrite?: boolean; force?: boolean; http?: typeof fetch } = {},
): Promise<EnrichResult> => {
  const current = ai ? modelName(ai) : null;
  const stale = (t: BookText | undefined) =>
    !t || (!t.edited && (force || (rewrite && t.model !== current)));
  const todo = books.filter((b) => !b.deletedAt);
  const result: EnrichResult = { books: todo.length, rated: 0, essays: 0, summaries: 0, failed: 0 };
  for (const [i, book] of todo.entries()) {
    if (signal?.aborted) break;
    onProgress({ done: i, total: todo.length, title: formatTitle(book.title) });
    try {
      let rating = await loadRating(appService, book.hash);
      if (client && !rating) {
        rating = await fetchRating(appService, client, book);
        result.rated += 1;
      }
      const details = rating?.sourceId
        ? client
          ? await fetchBookDetails(appService, client, rating.sourceId)
          : await loadBookDetails(appService, rating.sourceId)
        : null;
      if (ai) {
        const texts = await loadTexts(appService, book.hash);
        const essayDue = stale(texts.essay);
        // Reader reviews or, once looked up, Wikipedia's reception: decided below.
        const reviewsDue = stale(texts.reviews) && (!!details?.reviews.length || !!http);
        if (essayDue || reviewsDue) {
          const metadata =
            book.metadata ?? (await appService.fetchBookDetails(book).catch(() => null));
          const found = http
            ? await gatherCatalogueRecord(appService, http, book).catch((e) => {
                console.warn('[enrich] Open Library lookup failed for', book.title, e);
                return null;
              })
            : null;
          const material: BookMaterial = {
            ...materialFromBook(book, metadata),
            details,
            found,
            bookType: typeFromCategories(book.tags),
            sample: essayDue ? await readBookSample(appService, book) : null,
            addedReviews: reviewsDue ? await loadAddedReviews(appService, book.hash) : [],
          };
          if (essayDue) {
            await writeText(appService, ai, book.hash, 'essay', material);
            result.essays += 1;
          }
          if (reviewsDue && reviewSources(material).length) {
            await writeText(appService, ai, book.hash, 'reviews', material);
            result.summaries += 1;
          }
        }
      }
    } catch (e) {
      result.failed += 1;
      console.warn('[enrich] failed for', book.title, e);
    }
  }
  onProgress({ done: todo.length, total: todo.length, title: '' });
  return result;
};
