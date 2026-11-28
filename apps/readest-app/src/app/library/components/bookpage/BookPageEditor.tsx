import React, { useEffect, useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import BookCover from '@/components/BookCover';
import type { Book } from '@/types/book';
import { eventDispatcher } from '@/utils/event';
import type { BookEdit } from '@/services/enrichment/bookEdit';
import ImageDrop from './ImageDrop';

export interface BookPageDraft extends Required<Omit<BookEdit, 'cover'>> {
  about: string;
}

/**
 * Edit the book page yourself: cover on the left, title, author and
 * publication details on the right, "About this book" below.
 */
const BookPageEditor: React.FC<{
  book: Book;
  initial: BookPageDraft;
  onSave: (draft: BookPageDraft, cover: File | null) => Promise<void>;
  onClose: () => void;
}> = ({ book, initial, onSave, onClose }) => {
  const _ = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [cover, setCover] = useState<File | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<BookPageDraft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    if (!cover) return setCoverUrl(null);
    const url = URL.createObjectURL(cover);
    setCoverUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  const field = 'input input-bordered eink-bordered input-sm w-full';
  return (
    <div className='modal modal-open' role='dialog'>
      <div className='modal-box bg-base-100 max-h-[90%] max-w-3xl overflow-y-auto rounded-2xl'>
        <h3 className='text-base-content mb-4 font-serif text-xl font-semibold'>
          {_('Book page')}
        </h3>
        <div className='flex gap-5'>
          <div className='w-40 flex-none'>
            <ImageDrop
              value={coverUrl}
              owner={book.hash}
              onChange={(v) => v === null && setCover(null)}
              onFile={setCover}
              hint={_('Click here and paste a cover, or drop an image')}
              empty={<BookCover mode='list' book={book} />}
              className='aspect-[28/41] w-40'
            />
          </div>
          <div className='flex min-w-0 flex-1 flex-col gap-2'>
            <input
              className={field}
              value={draft.title}
              placeholder={_('Title')}
              onChange={(e) => set({ title: e.target.value })}
            />
            <input
              className={field}
              value={draft.subtitle}
              placeholder={_('Subtitle')}
              onChange={(e) => set({ subtitle: e.target.value })}
            />
            <input
              className={field}
              value={draft.author}
              placeholder={_('Author')}
              onChange={(e) => set({ author: e.target.value })}
            />
            <div className='flex gap-2'>
              <input
                className={`${field} max-w-28`}
                value={draft.published}
                placeholder={_('Year')}
                onChange={(e) => set({ published: e.target.value })}
              />
              <input
                className={field}
                value={draft.publisher}
                placeholder={_('Publisher')}
                onChange={(e) => set({ publisher: e.target.value })}
              />
            </div>
          </div>
        </div>
        <p className='text-neutral-content mb-1 mt-5 text-xs font-semibold uppercase tracking-wide'>
          {_('About this book')}
        </p>
        <textarea
          className='textarea textarea-bordered eink-bordered min-h-56 w-full font-serif text-[15px] leading-relaxed'
          value={draft.about}
          placeholder={_('What the book is and who it is for. Paste from anywhere and edit.')}
          onChange={(e) => set({ about: e.target.value })}
        />
        <div className='modal-action'>
          <button type='button' className='btn btn-ghost btn-sm' onClick={onClose}>
            {_('Cancel')}
          </button>
          <button
            type='button'
            className='btn btn-contrast btn-sm'
            disabled={saving || !draft.title.trim()}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(draft, cover);
                onClose();
              } catch (e) {
                console.warn('[book page] save failed', e);
                eventDispatcher.dispatch('toast', {
                  type: 'error',
                  message: _('Could not save the book page: {{error}}', { error: String(e) }),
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

export default BookPageEditor;
