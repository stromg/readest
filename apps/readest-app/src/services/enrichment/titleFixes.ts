import { generateText } from 'ai';
import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import type { AISettings } from '@/services/ai/types';
import { cachedCall } from './db';
import { decodeFileTitle, findBookOnOpenLibrary, hasKnownAuthor } from './openlibrary';
import { textModel } from './texts';

type Http = typeof fetch;

/** A better title and author for a book whose title is a file name. */
export interface TitleFix {
  book: Book;
  title: string;
  author: string;
  /** Open Library confirmed it, the AI guessed it, or only the file name was cleaned. */
  source: 'openlibrary' | 'ai' | 'file name';
}

/** Books whose title is still a file name like Pride.And.Prejudice-Austen. */
export const hasFileNameTitle = (book: Book) => !book.deletedAt && !!decodeFileTitle(book.title);

type Guess = { title: string; author: string } | null;

/** Ask the AI which book a file name is (answer stored, asked once per name). */
const guessBook = (appService: AppService, ai: AISettings, book: Book) =>
  cachedCall<Guess>(
    appService,
    'ai:identify-file',
    `${book.title}|${book.author ?? ''}`,
    async () => {
      const { text } = await generateText({
        model: textModel(ai),
        prompt: `An ebook file is named "${book.title}". Its author field says "${book.author ?? ''}", which may be wrong (an uploader name, or blank). Which book is it? Reply only with JSON {"title": "...", "author": "..."}: the title as usually published, without edition or series notes, and the author's full name. If you can't tell which book it is, reply UNKNOWN.`,
      });
      const json = text.match(/\{[\s\S]*\}/)?.[0];
      if (!json) return null;
      const g = JSON.parse(json) as { title?: string; author?: string };
      return g.title?.trim() ? { title: g.title.trim(), author: g.author?.trim() ?? '' } : null;
    },
  );

/**
 * The best fix for one book: Open Library's record for the decoded name,
 * else the AI's guess (confirmed on Open Library when it can be), else the
 * cleaned file name.
 */
export const proposeTitleFix = async (
  appService: AppService,
  http: Http,
  ai: AISettings | undefined,
  book: Book,
): Promise<TitleFix | null> => {
  const decoded = decodeFileTitle(book.title);
  if (!decoded) return null;
  const fromOL = (found: { title: string; authors: string[] }) =>
    ({
      book,
      title: found.title,
      author: found.authors.join(', '),
      source: 'openlibrary',
    }) as const;

  // Without an author a title hit is any book with those words: not a match.
  const found = hasKnownAuthor(book)
    ? await findBookOnOpenLibrary(appService, http, book).catch(() => null)
    : null;
  if (found) return fromOL(found);

  if (ai?.enabled) {
    const guess = await guessBook(appService, ai, book).catch(() => null);
    if (guess) {
      const confirmed = await findBookOnOpenLibrary(appService, http, {
        ...book,
        ...guess,
      }).catch(() => null);
      if (confirmed && guess.author) return fromOL(confirmed);
      return { book, title: guess.title, author: guess.author, source: 'ai' };
    }
  }
  return {
    book,
    title: decoded.title,
    author: book.author?.trim() || decoded.author,
    source: 'file name',
  };
};
