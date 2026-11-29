import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import { formatTitle } from '@/utils/book';
import { cachedCall } from './db';
import { mainTitle, words } from './ratings';

/**
 * Free, open book and author data: Open Library (Internet Archive) for real
 * titles, authors, years, ISBNs and author bios, and Wikipedia's summary API
 * for a short author profile. Every response is stored (api_cache) and never
 * fetched twice. Requests carry a generic client name and nothing personal.
 */
type Http = typeof fetch;

const HEADERS = {
  'User-Agent': 'ReadestPersonalLibrary/0.1 (personal book library)',
  'Api-User-Agent': 'ReadestPersonalLibrary/0.1 (personal book library)',
};

const getJson = async (http: Http, url: string): Promise<Record<string, unknown> | null> => {
  const res = await http(url, { headers: HEADERS });
  if (res.status === 404) return null; // a miss is an answer too: stored, not asked again
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
};

/**
 * A title still in our file naming scheme, "Title.Of.Book-Surname.YEAR"
 * (no spaces, words joined by dots), read back into its parts. Null for a
 * normal title.
 */
export const decodeFileTitle = (
  raw: string,
): { title: string; author: string; year: string } | null => {
  const s = raw.trim();
  if (/\s/.test(s) || !s.includes('.')) return null;
  const yearMatch = s.match(/\.(\d{4})$/);
  const rest = yearMatch ? s.slice(0, -5) : s;
  const dash = rest.lastIndexOf('-');
  const titlePart = dash > 0 ? rest.slice(0, dash) : rest;
  const authorPart = dash > 0 ? rest.slice(dash + 1) : '';
  return {
    title: titlePart.replace(/\./g, ' ').trim(),
    author: authorPart.replace(/\./g, ' ').trim(),
    year: yearMatch?.[1] ?? '',
  };
};

type OLDoc = {
  key?: string;
  title?: string;
  subtitle?: string;
  author_name?: string[];
  author_key?: string[];
  first_publish_year?: number;
  publisher?: string[];
  isbn?: string[];
  cover_i?: number;
  number_of_pages_median?: number;
};

/** The search hit that is this book: shares its main-title words and, when known, the surname. */
export const pickOpenLibraryDoc = (book: Pick<Book, 'title' | 'author'>, docs: OLDoc[]) => {
  const want = words(mainTitle(book.title));
  const surname = words(book.author || '').pop();
  return (
    docs.find((d) => {
      const got = new Set(words(d.title ?? ''));
      const shared = want.filter((w) => got.has(w)).length;
      if (shared < Math.min(want.length, 2)) return false;
      if (surname && d.author_name?.length) {
        return d.author_name.some((a) => words(a).includes(surname));
      }
      return !surname;
    }) ?? null
  );
};

export interface OpenLibraryBook {
  key: string;
  url: string;
  title: string;
  subtitle: string;
  authors: string[];
  authorKeys: string[];
  year: string;
  publisher: string;
  isbn: string;
  coverUrl: string | null;
  pages: number | null;
}

const toBook = (d: OLDoc): OpenLibraryBook => ({
  key: d.key ?? '',
  url: `https://openlibrary.org${d.key ?? ''}`,
  title: d.title ?? '',
  subtitle: d.subtitle ?? '',
  authors: d.author_name ?? [],
  authorKeys: d.author_key ?? [],
  year: d.first_publish_year ? String(d.first_publish_year) : '',
  publisher: d.publisher?.[0] ?? '',
  isbn: d.isbn?.find((i) => i.length === 13) ?? d.isbn?.[0] ?? '',
  coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
  pages: d.number_of_pages_median ?? null,
});

/** Open Library matches the reader rejected for a book ("Not this book"), kept in api_cache. */
const loadRejected = (appService: AppService, bookHash: string) =>
  cachedCall<string[]>(appService, 'user:rejected-openlibrary', bookHash, async () => {
    throw new Error('none');
  }).catch(() => [] as string[]);

