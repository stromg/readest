import { useEffect, useRef, useState } from 'react';
import { Book } from '@/types/book';
import { useEnv } from '@/context/EnvContext';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import { useSettingsStore } from '@/store/settingsStore';
import {
  BookText,
  UNKNOWN_AUTHOR,
  loadAuthorBio,
  saveText,
  writeAuthorBio,
} from '@/services/enrichment/texts';
import {
  AuthorProfile,
  AuthorWork,
  fetchAuthorWorks,
  OpenLibraryBook,
  WikiSummary,
  decodeFileTitle,
  fetchAuthorProfile,
  fetchWikipediaSummary,
  findBookOnOpenLibrary,
  hasKnownAuthor,
  isAboutAPerson,
  wikipediaTitleFromWikidata,
  rejectOpenLibraryMatch,
  fetchOpenLibraryWork,
} from '@/services/enrichment/openlibrary';

/**
 * Open Library's record for the book and a profile of its first author
 * (Open Library bio, else Wikipedia's summary). Free sources; every response
 * is stored, so this asks the network once per book and author.
 */
export const useOpenSources = (book: Book) => {
  const { appService } = useEnv();
  const [olBook, setOlBook] = useState<OpenLibraryBook | null>(null);
  const [author, setAuthor] = useState<AuthorProfile | null>(null);
  const [wiki, setWiki] = useState<WikiSummary | null>(null);
  const [works, setWorks] = useState<AuthorWork[]>([]);
  const [shortBio, setShortBio] = useState<BookText | null>(null);
  // Open Library's description of the work, for books whose file has none.
  const [workDescription, setWorkDescription] = useState('');
  const ai = useSettingsStore((s) => s.settings.aiSettings);
  const languages = useSettingsStore((s) => s.settings.bookLanguages);
  // The bio's sources as last gathered, so "Rewrite bio" writes from the current ones.
  const sourceRef = useRef('');
  const titlesRef = useRef<string[]>([]);

  useEffect(() => {
    if (!appService) return;
    let cancelled = false;
    const http = getAIFetch();
    (async () => {
      try {
        const found = await findBookOnOpenLibrary(appService, http, book);
        if (cancelled) return;
        setOlBook(found);
        if (found?.key && hasKnownAuthor(book)) {
          fetchOpenLibraryWork(appService, http, found.key)
            .then((work) => !cancelled && setWorkDescription(work?.description ?? ''))
            .catch(() => {});
        }
        // Without a known author the match is only a suggestion: no author section.
        const key = hasKnownAuthor(book) ? found?.authorKeys[0] : undefined;
        if (!key) return;
        const profile = await fetchAuthorProfile(appService, http, key);
        if (cancelled || !profile) return;
        setAuthor(profile);
        const authorWorks = await fetchAuthorWorks(
          appService,
          http,
          key,
          found?.title ?? book.title,
          languages,
        ).catch((e) => {
          console.warn('[open sources] works failed', e);
          return [];
        });
        if (cancelled) return;
        setWorks(authorWorks);
        // The author's own books are the context that tells them from a namesake.
        const bookTitles = [book.title, found?.title ?? '', ...authorWorks.map((w) => w.title)];
        // For a bio from general knowledge only the book in hand identifies the
        // author: Open Library sometimes merges namesakes' works into one record.
        const inHand = found
          ? `${found.subtitle ? `${found.title}: ${found.subtitle}` : found.title}${
              found.year ? ` (${found.year}${found.publisher ? `, ${found.publisher}` : ''})` : ''
            }`
          : book.title;
        titlesRef.current = [inHand];
        let summary: WikiSummary | null = null;
        if (!profile.bio || !profile.photoUrl) {
          // The exact article (linked from Open Library, or via its Wikidata id)
          // is trusted; a page found by name alone must fit the author's books.
          const exact =
            profile.wikipediaTitle ??
            (profile.wikidataId
              ? await wikipediaTitleFromWikidata(appService, http, profile.wikidataId).catch(
                  () => null,
                )
              : null);
          const s = await fetchWikipediaSummary(
            appService,
            http,
            exact ?? profile.name.replace(/ /g, '_'),
          );
          if (s && (exact || isAboutAPerson(s, bookTitles))) summary = s;
          if (!cancelled) setWiki(summary);
        }
        // One short AI bio per author, shared by all their books.
        const stored = await loadAuthorBio(appService, key);
        if (cancelled) return;
        const source = [profile.bio, summary?.extract].filter(Boolean).join('\n\n');
        sourceRef.current = source;
        if (stored) return setShortBio(stored.text === UNKNOWN_AUTHOR ? null : stored);
        if (ai?.enabled) {
          const written = await writeAuthorBio(
            appService,
            ai,
            key,
            profile.name,
            source,
            titlesRef.current,
          );
          if (!cancelled) setShortBio(written);
        }
      } catch (e) {
        console.warn('[open sources] lookup failed', e);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService, book.hash, book.title, book.author, languages]);

  // Offer Open Library's title/author when ours is a file name or the author is missing.
  const messy = !!decodeFileTitle(book.title) || !book.author?.trim();
  const suggestion = messy && olBook && (olBook.title || olBook.authors.length) ? olBook : null;

  /** Write the author's short bio again from the current sources (e.g. after a wrong Wikipedia match). */
  const rewriteBio = async () => {
    if (!appService || !author || !ai?.enabled) return;
    const source = sourceRef.current;
    if (source.trim() || titlesRef.current.some(Boolean)) {
      setShortBio(
        await writeAuthorBio(appService, ai, author.key, author.name, source, titlesRef.current),
      );
    } else {
      // No source left: clear the stored bio (empty texts count as missing).
      await saveText(appService, {
        bookHash: `author:${author.key}`,
        kind: 'author',
        text: '',
        model: null,
        edited: false,
        updatedAt: Date.now(),
      });
      setShortBio(null);
    }
  };

  /** "Not this book": remembered, so the match is never offered or used again. */
  const reject = async () => {
    if (!appService || !olBook) return;
    await rejectOpenLibraryMatch(appService, book.hash, olBook.key);
    setOlBook(null);
    setAuthor(null);
    setWorks([]);
    setShortBio(null);
    setWiki(null);
    setWorkDescription('');
  };

  return {
    olBook,
    author,
    wiki,
    works,
    shortBio,
    workDescription,
    suggestion,
    reject,
    rewriteBio,
    canRewrite: !!ai?.enabled,
  };
};
