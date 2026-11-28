import React, { Dispatch, SetStateAction, useEffect, useMemo, useState } from 'react';
import { MdArrowBack, MdOpenInNew, MdOutlineMenuBook } from 'react-icons/md';

import { Book } from '@/types/book';
import { BookMetadata } from '@/libs/document';
import { useEnv } from '@/context/EnvContext';
import { useLibraryStore } from '@/store/libraryStore';
import { useTranslation } from '@/hooks/useTranslation';
import { openExternalUrl } from '@/utils/open';
import { sanitizeHtml } from '@/utils/sanitize';
import { formatAuthors, formatPublisher, formatTitle, getContributorNames } from '@/utils/book';
import BookCover from '@/components/BookCover';
import { pickQuotes } from '@/services/enrichment/texts';
import { findEditions } from '@/services/enrichment/editions';
import { useOpenBook } from '../hooks/useOpenBook';
import { Clamp, Pill, Placeholder, Section } from './bookpage/shared';
import { useBookEnrichment } from './bookpage/useBookEnrichment';
import RatingsRow, { BigRating } from './bookpage/RatingsRow';
import Stars from './bookpage/Stars';
import TextBlock from './bookpage/TextBlock';
import ElsewhereLinks from './bookpage/ElsewhereLinks';
import AuthorSection from './bookpage/AuthorSection';
import { useOpenSources } from './bookpage/useOpenSources';
import { useAuthorPage } from './bookpage/useAuthorPage';
import AuthorPageEditor from './bookpage/AuthorPageEditor';
import type { AuthorPage } from '@/services/enrichment/authorPages';
import { saveBookEdit } from '@/services/enrichment/bookEdit';
import { useAuth } from '@/context/AuthContext';
import BookPageEditor from './bookpage/BookPageEditor';

interface BookPageProps {
  book: Book;
  onClose: () => void;
  setLoading: Dispatch<SetStateAction<boolean>>;
  handleBookDownload: (
    book: Book,
    options?: { redownload?: boolean; queued?: boolean },
  ) => Promise<boolean>;
  /** Remove from the library; an in-place file is moved to `_deleted` beside it. */
  onDelete?: (book: Book) => Promise<void>;
  /** Open Readest's metadata editor (cover, title, author...). */
  onEditDetails?: (book: Book) => void;
}

const progressPercent = (book: Book) => {
  if (!book.progress || !book.progress[1]) return 0;
  return Math.min(100, Math.round((book.progress[0] / book.progress[1]) * 100));
};

/**
 * Compiled "book page" shown between the library grid and the reader: what
 * the book is, its context, and how it relates to the rest of the shelf.
 * Reading is one click away via "Continue reading".
 */
