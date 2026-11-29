import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import { DocumentLoader } from '@/libs/document';
import { formatAuthors, formatTitle } from '@/utils/book';
import { partialMD5 } from '@/utils/md5';
import type { ClosableFile } from '@/utils/file';
import { makeSafeFilename } from '@/utils/misc';
import { mainTitle, words } from './ratings';
import { findEditions } from './editions';
import { useSettingsStore } from '@/store/settingsStore';

/** Where a Kobo running its own software mounts on macOS over USB. */
export const DEFAULT_KOBO_VOLUME = '/Volumes/KOBOeReader';
/** A Kobo mount the app may read and eject: one folder under /Volumes. */
export const isKoboVolume = (path: string) => /^\/Volumes\/[^/]+$/.test(path);
/** The Kobo's mount, as set in Settings → Integrations. */
export const koboVolume = () => {
  const set = useSettingsStore.getState().settings?.koboVolume;
  return set && isKoboVolume(set) ? set : DEFAULT_KOBO_VOLUME;
};
/** The reading list of the books on the Kobo. */
export const KOBO_LIST = 'On my Kobo';

const BOOK_EXTS = ['epub', 'kepub', 'pdf', 'mobi', 'azw3', 'cbz', 'fb2', 'txt'];

export interface KoboBook {
  path: string;
  /** Readest's book id for this file (its partial MD5). */
  hash: string;
  title: string;
  author: string;
}

/**
 * The books on a plugged-in Kobo, with the title and author inside each file.
 * Only reads: nothing on the Kobo is changed. Null when no Kobo is mounted.
 */
export const readKoboBooks = async (appService: AppService): Promise<KoboBook[] | null> => {
  const volume = koboVolume();
  if (!(await appService.exists(volume, 'None').catch(() => false))) return null;
  const items = await appService.readDirectory(volume, 'None', BOOK_EXTS);
  const books: KoboBook[] = [];
  for (const item of items) {
    const path = `${volume}/${item.path}`;
    // Skip hidden folders (.kobo, .Trashes) and macOS "._" sidecar files.
    if (item.path.split('/').some((part) => part.startsWith('.'))) continue;
    // The directory walk can return other files (e.g. the Kobo's databases).
    if (!BOOK_EXTS.includes(item.path.split('.').pop()?.toLowerCase() ?? '')) continue;
    let file: File | undefined;
    try {
      file = await appService.openFile(path, 'None');
      const { book } = await new DocumentLoader(file).open();
      books.push({
        path,
        hash: await partialMD5(file),
        title: formatTitle(book.metadata.title),
        author: formatAuthors(book.metadata.author),
      });
    } catch (e) {
      console.warn('[kobo] could not read', path, e);
    } finally {
      // An open file keeps the Kobo busy, and macOS then refuses to eject it.
      await (file as Partial<ClosableFile> | undefined)?.close?.().catch(() => {});
    }
  }
  return books;
};

const titleKey = (title: string) => words(mainTitle(title)).join(' ');

/** A Kobo file's format as Readest names it (a .kepub.epub is an EPUB). */
const koboFormat = (path: string) => {
  const ext = path.split('.').pop()?.toUpperCase() ?? '';
  return ext === 'KEPUB' ? 'EPUB' : ext;
};

/**
 * Pair each Kobo book with a library book: the same file, or the same title
 * with a shared author name (Calibre converts books it sends, so the files
 * differ). Books without a pair are to be imported.
 */
export const matchKoboBooks = (kobo: KoboBook[], library: Book[]) => {
  const live = library.filter((b) => !b.deletedAt);
  const matched = new Map<string, string>();
  const unmatched: KoboBook[] = [];
  for (const k of kobo) {
    const names = new Set(words(k.author));
    const sameBook = live.filter(
      (b) =>
        titleKey(b.title) === titleKey(k.title) &&
        (!b.author || !k.author || words(b.author).some((w) => names.has(w))),
    );
    // Of a book's files, the one in the Kobo file's format.
    const same =
      live.find((b) => b.hash === k.hash) ??
      sameBook.find((b) => String(b.format).toUpperCase() === koboFormat(k.path)) ??
      sameBook[0];
    if (same) matched.set(k.path, same.hash);
    else unmatched.push(k);
  }
  return { matched, unmatched };
};

/** The files on the Kobo that are these library books. */
export const koboPathsFor = (kobo: KoboBook[], library: Book[], hashes: string[]) => {
  const { matched } = matchKoboBooks(kobo, library);
  return [...matched].filter(([, hash]) => hashes.includes(hash)).map(([path]) => path);
};

/**
 * Delete these library books' files from the plugged-in Kobo (the library
 * keeps its own copies). Returns how many files went; null without a Kobo.
 * The Kobo drops them from its own database when it is next ejected.
 */
export const deleteFromKobo = async (appService: AppService, library: Book[], hashes: string[]) => {
  const kobo = await readKoboBooks(appService);
  if (!kobo) return null;
  const paths = koboPathsFor(kobo, library, hashes);
  for (const path of paths) await appService.deleteFile(path, 'None');
  return paths.length;
};

/** Where a book goes on the Kobo, in Calibre's layout: Author/Title - Author.ext */
export const koboDestination = (book: Book, ext: string) => {
  const author = makeSafeFilename(book.author?.trim() || 'Unknown');
  const title = makeSafeFilename(book.title.trim());
  return `${koboVolume()}/${author}/${title} - ${author}.${ext}`;
};

/**
 * Copy library books to the plugged-in Kobo, skipping those already on it.
 * Returns the hashes now on the Kobo; null without a Kobo. The Kobo adds
 * the new files to its library when it is ejected.
 */
export const copyToKobo = async (appService: AppService, library: Book[], books: Book[]) => {
  const kobo = await readKoboBooks(appService);
  if (!kobo) return null;
  const onKobo: string[] = [];
  for (const chosen of books) {
    const editions = findEditions(chosen, library);
    const there = editions.find((b) => koboPathsFor(kobo, library, [b.hash]).length);
    if (there) {
      onKobo.push(there.hash);
      continue;
    }
    // A book with several files goes over as its best format (EPUB before PDF).
    const book = editions[0] ?? chosen;
    const src = await appService.resolveNativeBookFilePath(book);
    if (!src) continue;
    const dst = koboDestination(book, src.split('.').pop() ?? 'epub');
    await appService.createDir(dst.slice(0, dst.lastIndexOf('/')), 'None', true);
    await appService.copyFile(src, 'None', dst, 'None');
    onKobo.push(book.hash);
  }
  return onKobo;
};

/**
 * Eject the Kobo so it imports its new and removed books. False when macOS
 * refuses (another app is using it).
 */
export const ejectKobo = async () => {
  const { Command } = await import('@tauri-apps/plugin-shell');
  const result = await Command.create('eject-kobo', ['eject', koboVolume()]).execute();
  return result.code === 0;
};
