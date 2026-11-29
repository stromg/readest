import React, { useState } from 'react';
import { MdAdd, MdClose } from 'react-icons/md';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import BookCover from '@/components/BookCover';
import { formatTitle } from '@/utils/book';
import {
  type AuthorPage,
  type AuthorPageBook,
  matchLibraryBooks,
} from '@/services/enrichment/authorPages';
import { eventDispatcher } from '@/utils/event';
import { useSettingsStore } from '@/store/settingsStore';
import { draftAuthorPageBio } from '@/services/enrichment/texts';
import ImageDrop from './ImageDrop';

/**
 * Write the author page yourself: portrait on the left, name, dates and bio
 * on the right, the books with their covers below. Starts from what the page
 * shows now.
 */
const AuthorPageEditor: React.FC<{
  initial: AuthorPage;
  onSave: (page: AuthorPage) => Promise<void>;
  onClose: () => void;
}> = ({ initial, onSave, onClose }) => {
  const _ = useTranslation();
  const [page, setPage] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const ai = useSettingsStore((s) => s.settings.aiSettings);
  const bookTitles = page.books.map((b) => b.title).filter(Boolean);
  const canDraft = !!ai?.enabled && !!page.name.trim() && bookTitles.length > 0;

  // fork: a bio drafted from the name and books on this page, put in the field
  // to edit (a corrected name decides who it is about).
  const draftBio = async () => {
    if (!ai || !canDraft) return;
    setDrafting(true);
    try {
      const text = await draftAuthorPageBio(ai, page.name, bookTitles);
      if (text) set({ bio: text });
      else
        eventDispatcher.dispatch('toast', {
          type: 'info',
          message: _('The AI knows nothing about this author beyond the titles.'),
        });
    } catch (e) {
      eventDispatcher.dispatch('toast', {
        type: 'error',
        message: _('Could not write the bio: {{error}}', { error: String(e) }),
      });
    } finally {
      setDrafting(false);
    }
  };
  const library = useLibraryStore((s) => s.library);
  const set = (patch: Partial<AuthorPage>) => setPage((p) => ({ ...p, ...patch }));
  const setBook = (i: number, patch: Partial<AuthorPageBook>) =>
    setPage((p) => ({ ...p, books: p.books.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));

  const field = 'input input-bordered eink-bordered input-sm w-full';
  return (
    <div className='modal modal-open' role='dialog'>
      <div className='modal-box bg-base-100 max-h-[90%] max-w-3xl overflow-y-auto rounded-2xl'>
        <h3 className='text-base-content mb-4 font-serif text-xl font-semibold'>
          {_('Author page')}
        </h3>
        <div className='flex gap-5'>
          <div className='w-40 flex-none'>
            <ImageDrop
              value={page.photo}
              owner={page.name}
              onChange={(photo) => set({ photo })}
              hint={_('Click here and paste a portrait, or drop an image')}
              className='aspect-[3/4] w-40'
            />
          </div>
          <div className='flex min-w-0 flex-1 flex-col gap-2'>
            <input
              className={field}
              value={page.name}
              placeholder={_('Name')}
              onChange={(e) => set({ name: e.target.value })}
            />
            <div className='flex gap-2'>
              <input
                className={field}
                value={page.born}
                placeholder={_('Born')}
                onChange={(e) => set({ born: e.target.value })}
              />
              <input
                className={field}
                value={page.died}
                placeholder={_('Died')}
                onChange={(e) => set({ died: e.target.value })}
              />
            </div>
            <textarea
              className='textarea textarea-bordered eink-bordered min-h-48 w-full text-sm leading-relaxed'
              value={page.bio}
              placeholder={_('Who the author is. Paste from anywhere and edit.')}
              onChange={(e) => set({ bio: e.target.value })}
            />
            <div className='flex items-center justify-end gap-2'>
              {!ai?.enabled && (
                <span className='text-neutral-content text-xs'>
                  {_('Turn on AI in Settings → AI')}
                </span>
              )}
              <button
                type='button'
                className='btn btn-ghost btn-xs eink-bordered'
                disabled={!canDraft || drafting}
                title={
                  bookTitles.length
                    ? _('Draft a bio from the name and books on this page')
                    : _('Add at least one book first')
                }
                onClick={() => void draftBio()}
              >
                {drafting ? _('Writing…') : _('Write with AI')}
              </button>
            </div>
          </div>
        </div>
        <p className='text-neutral-content mb-2 mt-5 text-xs font-semibold uppercase tracking-wide'>
          {_('Books')}
        </p>
        <div className='flex flex-col gap-3'>
          {page.books.map((b, i) => {
            const linked = b.bookHash ? library.find((l) => l.hash === b.bookHash) : undefined;
            const matches = linked ? [] : matchLibraryBooks(b.title, library);
            return (
              <div key={i} className='flex items-start gap-3'>
                <div className='w-16 flex-none'>
                  {linked ? (
                    <div className='aspect-[2/3] w-16 overflow-hidden rounded'>
                      <BookCover mode='list' book={linked} />
                    </div>
                  ) : (
                    <ImageDrop
                      value={b.cover}
                      owner={`${page.name} ${b.title}`}
                      onChange={(cover) => setBook(i, { cover })}
                      hint={_('Paste a cover')}
                      className='aspect-[2/3] w-16'
                    />
                  )}
                </div>
                <div className='min-w-0 flex-1'>
                  <input
                    className={field}
                    value={b.title}
                    placeholder={_('Title')}
                    readOnly={!!linked}
                    onChange={(e) => setBook(i, { title: e.target.value })}
                  />
                  {linked ? (
                    <button
                      type='button'
                      className='text-primary mt-1 text-xs font-semibold'
                      title={_('Unlink from the library book')}
                      onClick={() => setBook(i, { bookHash: undefined })}
                    >
                      {_('In your library')} ✕
                    </button>
                  ) : (
                    matches.map((m) => (
                      <button
                        key={m.hash}
                        type='button'
                        className='btn btn-ghost btn-xs mt-1 h-auto w-full justify-start py-1 text-start font-normal'
                        title={_('Link to this book in your library')}
                        onClick={() =>
                          setBook(i, { bookHash: m.hash, title: formatTitle(m.title), cover: null })
                        }
                      >
                        ↳ {_('In your library:')} {formatTitle(m.title)}
                      </button>
                    ))
                  )}
                </div>
                <button
                  type='button'
                  aria-label={_('Remove book')}
                  className='btn btn-ghost btn-sm btn-square'
                  onClick={() => set({ books: page.books.filter((_b, j) => j !== i) })}
                >
                  <MdClose />
                </button>
              </div>
            );
          })}
          <button
            type='button'
            className='btn btn-ghost btn-sm self-start'
            onClick={() => set({ books: [...page.books, { title: '', cover: null }] })}
          >
            <MdAdd className='h-4 w-4' />
            {_('Add book')}
          </button>
        </div>
        <div className='modal-action'>
          <button type='button' className='btn btn-ghost btn-sm' onClick={onClose}>
            {_('Cancel')}
          </button>
          <button
            type='button'
            className='btn btn-contrast btn-sm'
            disabled={saving || !page.name.trim()}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave({
                  ...page,
                  books: page.books
                    .map((b) => ({ ...b, title: b.title.trim() }))
                    .filter((b) => b.title || b.cover || b.bookHash),
                  updatedAt: Date.now(),
                });
                onClose();
              } catch (e) {
                console.warn('[author page] save failed', e);
                eventDispatcher.dispatch('toast', {
                  type: 'error',
                  message: _('Could not save the author page: {{error}}', { error: String(e) }),
                });
              } finally {
                setSaving(false);
              }
            }}
          >
            {_('Save')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AuthorPageEditor;
