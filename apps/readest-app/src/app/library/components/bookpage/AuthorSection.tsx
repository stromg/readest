import React, { useState } from 'react';
import { MdOpenInNew } from 'react-icons/md';
import { useTranslation } from '@/hooks/useTranslation';
import { openExternalUrl } from '@/utils/open';
import type { Book } from '@/types/book';
import { type BookText, isFromGeneralKnowledge } from '@/services/enrichment/texts';
import type { AuthorProfile, AuthorWork, WikiSummary } from '@/services/enrichment/openlibrary';
import { words } from '@/services/enrichment/ratings';
import { AuthorPage, amazonSearchUrl, draftAuthorPage } from '@/services/enrichment/authorPages';
import BookCover from '@/components/BookCover';
import { Clamp } from './shared';
import RemoteImage from './RemoteImage';

/**
 * Photo, name, life dates, a short bio and the author's other books. Your own
 * author page wins; otherwise Open Library, Wikipedia and the AI bio.
 */
const AuthorSection: React.FC<{
  name: string;
  author: AuthorProfile | null;
  wiki: WikiSummary | null;
  shortBio: BookText | null;
  works: AuthorWork[];
  page: AuthorPage | null;
  library: Book[];
  onOpen: (book: Book) => void;
  onRewriteBio?: () => Promise<void>;
  onEdit: (draft: AuthorPage) => void;
}> = ({
  name: bookAuthor,
  author,
  wiki,
  shortBio,
  works,
  page,
  library,
  onOpen,
  onRewriteBio,
  onEdit,
}) => {
  const _ = useTranslation();
  const [rewriting, setRewriting] = useState(false);
  const name = page?.name || author?.name || bookAuthor;
  const photo = page ? page.photo : (author?.photoUrl ?? wiki?.imageUrl ?? null);
  const bio = page ? page.bio : shortBio?.text || author?.bio || wiki?.extract || '';
  const titleKey = (t: string) => words(t.split(':')[0] ?? t).join(' ');
  const owned = new Map(library.filter((b) => !b.deletedAt).map((b) => [titleKey(b.title), b]));
  const bookCount = library.filter((b) => !b.deletedAt && b.author === bookAuthor).length;
  const born = page ? page.born : (author?.born ?? '');
  const died = page ? page.died : (author?.died ?? '');
  const dates = [born, died].filter(Boolean).join(' – ');
  const shown: (AuthorWork & { bookHash?: string })[] = page?.books.length
    ? page.books.map((b) => ({
        bookHash: b.bookHash,
        key: b.title,
        title: b.title,
        coverUrl: b.cover ?? '',
        url: amazonSearchUrl(b.title, name),
      }))
    : works;
  return (
    <>
      <div className='flex gap-5'>
        {(() => {
          const initial = (
            <div className='bg-base-300 text-base-content/60 flex h-24 w-24 flex-none items-center justify-center rounded-full font-serif text-3xl'>
              {name.slice(0, 1)}
            </div>
          );
          return photo ? (
            <RemoteImage
              src={photo}
              className='eink-bordered h-24 w-24 flex-none rounded-full object-cover shadow'
              fallback={initial}
            />
          ) : (
            initial
          );
        })()}
        <div className='min-w-0 flex-1'>
          <p className='text-base-content font-serif text-lg font-semibold'>{name}</p>
          <p className='text-neutral-content text-xs'>
            {[dates, bookCount > 1 && _('{{count}} books in your library', { count: bookCount })]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {bio && (
            <div className='mt-2'>
              <Clamp maxPx={110}>
                <p className='text-base-content text-sm leading-relaxed'>{bio}</p>
              </Clamp>
              {page ? (
                <p className='text-neutral-content mt-1 text-xs italic'>{_('Edited by you')}</p>
              ) : (
                shortBio &&
                isFromGeneralKnowledge(shortBio) && (
                  <p className='text-neutral-content mt-1 text-xs italic'>
                    {_("Written from the AI's general knowledge (no source found)")}
                  </p>
                )
              )}
            </div>
          )}
          <div className='mt-2 flex flex-wrap gap-2'>
            {author && (
              <button
                type='button'
                className='btn btn-ghost btn-xs gap-1'
                onClick={() => openExternalUrl(author.url)}
              >
                Open Library <MdOpenInNew />
              </button>
            )}
            {wiki && !page && (
              <button
                type='button'
                className='btn btn-ghost btn-xs gap-1'
                onClick={() => openExternalUrl(wiki.url)}
              >
                Wikipedia <MdOpenInNew />
              </button>
            )}
            {onRewriteBio && !page && (
              <button
                type='button'
                className='btn btn-ghost btn-xs'
                disabled={rewriting}
                onClick={async () => {
                  setRewriting(true);
                  await onRewriteBio().finally(() => setRewriting(false));
                }}
              >
                {rewriting ? _('Writing…') : _('Rewrite bio')}
              </button>
            )}
            <button
              type='button'
              className='btn btn-ghost btn-xs'
              onClick={() =>
                onEdit(
                  page ??
                    draftAuthorPage(name, {
                      bio,
                      photo: author?.photoUrl ?? wiki?.imageUrl ?? null,
                      born,
                      died,
                      works,
                      library,
                    }),
                )
              }
            >
              {page ? _('Edit author page') : _('Write author page')}
            </button>
          </div>
        </div>
      </div>
      {shown.length > 0 && (
        <div className='mt-6'>
          <h4 className='text-neutral-content mb-3 text-xs font-semibold uppercase tracking-wide'>
            {_('Also by {{name}}', { name })}
          </h4>
          <div className='flex gap-4 overflow-x-auto pb-2'>
            {shown.map((w) => {
              const mine =
                (w.bookHash && library.find((b) => b.hash === w.bookHash)) ||
                owned.get(titleKey(w.title));
              return (
                <button
                  key={w.key}
                  type='button'
                  className='group w-24 flex-none text-start'
                  title={w.title}
                  onClick={() => (mine ? onOpen(mine) : openExternalUrl(w.url))}
                >
                  {mine ? (
                    <div className='aspect-[2/3] w-24 rounded shadow-md transition-transform group-hover:-translate-y-1'>
                      <BookCover mode='list' book={mine} />
                    </div>
                  ) : (
                    <RemoteImage
                      src={w.coverUrl}
                      className='eink-bordered aspect-[2/3] w-24 rounded object-cover shadow-md transition-transform group-hover:-translate-y-1'
                      fallback={
                        <div className='bg-base-300 text-neutral-content flex aspect-[2/3] w-24 items-center justify-center rounded p-2 text-center font-serif text-[11px]'>
                          {w.title}
                        </div>
                      }
                    />
                  )}
                  <p className='text-base-content mt-2 line-clamp-2 text-xs font-medium'>
                    {w.title}
                  </p>
                  {mine ? (
                    <p className='text-primary text-[11px] font-semibold'>{_('In your library')}</p>
                  ) : (
                    <p className='text-neutral-content text-[11px]'>{_('Not in library')}</p>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};

export default AuthorSection;
