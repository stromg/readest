import React, { Dispatch, SetStateAction, useEffect, useMemo, useState } from 'react';
import { MdArrowBack, MdOutlineMenuBook, MdOpenInNew } from 'react-icons/md';

import { Book } from '@/types/book';
import { BookMetadata } from '@/libs/document';
import { useEnv } from '@/context/EnvContext';
import { useLibraryStore } from '@/store/libraryStore';
import { useTranslation } from '@/hooks/useTranslation';
import { openExternalUrl } from '@/utils/open';
import { sanitizeHtml } from '@/utils/sanitize';
import { getBookGoodreadsQuery, getGoodreadsSearchUrl } from '@/utils/goodreads';
import { formatAuthors, formatPublisher, formatTitle, getContributorNames } from '@/utils/book';
import BookCover from '@/components/BookCover';
import { useSettingsStore } from '@/store/settingsStore';
import {
  HardcoverClient,
  HardcoverSyncMapStore,
  createHardcoverTokenStore,
  isHardcoverConnected,
} from '@/services/hardcover';
import { BookRating, fetchRating, loadRating } from '@/services/enrichment/ratings';
import { useOpenBook } from '../hooks/useOpenBook';

interface BookPageProps {
  book: Book;
  onClose: () => void;
  setLoading: Dispatch<SetStateAction<boolean>>;
  handleBookDownload: (
    book: Book,
    options?: { redownload?: boolean; queued?: boolean },
  ) => Promise<boolean>;
}

const progressPercent = (book: Book) => {
  if (!book.progress || !book.progress[1]) return 0;
  return Math.min(100, Math.round((book.progress[0] / book.progress[1]) * 100));
};

const Section: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <section className='border-base-300 border-t py-4'>
    <h3 className='text-neutral-content mb-2 text-xs'>{label}</h3>
    {children}
  </section>
);

const Placeholder: React.FC<{ text: string }> = ({ text }) => (
  <p className='text-neutral-content text-sm italic'>{text}</p>
);

/**
 * Compiled "book page" shown between the library grid and the reader: what
 * the book is, its context, and how it relates to the rest of the shelf.
 * Reading is one click away via "Continue reading".
 */