export const rejectOpenLibraryMatch = async (
  appService: AppService,
  bookHash: string,
  workKey: string,
) => {
  const keys = [...new Set([...(await loadRejected(appService, bookHash)), workKey])];
  await cachedCall(appService, 'user:rejected-openlibrary', bookHash, async () => keys, true);
};

/** The book's author is known: in the file, or as the surname in our file naming scheme. */
export const hasKnownAuthor = (book: Pick<Book, 'title' | 'author'>) =>
  !!(book.author?.trim() || decodeFileTitle(book.title)?.author);

const SEARCH_FIELDS =
  'key,title,subtitle,author_name,author_key,first_publish_year,publisher,isbn,cover_i,number_of_pages_median';

/** The book on Open Library, searched by its (decoded) title and author. Null when not found. */
export const findBookOnOpenLibrary = async (
  appService: AppService,
  http: Http,
  book: Book,
  refresh = false,
): Promise<OpenLibraryBook | null> => {
  const decoded = decodeFileTitle(book.title);
  const title = decoded?.title || mainTitle(formatTitle(book.title));
  const author = book.author || decoded?.author || '';
  const params = new URLSearchParams({ title, limit: '5', fields: SEARCH_FIELDS });
  if (author) params.set('author', author);
  const url = `https://openlibrary.org/search.json?${params.toString()}`;
  const res = await cachedCall(
    appService,
    'openlibrary:search',
    params.toString(),
    () => getJson(http, url),
    refresh,
  );
  const rejected = new Set(await loadRejected(appService, book.hash));
  const docs = ((res?.['docs'] as OLDoc[] | undefined) ?? []).filter(
    (d) => !rejected.has(d.key ?? ''),
  );
  const doc = pickOpenLibraryDoc({ title, author }, docs);
  return doc ? toBook(doc) : null;
};

export interface AuthorProfile {
  key: string;
  name: string;
  bio: string;
  born: string;
  died: string;
  photoUrl: string | null;
  url: string;
  wikipediaTitle: string | null;
  wikidataId: string | null;
}

