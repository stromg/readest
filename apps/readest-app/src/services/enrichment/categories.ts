import { generateText } from 'ai';
import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import type { AISettings } from '@/services/ai/types';
import type { BookshelfDefinition } from '@/types/bookshelf';
import { createBookshelf } from '@/services/bookshelves/definitions';
import { withDb } from './db';
import { loadRating } from './ratings';
import { loadBookDetails } from './details';
import { materialFromBook } from './library';
import { modelName, textModel } from './texts';

/**
 * Library categories, written to each book as ordinary tags so smart shelves
 * ("Tags contains Sci-fi") can show them. The categories a run assigned are
 * remembered in book_categories, so a redo replaces only those and never a
 * tag the reader added.
 */
export const CATEGORIES = [
  'Sci-fi',
  'Fantasy',
  'Fiction',
  'Classics',
  'Philosophy',
  'Psychology',
  'Economics',
  'History',
  'Science',
  'Health',
  'Programming',
  'Math',
  'Art & design',
  'Self-help',
  'Swedish',
] as const;

const MAX_PER_BOOK = 3;

/** The model's answer mapped onto CATEGORIES (list spelling), unknown names dropped. */
export const parseCategories = (answer: string): string[] => {
  const byKey = new Map(CATEGORIES.map((c) => [c.toLowerCase(), c as string]));
  const picked = answer
    .split(/[,\n;]+/)
    .map((s) =>
      byKey.get(
        s
          .trim()
          .replace(/^[-*\d.\s]+/, '')
          .toLowerCase(),
      ),
    )
    .filter((c): c is string => !!c);
  return [...new Set(picked)].slice(0, MAX_PER_BOOK);
};

const loadAssigned = (appService: AppService) =>
  withDb(appService, async (db) => {
    const rows = await db.select<{ book_hash: string; categories: string }>(
      'SELECT book_hash, categories FROM book_categories',
    );
    return new Map(rows.map((r) => [r.book_hash, JSON.parse(r.categories) as string[]]));
  });

const saveAssigned = (appService: AppService, hash: string, cats: string[], model: string | null) =>
  withDb(appService, (db) =>
    db.execute(
      `INSERT INTO book_categories (book_hash, categories, model, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(book_hash) DO UPDATE SET categories = excluded.categories,
         model = excluded.model, updated_at = excluded.updated_at`,
      [hash, JSON.stringify(cats), model, Date.now()],
    ),
  );

const buildPrompt = (book: Book, genres: string[], description: string) => {
  const m = materialFromBook(book, book.metadata);
  return {
    system: `You sort books in a personal library. Answer only with category names from this list, comma separated, most fitting first, at most ${MAX_PER_BOOK}: ${CATEGORIES.join(', ')}. "Fiction" is for novels and stories; add "Sci-fi" or "Fantasy" when they apply. "Swedish" only when the book is written in Swedish.`,
    prompt: [
      `Title: ${m.title}`,
      `Author: ${m.author || 'unknown'}`,
      book.primaryLanguage && `Language: ${book.primaryLanguage}`,
      genres.length > 0 && `Genres (Hardcover): ${genres.join(', ')}`,
      m.subjects.length > 0 && `Subjects: ${m.subjects.join(', ')}`,
      description && `Description: ${description.replace(/<[^>]+>/g, ' ').slice(0, 800)}`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
};

export interface CategorizeResult {
  categorized: number;
  failed: number;
  /** Books whose tags changed; the caller saves them to the library. */
  changed: Book[];
}

/**
 * Give every book without assigned categories (or every book, with `redo`)
 * up to three categories as tags. Genres come from the stored Hardcover
 * details only: this makes model calls, never Hardcover calls.
 */
export const categorizeLibrary = async (
  appService: AppService,
  ai: AISettings,
  books: Book[],
  onProgress: (done: number, total: number, title: string) => void,
  { redo = false }: { redo?: boolean } = {},
): Promise<CategorizeResult> => {
  const assigned = await loadAssigned(appService);
  const todo = books.filter((b) => !b.deletedAt && (redo || !assigned.has(b.hash)));
  const result: CategorizeResult = { categorized: 0, failed: 0, changed: [] };
  for (const [i, book] of todo.entries()) {
    onProgress(i, todo.length, book.title);
    try {
      const rating = await loadRating(appService, book.hash);
      const details = rating?.sourceId ? await loadBookDetails(appService, rating.sourceId) : null;
      const { system, prompt } = buildPrompt(
        book,
        details?.genres ?? [],
        details?.description || book.metadata?.description || '',
      );
      const answer = await generateText({ model: textModel(ai), system, prompt });
      const cats = parseCategories(answer.text);
      if (!cats.length) throw new Error(`No known category in "${answer.text.slice(0, 80)}"`);
      const previous = new Set(assigned.get(book.hash) ?? []);
      const own = (book.tags ?? []).filter((t) => !previous.has(t));
      const now = Date.now();
      result.changed.push({
        ...book,
        tags: [...new Set([...own, ...cats])],
        updatedAt: now,
        metadataUpdatedAt: now,
      });
      await saveAssigned(appService, book.hash, cats, modelName(ai) ?? null);
      result.categorized += 1;
    } catch (e) {
      result.failed += 1;
      console.warn('[categories] failed for', book.title, e);
    }
  }
  onProgress(todo.length, todo.length, '');
  return result;
};

/** New smart shelves ("Tags contains <category>") for categories in use that have none yet. */
export const categoryShelves = (
  existing: BookshelfDefinition[],
  inUse: string[],
): BookshelfDefinition[] => {
  const covered = new Set(
    existing.flatMap((s) =>
      s.filters.children.flatMap((c) =>
        c.type === 'rule' && c.field === 'tags' && c.operator === 'contains'
          ? [String(c.value)]
          : [],
      ),
    ),
  );
  return CATEGORIES.filter((c) => inUse.includes(c) && !covered.has(c)).map((name) => ({
    ...createBookshelf(name),
    layout: 'grid' as const,
    filters: {
      type: 'group' as const,
      match: 'all' as const,
      children: [
        {
          type: 'rule' as const,
          field: 'tags',
          kind: 'collection' as const,
          operator: 'contains' as const,
          value: name,
        },
      ],
    },
  }));
};