const BookPage: React.FC<BookPageProps> = ({ book, onClose, setLoading, handleBookDownload }) => {
  const _ = useTranslation();
  const { appService, envConfig } = useEnv();
  const { settings } = useSettingsStore();
  const { library } = useLibraryStore();
  const { openBook } = useOpenBook({ setLoading, handleBookDownload });
  const [metadata, setMetadata] = useState<BookMetadata | null>(book.metadata || null);

  useEffect(() => {
    if (book.metadata || !appService) return;
    let cancelled = false;
    appService
      .fetchBookDetails(book)
      .then((details) => !cancelled && setMetadata(details))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [appService, book]);

  // undefined = not loaded yet, null = never fetched
  const [rating, setRating] = useState<BookRating | null | undefined>(undefined);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const hardcoverReady = isHardcoverConnected(settings.hardcover);

  useEffect(() => {
    if (!appService) return;
    let cancelled = false;
    loadRating(appService, book.hash)
      .then((r) => !cancelled && setRating(r))
      .catch((e) => {
        console.warn('[ratings] could not read the rating cache', e);
        if (!cancelled) setRating(null);
      });
    return () => {
      cancelled = true;
    };
  }, [appService, book.hash]);

  const refreshRating = async () => {
    if (!appService || !isHardcoverConnected(settings.hardcover)) return;
    setRatingBusy(true);
    setRatingError('');
    try {
      const client = new HardcoverClient(
        settings.hardcover,
        new HardcoverSyncMapStore(appService),
        createHardcoverTokenStore(envConfig),
      );
      setRating(await fetchRating(appService, client, book, !!rating));
    } catch (e) {
      setRatingError(e instanceof Error ? e.message : String(e));
    } finally {
      setRatingBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const subjects = getContributorNames(metadata?.subject);
  const percent = progressPercent(book);
  const year = metadata?.published?.match(/\d{1,4}/)?.[0];
  const published = year ? String(Number(year)) : '';
  const publisher = metadata?.publisher ? formatPublisher(metadata.publisher) : '';

  // Shelf relations from local data only: same author, or shared subjects.
  const related = useMemo(() => {
    const subjectSet = new Set(subjects.map((s) => s.toLowerCase()));
    return library
      .filter((b) => b.hash !== book.hash && !b.deletedAt)
      .map((b) => {
        const sameAuthor = !!book.author && b.author === book.author;
        const shared = getContributorNames(b.metadata?.subject).filter((s) =>
          subjectSet.has(s.toLowerCase()),
        );
        return { book: b, sameAuthor, shared };
      })
      .filter((r) => r.sameAuthor || r.shared.length > 0)
      .sort(
        (a, b) => Number(b.sameAuthor) - Number(a.sameAuthor) || b.shared.length - a.shared.length,
      )
      .slice(0, 5);
  }, [library, book, subjects]);

  const title = formatTitle(book.title).replace(/ /g, ' ') || _('Untitled');
  const author = formatAuthors(book.author, book.primaryLanguage) || _('Unknown');

  return (
    <div className='bg-base-100 fixed inset-0 z-40 overflow-y-auto pt-[env(safe-area-inset-top)]'>
      <div className='mx-auto max-w-3xl px-6 pb-16 pt-12'>
        <button
          type='button'
          onClick={onClose}
          className='btn btn-ghost btn-sm mb-6 gap-1 px-2'
          aria-label={_('Back to library')}
        >
          <MdArrowBack /> {_('Library')}
        </button>

        <div className='flex gap-6 pb-6'>
          <div className='aspect-[28/41] w-36 flex-none shadow-lg'>
            <BookCover mode='list' book={book} />
          </div>
          <div className='flex min-w-0 flex-1 flex-col'>
            <h1 className='text-base-content text-2xl font-semibold leading-tight'>{title}</h1>
            {metadata?.subtitle && (
              <p className='text-base-content/80 mt-1 text-sm'>{metadata.subtitle}</p>
            )}
            <p className='text-neutral-content mt-1 text-sm'>
              {[author, published, publisher].filter(Boolean).join(' · ')}
            </p>
            <div className='text-neutral-content mt-3 flex flex-wrap gap-4 text-xs'>
              <span>{book.format}</span>
              {percent > 0 && <span>{_('{{percent}}% read', { percent })}</span>}
              {book.readingStatus && book.readingStatus !== 'unread' && (
                <span className='capitalize'>{book.readingStatus}</span>
              )}
            </div>
            {percent > 0 && (
              <div className='bg-base-300 mt-3 h-1 w-full rounded'>
                <div className='bg-primary h-1 rounded' style={{ width: `${percent}%` }} />
              </div>
            )}
            <div className='mt-auto flex flex-wrap gap-2 pt-4'>
              <button
                type='button'
                className='btn btn-primary btn-sm gap-2'
                onClick={() => openBook(book)}
              >
                <MdOutlineMenuBook />
                {percent > 0 ? _('Continue reading') : _('Start reading')}
              </button>
              <button
                type='button'
                className='btn btn-ghost btn-sm gap-1'
                onClick={() => openExternalUrl(getGoodreadsSearchUrl(getBookGoodreadsQuery(book)))}
              >
                Goodreads <MdOpenInNew />
              </button>
            </div>
          </div>
        </div>

        <Section label={_('What it is')}>
          {metadata?.description ? (
            <div
              className='prose prose-sm text-base-content max-w-none'
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(metadata.description) }}
            />
          ) : (
            <Placeholder text={_('No description in the file. The librarian will write one.')} />
          )}
          {subjects.length > 0 && (
            <div className='mt-3 flex flex-wrap gap-2'>
              {subjects.slice(0, 8).map((s) => (
                <span key={s} className='badge badge-outline h-auto px-2 py-1 text-xs'>
                  {s}
                </span>
              ))}
            </div>
          )}
        </Section>

        <Section label={_('Why it matters')}>
          <Placeholder text={_('Context and era: coming with the librarian.')} />
        </Section>

        <Section label={_('What people say')}>
          {rating?.rating != null ? (
            <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1'>
              <span className='text-base-content text-2xl font-semibold'>
                ★ {rating.rating.toFixed(1)}
              </span>
              <span className='text-neutral-content text-sm'>
                {_('{{count}} ratings · {{readers}} readers on Hardcover', {
                  count: rating.ratingsCount,
                  readers: rating.usersCount,
                })}
                {rating.ratingsCount < 20 && ` · ${_('few ratings, treat with care')}`}
              </span>
            </div>
          ) : rating ? (
            <Placeholder text={_('Not rated on Hardcover yet.')} />
          ) : hardcoverReady ? (
            <Placeholder text={_('No rating fetched yet.')} />
          ) : (
            <Placeholder text={_('Connect Hardcover in Settings → Integrations to see ratings.')} />
          )}
          {hardcoverReady && (
            <div className='mt-2 flex gap-2'>
              <button
                type='button'
                className='btn btn-ghost btn-xs'
                disabled={ratingBusy}
                onClick={refreshRating}
              >
                {ratingBusy ? _('Fetching…') : rating ? _('Refresh rating') : _('Get rating')}
              </button>
              {rating?.url && (
                <button
                  type='button'
                  className='btn btn-ghost btn-xs gap-1'
                  onClick={() => openExternalUrl(rating.url!)}
                >
                  Hardcover <MdOpenInNew />
                </button>
              )}
            </div>
          )}
          {ratingError && <p className='text-error mt-1 text-xs'>{ratingError}</p>}
        </Section>

        <Section label={_('On reading lists')}>
          <Placeholder text={_('Reading lists you follow: coming.')} />
        </Section>

        <Section label={_('On your shelf')}>
          {related.length > 0 ? (
            <ul className='flex flex-col gap-3'>
              {related.map(({ book: b, sameAuthor, shared }) => (
                <li key={b.hash}>
                  <button
                    type='button'
                    className='hover:bg-base-200 flex w-full items-center gap-3 rounded p-1 text-start'
                    onClick={() => openBook(b)}
                  >
                    <div className='aspect-[28/41] w-9 flex-none'>
                      <BookCover mode='list' book={b} />
                    </div>
                    <div className='min-w-0'>
                      <p className='text-base-content truncate text-sm font-medium'>
                        {formatTitle(b.title)}
                      </p>
                      <p className='text-neutral-content truncate text-xs'>
                        {sameAuthor ? _('Same author') : shared.slice(0, 3).join(', ')}
                        {progressPercent(b) > 0 && ` · ${progressPercent(b)}%`}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Placeholder text={_('Nothing linked yet. The shelf view will find connections.')} />
          )}
        </Section>

        <Section label={_('Read next')}>
          <Placeholder text={_('Verified suggestions: coming with the librarian.')} />
        </Section>
      </div>
    </div>
  );
};

export default BookPage;
