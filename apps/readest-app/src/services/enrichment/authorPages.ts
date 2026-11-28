import { AppService } from '@/types/system';
import { md5 } from '@/utils/md5';
import { withDb } from './db';
import { words } from './ratings';

/** An author page you wrote yourself; it replaces what the sources say. */
export interface AuthorPage {
  name: string;
  born: string;
  died: string;
  bio: string;
  /** Portrait: a file in the Images folder, or a web address. */
  photo: string | null;
  /** The author's books; a book you don't have keeps a cover you pasted. */
  books: AuthorPageBook[];
  updatedAt: number;
}

export interface AuthorPageBook {
  title: string;
  /** A file in the Images folder, or a web address. */
  cover: string | null;
  /** The book in your library this entry is, if any: its cover, and it opens. */
  bookHash?: string;
}

/** Library books whose title contains every word typed so far. */
export const matchLibraryBooks = <T extends { title: string; deletedAt?: number | null }>(
  query: string,
  library: T[],
  limit = 3,
): T[] => {
  const q = words(query);
  if (!q.length) return [];
  return library
    .filter((b) => !b.deletedAt)
    .filter((b) => {
      const t = words(b.title);
      return q.every((w) => t.some((x) => x.startsWith(w)));
    })
    .slice(0, limit);
};

/** Pages are found by the author's name as written on your books. */
export const authorPageKey = (name: string) => words(name).join(' ');

export const loadAuthorPage = (appService: AppService, name: string) =>
  withDb(appService, async (db) => {
    const rows = await db.select<{ page: string }>(
      'SELECT page FROM author_pages WHERE author_key = ?',
      [authorPageKey(name)],
    );
    if (!rows[0]) return null;
    const page = JSON.parse(rows[0].page) as AuthorPage;
    // The first pages stored books as plain titles.
    const books = page.books as (AuthorPageBook | string)[];
    return {
      ...page,
      books: books.map((b) => (typeof b === 'string' ? { title: b, cover: null } : b)),
    };
  });

export const saveAuthorPage = (appService: AppService, key: string, page: AuthorPage) =>
  withDb(appService, (db) =>
    db.execute(
      `INSERT INTO author_pages (author_key, page, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(author_key) DO UPDATE SET page = excluded.page, updated_at = excluded.updated_at`,
      [authorPageKey(key), JSON.stringify(page), page.updatedAt],
    ),
  );

const IMAGE_DIR = 'author-pages';

/** Store a portrait or cover you pasted; returns its path in the Images folder. */
export const saveAuthorImage = async (
  appService: AppService,
  name: string,
  file: Blob,
): Promise<string> => {
  const ext = (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  // A new name per save, so the webview never shows an old image from its cache.
  const path = `${IMAGE_DIR}/${md5(authorPageKey(name))}-${Date.now()}.${ext}`;
  await appService.createDir(IMAGE_DIR, 'Images', true);
  await appService.writeFile(path, 'Images', await file.arrayBuffer());
  return path;
};

// One blob URL per stored image, kept for the session.
const blobUrls = new Map<string, string>();

/**
 * A URL the page can show for an image: a web address (cached), or a stored
 * file read into a blob (the asset protocol refuses the Images folder).
 */
export const pageImageUrl = async (appService: AppService, image: string) => {
  if (/^(blob|data):/.test(image)) return image;
  if (/^https?:\/\//.test(image)) return appService.getCachedImageUrl(image);
  const known = blobUrls.get(image);
  if (known) return known;
  const bytes = (await appService.readFile(image, 'Images', 'binary')) as ArrayBuffer;
  const ext = image.split('.').pop() ?? 'jpg';
  const type = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  blobUrls.set(image, url);
  return url;
};

/** Where to find a book you don't have. */
export const amazonSearchUrl = (title: string, author: string) =>
  `https://www.amazon.com/s?i=stripbooks&k=${encodeURIComponent(`${title} ${author}`)}`;

/**
 * What the book pages know about an author: your own page, a bio from a
 * source, a bio from the AI's general knowledge (or none: worth a look), or
 * nothing yet (no book page by them opened).
 */
export type AuthorStatus = 'page' | 'source' | 'ai' | 'unchecked';

export interface AuthorEntry {
  name: string;
  status: AuthorStatus;
  /** The stored short bio, to start a page from. */
  bio: string;
  /** The Open Library author record the bio was written for. */
  olKey: string | null;
}

const GENERAL = ' (general knowledge)';

export const listAuthorStatuses = (appService: AppService, names: string[]) =>
  withDb(appService, async (db) => {
    const pages = new Set(
      (await db.select<{ author_key: string }>('SELECT author_key FROM author_pages')).map(
        (r) => r.author_key,
      ),
    );
    // Open Library author records name the person; their bio row is keyed by record.
    const bios = new Map<string, { key: string; text: string; model: string | null }>();
    const rows = await db.select<{
      key: string;
      name: string | null;
      text: string;
      model: string | null;
    }>(
      `SELECT c.query AS key, json_extract(c.response, '$.name') AS name, t.text, t.model
       FROM api_cache c JOIN book_texts t
         ON t.book_hash = 'author:' || c.query AND t.kind = 'author'
       WHERE c.source = 'openlibrary:author'`,
    );
    for (const r of rows) if (r.name) bios.set(authorPageKey(r.name), r);
    return names.map((name): AuthorEntry => {
      const key = authorPageKey(name);
      const bio = bios.get(key);
      const status: AuthorStatus = pages.has(key)
        ? 'page'
        : !bio
          ? 'unchecked'
          : bio.text === 'UNKNOWN' || !bio.text || bio.model?.endsWith(GENERAL)
            ? 'ai'
            : 'source';
      return {
        name,
        status,
        bio: bio && bio.text !== 'UNKNOWN' ? bio.text : '',
        olKey: bio?.key ?? null,
      };
    });
  });

const mainTitleKey = (t: string) => words(t.split(':')[0] ?? t).join(' ');

/**
 * A first page to edit, from what the book page shows: the sources' books
 * with their covers, linked to your copy where you have one, then your
 * other books by the author.
 */
export const draftAuthorPage = (
  name: string,
  from: {
    bio: string;
    photo: string | null;
    born?: string;
    died?: string;
    works: { title: string; coverUrl: string }[];
    library: { hash: string; title: string; author?: string; deletedAt?: number | null }[];
  },
): AuthorPage => {
  const mine = from.library.filter(
    (b) => !b.deletedAt && authorPageKey(b.author ?? '') === authorPageKey(name),
  );
  const byTitle = new Map(
    from.library.filter((b) => !b.deletedAt).map((b) => [mainTitleKey(b.title), b]),
  );
  const books: AuthorPageBook[] = from.works.map((w) => {
    const owned = byTitle.get(mainTitleKey(w.title));
    return owned
      ? { title: w.title, cover: null, bookHash: owned.hash }
      : { title: w.title, cover: w.coverUrl || null };
  });
  const linked = new Set(books.map((b) => b.bookHash));
  for (const b of mine)
    if (!linked.has(b.hash)) books.push({ title: b.title, cover: null, bookHash: b.hash });
  return {
    name,
    born: from.born ?? '',
    died: from.died ?? '',
    bio: from.bio,
    photo: from.photo,
    books,
    updatedAt: 0,
  };
};