/** Parse an Open Library author record (bio is plain text or {type, value}). */
export const toAuthorProfile = (key: string, raw: Record<string, unknown>): AuthorProfile => {
  const bio = raw['bio'];
  const photos = ((raw['photos'] as number[] | undefined) ?? []).filter((p) => p > 0);
  const wiki = String(raw['wikipedia'] ?? '');
  return {
    key,
    name: String(raw['name'] ?? raw['personal_name'] ?? ''),
    bio: (typeof bio === 'string' ? bio : String((bio as { value?: string })?.value ?? '')).trim(),
    born: String(raw['birth_date'] ?? ''),
    died: String(raw['death_date'] ?? ''),
    photoUrl: photos[0] ? `https://covers.openlibrary.org/a/id/${photos[0]}-M.jpg` : null,
    url: `https://openlibrary.org/authors/${key}`,
    wikipediaTitle: wiki.match(/wikipedia\.org\/wiki\/([^?#]+)/)?.[1] ?? null,
    wikidataId:
      (raw['remote_ids'] as { wikidata?: string } | undefined)?.wikidata?.match(/^Q\d+$/)?.[0] ??
      null,
  };
};

export const fetchAuthorProfile = async (
  appService: AppService,
  http: Http,
  key: string,
): Promise<AuthorProfile | null> => {
  const raw = await cachedCall(appService, 'openlibrary:author', key, () =>
    getJson(http, `https://openlibrary.org/authors/${encodeURIComponent(key)}.json`),
  );
  return raw ? toAuthorProfile(key, raw) : null;
};

export interface WikiSummary {
  title: string;
  /** Wikidata's short description, e.g. "British biochemist". */
  description: string;
  extract: string;
  imageUrl: string | null;
  url: string;
}

/** Wikipedia's lead-section summary for a page title (e.g. "Jack_London"). */
export const fetchWikipediaSummary = async (
  appService: AppService,
  http: Http,
  pageTitle: string,
): Promise<WikiSummary | null> => {
  const raw = await cachedCall(appService, 'wikipedia:summary', pageTitle, () =>
    getJson(
      http,
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`,
    ),
  );
  if (!raw || raw['type'] === 'disambiguation') return null;
  const urls = raw['content_urls'] as { desktop?: { page?: string } } | undefined;
  return {
    title: String(raw['title'] ?? pageTitle),
    description: String(raw['description'] ?? ''),
    extract: String(raw['extract'] ?? ''),
    imageUrl: (raw['thumbnail'] as { source?: string } | undefined)?.source ?? null,
    url: urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${pageTitle}`,
  };
};

export interface AuthorWork {
  key: string;
  title: string;
  coverUrl: string;
  url: string;
}

/** Book languages (Open Library's ISO 639-2 codes) when Settings → Language has none. */
export const DEFAULT_BOOK_LANGUAGES = ['eng', 'swe'];

/** The codes in the settings field: three-letter words, e.g. "eng, swe ger". */
export const parseLanguageCodes = (text: string) => [
  ...new Set(
    text
      .toLowerCase()
      .split(/[\s,;]+/)
      .filter((w) => /^[a-z]{3}$/.test(w)),
  ),
];

/** Languages written in the Latin alphabet; when all chosen are, other scripts are dropped. */
const LATIN_LANGS = new Set(
  'eng swe nor nob nno dan fin ice ger fre spa ita por dut pol cze slo hun rum hrv slv est lav lit tur cat glg baq wel gle lat ind vie'.split(
    ' ',
  ),
);
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u;
/** Title key that keeps letters of every script (words() keeps only a–z). */
const workKey = (title: string) =>
  mainTitle(title)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const COLLECTION =
  /\b(collection|box ?set|boxed set|books? set|\d+ books|omnibus|bundle|trilogy set)\b/i;

/**
 * The author's main works in the reader's book languages, with a cover, most editions first (Open
 * Library search by author key), without translations, box sets or the book
 * being shown. One stored call per author.
 */
export const fetchAuthorWorks = async (
  appService: AppService,
  http: Http,
  authorKey: string,
  currentTitle: string,
  languages: string[] = DEFAULT_BOOK_LANGUAGES,
  limit = 12,
): Promise<AuthorWork[]> => {
  const langs = languages.length ? languages : DEFAULT_BOOK_LANGUAGES;
  const latinOnly = langs.every((l) => LATIN_LANGS.has(l));
  const params = new URLSearchParams({
    q: `author_key:${authorKey} AND (${langs.map((l) => `language:${l}`).join(' OR ')})`,
    sort: 'editions',
    limit: '30',
    fields: 'key,title,cover_i,first_publish_year',
  });
  const raw = await cachedCall(
    appService,
    'openlibrary:author-works',
    `${authorKey}|${langs.join(',')}`,
    () => getJson(http, `https://openlibrary.org/search.json?${params.toString()}`),
  );
  const current = workKey(currentTitle);
  const seen = new Set<string>();
  return ((raw?.['docs'] as Array<{ key?: string; title?: string; cover_i?: number }>) ?? [])
    .filter((d) => {
      const t = workKey(d.title ?? '');
      if (
        !d.cover_i ||
        !t ||
        t === current ||
        seen.has(t) ||
        COLLECTION.test(d.title ?? '') ||
        (latinOnly && !LATIN.test(d.title ?? ''))
      )
        return false;
      seen.add(t);
      return true;
    })
    .slice(0, limit)
    .map((d) => ({
      key: d.key ?? '',
      title: d.title ?? '',
      coverUrl: `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`,
      url: `https://openlibrary.org${d.key ?? ''}`,
    }));
};

export interface OpenLibraryWork {
  description: string;
  subjects: string[];
}

/** The work record: the publisher's or editors' description and subject headings. */
export const fetchOpenLibraryWork = async (
  appService: AppService,
  http: Http,
  workKey: string,
): Promise<OpenLibraryWork | null> => {
  const raw = await cachedCall(appService, 'openlibrary:work', workKey, () =>
    getJson(http, `https://openlibrary.org${workKey}.json`),
  );
  if (!raw) return null;
  const d = raw['description'];
  return {
    description: (typeof d === 'string'
      ? d
      : String((d as { value?: string })?.value ?? '')
    ).trim(),
    subjects: ((raw['subjects'] as string[] | undefined) ?? [])
      .filter((s) => !s.includes(':'))
      .slice(0, 12),
  };
};

/** What the catalogue says about a book, for the AI texts (see BookMaterial.found). */
export interface CatalogueRecord {
  title: string;
  authors: string[];
  year: string;
  publisher: string;
  pages: number | null;
  description: string;
  subjects: string[];
  /** Lead section of the book's Wikipedia article, when there is one. */
  wikipedia: string;
  /** The article's Reception (or Critical reception) section: critics' views. */
  reception: { text: string; url: string } | null;
}

const RECEPTION = /reception|critical|reviews|response/i;

/**
 * The Reception section of a Wikipedia article as plain text, or null when it
 * has none. Two stored calls: the article's sections, then that one section.
 */
export const fetchWikipediaReception = async (
  appService: AppService,
  http: Http,
  title: string,
): Promise<{ text: string; url: string } | null> => {
  const api = (params: string) =>
    `https://en.wikipedia.org/w/api.php?action=parse&format=json&redirects=1&page=${encodeURIComponent(title)}&${params}`;
  const sections = (await cachedCall(appService, 'wikipedia:sections', title, () =>
    getJson(http, api('prop=sections')),
  )) as { parse?: { sections?: { index: string; line: string; toclevel: number }[] } } | null;
  const section = sections?.parse?.sections?.find(
    (s) => s.toclevel === 1 && RECEPTION.test(s.line),
  );
  if (!section) return null;
  const parsed = (await cachedCall(
    appService,
    'wikipedia:section',
    `${title}#${section.index}`,
    () => getJson(http, api(`prop=text&section=${section.index}`)),
  )) as { parse?: { text?: { '*'?: string } } } | null;
  const html = parsed?.parse?.text?.['*'] ?? '';
  const text = html
    .replace(/<sup[^>]*>.*?<\/sup>/gs, '')
    .replace(/<style[^>]*>.*?<\/style>/gs, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#\d+;|&[a-z]+;/g, ' ')
    .replace(/\[edit\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 80) return null;
  return {
    text: text.slice(0, 3000),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}#${encodeURIComponent(section.line.replace(/ /g, '_'))}`,
  };
};

/**
 * Identify the book on Open Library (work record included) and look for its
 * Wikipedia article. Null when neither knows it.
 */
export const gatherCatalogueRecord = async (
  appService: AppService,
  http: Http,
  book: Book,
): Promise<CatalogueRecord | null> => {
  // Without an author a title match is a guess (two books called "The Sea of
  // Tranquility"); it is only offered as a suggestion, never written about.
  if (!hasKnownAuthor(book)) return null;
  const found = await findBookOnOpenLibrary(appService, http, book);
  const work = found?.key ? await fetchOpenLibraryWork(appService, http, found.key) : null;
  const decoded = decodeFileTitle(book.title);
  const title = found?.title || decoded?.title || formatTitle(book.title);
  const author = found?.authors[0] || book.author || decoded?.author || '';
  const wiki = await findBookOnWikipedia(appService, http, title, author).catch(() => null);
  if (!found && !wiki) return null;
  return {
    title: found ? (found.subtitle ? `${found.title}: ${found.subtitle}` : found.title) : title,
    authors: found?.authors ?? (author ? [author] : []),
    year: found?.year ?? '',
    publisher: found?.publisher ?? '',
    pages: found?.pages ?? null,
    description: work?.description ?? '',
    subjects: work?.subjects ?? [],
    wikipedia: wiki?.extract ?? '',
    reception: wiki
      ? await fetchWikipediaReception(appService, http, wiki.title).catch(() => null)
      : null,
  };
};

const BOOK_WORDS =
  /\b(novel|book|collection|anthology|memoir|essays?|non-?fiction|treatise|stories|novella|poems)\b/i;

/**
 * The Wikipedia article about this book, if one exists: a search on title +
 * author, then the first hit sharing the title's words whose summary names
 * the author's surname (or, with no known author, is clearly about a book).
 */
export const findBookOnWikipedia = async (
  appService: AppService,
  http: Http,
  title: string,
  author: string,
): Promise<WikiSummary | null> => {
  const q = `${mainTitle(title)} ${author}`.trim();
  const params = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: q,
    srlimit: '5',
    format: 'json',
    origin: '*',
  });
  const res = await cachedCall(appService, 'wikipedia:search', q, () =>
    getJson(http, `https://en.wikipedia.org/w/api.php?${params.toString()}`),
  );
  const hits = (
    (res?.['query'] as { search?: Array<{ title?: string }> } | undefined)?.search ?? []
  )
    .map((h) => h.title ?? '')
    .filter(Boolean);
  const want = words(mainTitle(title));
  const surname = words(author).pop();
  for (const hit of hits) {
    const got = new Set(words(hit));
    if (want.filter((w) => got.has(w)).length < Math.min(want.length, 2)) continue;
    const summary = await fetchWikipediaSummary(appService, http, hit);
    if (!summary) continue;
    const ok = surname
      ? words(summary.extract).includes(surname)
      : BOOK_WORDS.test(summary.extract);
    if (ok) return summary;
  }
  return null;
};

/** The English Wikipedia article title for a Wikidata item (exact, no name guessing). */
export const wikipediaTitleFromWikidata = async (
  appService: AppService,
  http: Http,
  wikidataId: string,
): Promise<string | null> => {
  const params = new URLSearchParams({
    action: 'wbgetentities',
    ids: wikidataId,
    props: 'sitelinks',
    sitefilter: 'enwiki',
    format: 'json',
    origin: '*',
  });
  const raw = await cachedCall(appService, 'wikidata:enwiki', wikidataId, () =>
    getJson(http, `https://www.wikidata.org/w/api.php?${params.toString()}`),
  );
  const entity = (
    raw?.['entities'] as Record<string, { sitelinks?: { enwiki?: { title?: string } } }>
  )?.[wikidataId];
  const title = entity?.sitelinks?.enwiki?.title;
  return title ? title.replace(/ /g, '_') : null;
};

/** Professions of people who write or make the books in a library (no musicians, athletes, actors). */
const BOOK_PROFESSION =
  /\b(writers?|authors?|novelists?|poets?|essayists?|journalists?|columnists?|editors?|publishers?|illustrators?|cartoonists?|artists?|painters?|designers?|architects?|art teachers?|teachers?|professors?|lecturers?|academics?|researchers?|scientists?|biologists?|biochemists?|chemists?|physicists?|economists?|historians?|philosophers?|psychologists?|psychiatrists?|sociologists?|anthropologists?|mathematicians?|engineers?|programmers?|investors?|entrepreneurs?|physicians?|monks?|nuns?|priests?|activists?|diplomats?|politicians?)\b/i;
const NOT_AN_AUTHOR =
  /\b(guitarist|bassist|drummer|pianist|violinist|cellist|singer|rapper|musician|band|footballer|athlete|actor|actress|wrestler|boxer|racing driver|cricketer|basketball|baseball)\b/i;

/**
 * A Wikipedia page found by the author's name alone is accepted only when it
 * fits: it mentions one of the author's books, or it describes someone who
 * writes or makes books (not a namesake guitarist).
 */
export const isAboutAPerson = (
  s: Pick<WikiSummary, 'description' | 'extract'>,
  bookTitles: string[],
) => {
  if (/disambiguation|same term|list of/i.test(s.description)) return false;
  const text = s.extract.toLowerCase();
  const mentionsABook = bookTitles.some((t) => {
    const main = mainTitle(t).trim().toLowerCase();
    return main.length >= 6 && text.includes(main);
  });
  if (mentionsABook) return true;
  return BOOK_PROFESSION.test(s.description) && !NOT_AN_AUTHOR.test(s.description);
};
