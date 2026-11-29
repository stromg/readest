import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import { DocumentLoader, type TOCItem } from '@/libs/document';

/** What the book itself shows about its content: its contents and its opening. */
export interface BookSample {
  /** Chapter titles, top levels first. */
  toc: string[];
  /** The first real text (preface, introduction or first chapter), about 1,200 words. */
  opening: string;
}

const MAX_TOC = 40;
const OPENING_WORDS = 1200;
// Cover, title and copyright pages are short; real text starts past them.
const MIN_SECTION_WORDS = 150;

const flattenToc = (items: TOCItem[] = [], depth = 0): string[] =>
  items.flatMap((item) => [
    `${'  '.repeat(depth)}${item.label.trim()}`,
    ...(depth < 1 ? flattenToc(item.subitems, depth + 1) : []),
  ]);

/** Turn a section's text into words, dropping markup and extra space. */
export const sectionWords = (text: string) =>
  text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);

/**
 * The table of contents and opening text of a book in the library, read from
 * its file. A PDF gives its outline only (its pages have no text to read here).
 * Null when the file can't be read.
 */
export const readBookSample = async (
  appService: AppService,
  book: Book,
): Promise<BookSample | null> => {
  try {
    const { file } = await appService.loadBookContent(book);
    const { book: doc, format } = await new DocumentLoader(file).open();
    const toc = flattenToc(doc.toc).filter(Boolean).slice(0, MAX_TOC);
    const words: string[] = [];
    if (format !== 'PDF') {
      for (const section of doc.sections) {
        if (words.length >= OPENING_WORDS) break;
        if (section.linear === 'no') continue;
        const body = (await section.createDocument().catch(() => null))?.body?.textContent ?? '';
        const found = sectionWords(body);
        if (found.length >= MIN_SECTION_WORDS || words.length) words.push(...found);
      }
    }
    return { toc, opening: words.slice(0, OPENING_WORDS).join(' ') };
  } catch (e) {
    console.warn('[book sample] could not read', book.title, e);
    return null;
  }
};
