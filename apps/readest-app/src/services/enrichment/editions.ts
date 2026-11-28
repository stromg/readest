import { Book } from '@/types/book';
import { formatTitle } from '@/utils/book';
import { mainTitle, words } from './ratings';

/** Preferred format first: reflowable ebooks over fixed-layout PDF. */
const FORMAT_RANK: Record<string, number> = {
  EPUB: 0,
  AZW3: 1,
  MOBI: 2,
  FB2: 3,
  CBZ: 4,
  TXT: 5,
  PDF: 6,
};

const rank = (b: Book) => FORMAT_RANK[String(b.format).toUpperCase()] ?? 5;

const titleKey = (b: Book) => words(mainTitle(formatTitle(b.title))).join(' ');
const surname = (b: Book) => words(b.author || '').pop() ?? '';

/**
 * The files in the library that are the same book as `book` (itself
 * included): same main title, and the same author surname when both files
 * name one. Best format first, so [0] is the one to open by default.
 */
export const findEditions = (book: Book, library: Book[]): Book[] => {
  const key = titleKey(book);
  const who = surname(book);
  return library
    .filter((b) => !b.deletedAt || b.hash === book.hash)
    .filter((b) => {
      if (b.hash === book.hash) return true;
      if (!key || titleKey(b) !== key) return false;
      const other = surname(b);
      return !who || !other || who === other;
    })
    .sort((a, b) => rank(a) - rank(b));
};

export interface EditionGroups {
  /** The file shown for its book: the best format of each group. */
  isPrimary: (book: Book) => boolean;
  /** The formats of a primary's book, best first (just its own for a single file). */
  formatsOf: (primaryHash: string) => string[];
  /** The files of a primary's book, best format first. */
  editionsOf: (primaryHash: string) => Book[];
}

/**
 * Group library files into books (same rules as findEditions) so the grid
 * shows one card per book. Linear: files are bucketed by title first.
 */
export const groupEditions = (books: Book[]): EditionGroups => {
  const byTitle = new Map<string, Book[]>();
  for (const b of books) {
    const key = titleKey(b) || `#${b.hash}`;
    byTitle.set(key, [...(byTitle.get(key) ?? []), b]);
  }
  const primaryOf = new Map<string, string>();
  const formats = new Map<string, string[]>();
  const members = new Map<string, Book[]>();
  for (const bucket of byTitle.values()) {
    const bySurname = new Map<string, Book[]>();
    for (const b of bucket) {
      const s = surname(b);
      bySurname.set(s, [...(bySurname.get(s) ?? []), b]);
    }
    // Files without an author join the book when exactly one author has this title.
    const named = [...bySurname.keys()].filter(Boolean);
    const unnamed = bySurname.get('');
    if (unnamed && named.length === 1) {
      bySurname.set(named[0]!, [...bySurname.get(named[0]!)!, ...unnamed]);
      bySurname.delete('');
    }
    for (const group of bySurname.values()) {
      const sorted = [...group].sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt);
      const primary = sorted[0]!;
      for (const b of sorted) primaryOf.set(b.hash, primary.hash);
      members.set(primary.hash, sorted);
      formats.set(
        primary.hash,
        sorted.map((b) => String(b.format).toUpperCase()),
      );
    }
  }
  return {
    isPrimary: (book) => (primaryOf.get(book.hash) ?? book.hash) === book.hash,
    formatsOf: (hash) => formats.get(hash) ?? [],
    editionsOf: (hash) => members.get(hash) ?? [],
  };
};