const BookPage: React.FC<BookPageProps> = ({
  book,
  onClose,
  setLoading,
  handleBookDownload,
  onDelete,
  onEditDetails,
}) => {
  const _ = useTranslation();
  const { appService, envConfig } = useEnv();
  const { library, updateBook } = useLibraryStore();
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

  const enrich = useBookEnrichment(book);
  const { user } = useAuth();
  const [editingBook, setEditingBook] = useState(false);
  const open = useOpenSources(book);
  const authorPage = useAuthorPage(book.author ?? '');
  const [editingAuthor, setEditingAuthor] = useState<AuthorPage | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The same book in other formats; the best one (EPUB first) is selected by default.
  const editions = useMemo(() => findEditions(book, library), [book, library]);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const selected = editions.find((e) => e.hash === selectedHash) ?? editions[0] ?? book;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const subjects = getContributorNames(metadata?.subject);
  const percent = progressPercent(selected);
  const year = metadata?.published?.match(/\d{1,4}/)?.[0];
  const published = year ? String(Number(year)) : '';
  const publisher = metadata?.publisher ? formatPublisher(metadata.publisher) : '';

  // Shelf relations from local data only: same author, shared category tags
  // (from "Sort library into categories"), or shared subjects.
  const related = useMemo(() => {
    const subjectSet = new Set(subjects.map((s) => s.toLowerCase()));
    const tagSet = new Set(book.tags ?? []);
    return library
      .filter((b) => !b.deletedAt && !editions.some((e) => e.hash === b.hash))
      .map((b) => {
        const sameAuthor = !!book.author && b.author === book.author;
        const shared = [
          ...(b.tags ?? []).filter((t) => tagSet.has(t)),
          ...getContributorNames(b.metadata?.subject).filter((s) =>
            subjectSet.has(s.toLowerCase()),
          ),
        ];
        return { book: b, sameAuthor, shared };
      })
      .filter((r) => r.sameAuthor || r.shared.length > 0)
      .sort(
        (a, b) => Number(b.sameAuthor) - Number(a.sameAuthor) || b.shared.length - a.shared.length,
      )
      .slice(0, 8);
  }, [library, book, subjects, editions]);

  const title = formatTitle(book.title).replace(/\u00a0/g, ' ') || _('Untitled');
  const author = formatAuthors(book.author, book.primaryLanguage) || _('Unknown');
  const material = {
    title,
    author: formatAuthors(book.author, book.primaryLanguage),
    year: published,
    publisher,
    subjects,
    fileDescription: metadata?.description,
  };
  const { details, texts, busy } = enrich;
  const quotes = pickQuotes(details);
  const genres = [...new Set([...(details?.genres ?? []), ...subjects])].slice(0, 8);
  const moods = details?.moods.slice(0, 5) ?? [];

  return (
    <div className='bg-base-100 fixed inset-0 z-40 overflow-y-auto pt-[env(safe-area-inset-top)]'>
      <div className='mx-auto max-w-5xl px-6 pb-16 pt-8'>
        <button
          type='button'
          onClick={onClose}
          className='btn btn-ghost btn-sm mb-6 gap-1 px-2'
          aria-label={_('Back to library')}
        >
          <MdArrowBack /> {_('Library')}
        </button>

        <div className='flex flex-col gap-8 sm:flex-row'>
          {/* Left column: the cover, and reading under it */}
          <div className='flex w-full flex-none flex-col items-center gap-3 sm:w-56'>
            <div className='aspect-[28/41] w-44 rounded-md shadow-xl sm:w-56'>
              <BookCover mode='list' book={book} />
            </div>
            <div className='-mt-1 flex gap-1'>
              <button
                type='button'
                className='btn btn-ghost btn-xs'
                onClick={() => setEditingBook(true)}
              >
                {_('Edit book page')}
              </button>
              {onEditDetails && (
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  title={_("Readest's metadata editor, with cover search")}
                  onClick={() => onEditDetails(book)}
                >
                  {_('Find cover')}
                </button>
              )}
            </div>
            {editions.length > 1 && (
              <div
                className='flex flex-wrap justify-center gap-2'
                role='radiogroup'
                aria-label={_('Format')}
              >
                {editions.map((e, i) => {
                  const fmt = String(e.format).toUpperCase();
                  const n = editions
                    .slice(0, i)
                    .filter((x) => String(x.format).toUpperCase() === fmt).length;
                  const on = e.hash === selected.hash;
                  return (
                    <button
                      key={e.hash}
                      type='button'
                      role='radio'
                      aria-checked={on}
                      title={e.title}
                      onClick={() => {
                        setSelectedHash(e.hash);
                        setConfirmDelete(false);
                      }}
                      className={
                        on
                          ? 'eink-bordered rounded-full bg-base-content px-3 py-1 text-xs font-semibold text-base-100'
                          : 'eink-bordered rounded-full bg-base-200 px-3 py-1 text-xs font-medium text-base-content'
                      }
                    >
                      {n > 0 ? `${fmt} ${n + 1}` : fmt}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type='button'
              className='btn btn-primary w-full gap-2 rounded-full'
              onClick={() => openBook(selected)}
            >
              <MdOutlineMenuBook />
              {percent > 0 ? _('Continue reading') : _('Start reading')}
            </button>
            {percent > 0 && (
              <div className='w-full'>
                <div className='bg-base-300 h-1.5 w-full rounded-full'>
                  <div className='bg-primary h-1.5 rounded-full' style={{ width: `${percent}%` }} />
                </div>
                <p className='text-neutral-content mt-1 text-center text-xs'>
                  {_('{{percent}}% read', { percent })}
                </p>
              </div>
            )}
            <p className='text-neutral-content text-xs'>
              {[
                editions.length > 1 ? '' : selected.format,
                selected.readingStatus && selected.readingStatus !== 'unread'
                  ? selected.readingStatus
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {onDelete &&
              (confirmDelete ? (
                <div className='flex flex-col items-center gap-1 text-center text-xs'>
                  <span className='text-neutral-content'>
                    {_('Remove the {{format}} file from the library and move it to _deleted?', {
                      format: selected.format,
                    })}
                  </span>
                  <div className='flex gap-2'>
                    <button
                      type='button'
                      className='btn btn-error btn-xs'
                      onClick={() => void onDelete(selected)}
                    >
                      {_('Delete')}
                    </button>
                    <button
                      type='button'
                      className='btn btn-ghost btn-xs'
                      onClick={() => setConfirmDelete(false)}
                    >
                      {_('Cancel')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type='button'
                  className='btn btn-ghost btn-xs text-neutral-content'
                  onClick={() => setConfirmDelete(true)}
                >
                  {_('Delete book')}
                </button>
              ))}
          </div>

          {/* Right column: title, the big rating, then what the book is */}
          <div className='min-w-0 flex-1'>
            <h1 className='text-base-content font-serif text-4xl font-semibold leading-tight'>
              {title}
            </h1>
            {metadata?.subtitle && (
              <p className='text-base-content/80 mt-1 font-serif text-xl'>{metadata.subtitle}</p>
            )}
            <p className='text-base-content mt-2 font-serif text-xl'>{author}</p>
            <BigRating rating={enrich.rating} manual={enrich.manual} />
            <RatingsRow
              rating={enrich.rating}
              manual={enrich.manual}
              hardcoverReady={enrich.hardcoverReady}
              busy={busy === 'hardcover'}
              onFetch={enrich.fetchHardcover}
              onSave={enrich.setManualRating}
              onRemove={enrich.removeManualRating}
            />
            {enrich.error && <p className='text-error pt-2 text-xs'>{enrich.error}</p>}

            {open.suggestion && !dismissed && (
              <div className='eink-bordered bg-base-200 mt-4 rounded-xl p-4 text-sm'>
                <p className='text-neutral-content text-xs'>
                  {_('Open Library knows this book as')}
                </p>
                <p className='text-base-content mt-1 font-serif text-lg'>
                  {open.suggestion.title}
                  {open.suggestion.subtitle && `: ${open.suggestion.subtitle}`}
                </p>
                <p className='text-neutral-content'>
                  {[
                    open.suggestion.authors.join(', '),
                    open.suggestion.year,
                    open.suggestion.publisher,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <div className='mt-3 flex gap-2'>
                  <button
                    type='button'
                    className='btn btn-contrast btn-sm'
                    onClick={() => {
                      const s = open.suggestion!;
                      const now = Date.now();
                      void updateBook(envConfig, {
                        ...book,
                        title: s.subtitle ? `${s.title}: ${s.subtitle}` : s.title || book.title,
                        author: s.authors.join(', ') || book.author,
                        updatedAt: now,
                        metadataUpdatedAt: now,
                      });
                      setDismissed(true);
                    }}
                  >
                    {_('Use these details')}
                  </button>
                  <button
                    type='button'
                    className='btn btn-ghost btn-sm'
                    onClick={() => {
                      setDismissed(true);
                      void open.reject();
                    }}
                  >
                    {_('Not this book')}
                  </button>
                </div>
              </div>
            )}

            <div className='mt-6'>
              <Clamp maxPx={170}>
                <TextBlock
                  text={texts.essay}
                  busy={busy === 'essay'}
                  canWrite={enrich.aiReady}
                  writeLabel={_('Write with AI')}
                  onWrite={() => enrich.generate('essay', material)}
                  onSave={(t) => enrich.editText('essay', t)}
                />
              </Clamp>
              {!enrich.aiReady && !texts.essay && (
                <Placeholder
                  text={_('Turn on AI in Settings → AI to have this written for you.')}
                />
              )}
            </div>

            {(genres.length > 0 || moods.length > 0 || (book.tags?.length ?? 0) > 0) && (
              <div className='mt-6 grid gap-4 sm:grid-cols-2'>
                {genres.length > 0 && (
                  <div>
                    <h4 className='text-neutral-content mb-2 text-xs font-semibold uppercase tracking-wide'>
                      {_('Genres')}
                    </h4>
                    <div className='flex flex-wrap gap-2'>
                      {genres.map((g) => (
                        <Pill key={g}>{g}</Pill>
                      ))}
                    </div>
                  </div>
                )}
                {moods.length > 0 && (
                  <div>
                    <h4 className='text-neutral-content mb-2 text-xs font-semibold uppercase tracking-wide'>
                      {_('Moods')}
                    </h4>
                    <div className='flex flex-wrap gap-2'>
                      {moods.map((m) => (
                        <Pill key={m} tone='accent'>
                          {m}
                        </Pill>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className='text-neutral-content mt-6 text-sm'>
              {[published && _('Published {{year}}', { year: published }), publisher]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>

        <div className='mt-10'>
          <Section label={_('What readers say')}>
            {details?.reviews.length ? (
              <>
                <TextBlock
                  text={texts.reviews}
                  busy={busy === 'reviews'}
                  canWrite={enrich.aiReady}
                  writeLabel={_('Summarize reviews with AI')}
                  onWrite={() => enrich.generate('reviews', material)}
                  onSave={(t) => enrich.editText('reviews', t)}
                />
                <div className='mt-5 grid gap-4 md:grid-cols-3'>
                  {quotes.map((q) => (
                    <figure
                      key={q.user + q.text}
                      className='eink-bordered bg-base-200 relative rounded-xl p-5 pt-8'
                    >
                      <span
                        aria-hidden='true'
                        className='text-base-content/15 absolute start-3 top-0 font-serif text-6xl leading-none'
                      >
                        “
                      </span>
                      <blockquote className='text-base-content font-serif text-base leading-relaxed'>
                        {q.text}
                      </blockquote>
                      <figcaption className='text-neutral-content mt-3 flex items-center gap-2 text-xs'>
                        {q.rating != null && <Stars value={q.rating} className='text-sm' />}
                        <span>{q.user}</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
                {details.reviewsUrl && (
                  <button
                    type='button'
                    className='btn btn-ghost btn-sm mt-3 gap-1'
                    onClick={() => openExternalUrl(details.reviewsUrl!)}
                  >
                    {_('All reviews on Hardcover')} <MdOpenInNew />
                  </button>
                )}
              </>
            ) : (
              <Placeholder
                text={
                  details
                    ? _('No reader reviews on Hardcover yet.')
                    : _('Get the book from Hardcover (above) to see reviews.')
                }
              />
            )}
          </Section>

          {(open.author || authorPage.page || book.author?.trim()) && (
            <Section label={_('About the author')}>
              <AuthorSection
                name={book.author ?? ''}
                author={open.author}
                wiki={open.wiki}
                shortBio={open.shortBio}
                works={open.works}
                page={authorPage.page}
                library={library}
                onOpen={openBook}
                onRewriteBio={open.author && open.canRewrite ? open.rewriteBio : undefined}
                onEdit={setEditingAuthor}
              />
            </Section>
          )}
          {editingBook && (
            <BookPageEditor
              book={book}
              initial={{
                title: book.title,
                subtitle: metadata?.subtitle ?? '',
                author: book.author ?? '',
                published: metadata?.published ?? '',
                publisher,
                about: texts.essay?.text ?? '',
              }}
              onSave={async (d, cover) => {
                await saveBookEdit(
                  envConfig,
                  book,
                  {
                    title: d.title.trim(),
                    author: d.author.trim(),
                    subtitle: d.subtitle.trim(),
                    published: d.published.trim(),
                    publisher: d.publisher.trim(),
                    cover: cover ?? undefined,
                  },
                  !!user,
                );
                if (d.about.trim() !== (texts.essay?.text ?? '')) {
                  await enrich.editText('essay', d.about.trim());
                }
              }}
              onClose={() => setEditingBook(false)}
            />
          )}
          {editingAuthor && (
            <AuthorPageEditor
              initial={editingAuthor}
              onSave={authorPage.save}
              onClose={() => setEditingAuthor(null)}
            />
          )}

          {related.length > 0 && (
            <Section label={_('Also on your shelf')}>
              <div className='flex gap-4 overflow-x-auto pb-2'>
                {related.map(({ book: b, sameAuthor, shared }) => (
                  <button
                    key={b.hash}
                    type='button'
                    className='group w-28 flex-none text-start'
                    onClick={() => openBook(b)}
                    title={sameAuthor ? _('Same author') : shared.slice(0, 3).join(', ')}
                  >
                    <div className='aspect-[28/41] w-28 rounded shadow-md transition-transform group-hover:-translate-y-1'>
                      <BookCover mode='list' book={b} />
                    </div>
                    <p className='text-base-content mt-2 line-clamp-2 text-xs font-medium'>
                      {formatTitle(b.title)}
                    </p>
                    <p className='text-neutral-content truncate text-[11px]'>
                      {sameAuthor ? _('Same author') : shared[0]}
                    </p>
                  </button>
                ))}
              </div>
            </Section>
          )}

          {metadata?.description && (
            <Section label={_('From the book')}>
              <Clamp>
                <div
                  className='prose prose-sm text-base-content max-w-none'
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(metadata.description) }}
                />
              </Clamp>
            </Section>
          )}

          {(details?.lists.length ?? 0) > 0 && (
            <Section label={_('On reading lists')}>
              <div className='flex flex-wrap gap-2'>
                {details!.lists.map((l) => (
                  <button
                    key={l.url}
                    type='button'
                    className='btn btn-ghost btn-xs eink-bordered h-auto gap-1 py-1'
                    onClick={() => openExternalUrl(l.url)}
                  >
                    {l.name}
                    <span className='text-neutral-content'>
                      {_('{{count}} books', { count: l.booksCount })}
                    </span>
                  </button>
                ))}
              </div>
            </Section>
          )}

          <Section label={_('Elsewhere')}>
            <ElsewhereLinks
              title={title}
              author={material.author}
              hardcoverUrl={enrich.rating?.url ?? null}
            />
          </Section>
        </div>
      </div>
    </div>
  );
};

export default BookPage;
