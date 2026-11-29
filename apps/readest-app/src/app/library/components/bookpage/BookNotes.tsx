import React, { useEffect, useState } from 'react';
import { MdBookmark, MdClose } from 'react-icons/md';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { HIGHLIGHT_COLOR_HEX } from '@/services/constants';
import { Book, BookConfig, BookNote } from '@/types/book';
import { bookPageNotes, removeBookNote } from './notesOnPage';
import { FoldSection } from './shared';

const SHOWN = 8;

/** A small × that asks once before it removes. */
const Remove: React.FC<{ onRemove: () => void }> = ({ onRemove }) => {
  const _ = useTranslation();
  const [asking, setAsking] = useState(false);
  return asking ? (
    <span className='flex shrink-0 gap-1'>
      <button type='button' className='btn btn-error btn-xs' onClick={onRemove}>
        {_('Remove')}
      </button>
      <button type='button' className='btn btn-ghost btn-xs' onClick={() => setAsking(false)}>
        {_('Cancel')}
      </button>
    </span>
  ) : (
    <button
      type='button'
      aria-label={_('Remove')}
      className='btn btn-ghost btn-xs btn-circle shrink-0 opacity-40 hover:opacity-100 focus-visible:opacity-100'
      onClick={() => setAsking(true)}
    >
      <MdClose />
    </button>
  );
};

/**
 * fork: your bookmarks and marked text on the book page, in reading order.
 * A click opens the book at that place; × removes one, as the reader does.
 */
const BookNotes: React.FC<{ book: Book; onOpen: (cfi: string) => void }> = ({ book, onOpen }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const settings = useSettingsStore((s) => s.settings);
  const [config, setConfig] = useState<BookConfig | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    if (!appService) return;
    let cancelled = false;
    appService
      .loadBookConfig(book, settings)
      .then((c) => !cancelled && setConfig(c))
      .catch(() => !cancelled && setConfig(null));
    return () => {
      cancelled = true;
    };
    // settings is read once per book; a change of theme should not reload notes
  }, [appService, book.hash]);

  const remove = async (id: string) => {
    if (!appService || !config) return;
    // Read the file again first, so a change made in the reader since is kept.
    const fresh = await appService.loadBookConfig(book, settings).catch(() => config);
    const next = {
      ...fresh,
      booknotes: removeBookNote(fresh.booknotes ?? [], id),
      updatedAt: Date.now(),
    };
    await appService.saveBookConfig(book, next, settings);
    setConfig(next);
  };

  const notes = config ? bookPageNotes(config.booknotes) : null;
  if (!notes || (!notes.marks.length && !notes.bookmarks.length)) return null;

  const color = (n: BookNote) => (n.color && HIGHLIGHT_COLOR_HEX[n.color]) || n.color || '#facc15';
  const marks = all ? notes.marks : notes.marks.slice(0, SHOWN);
  const place = (n: BookNote) => (n.page ? _('p. {{page}}', { page: n.page }) : null);

  return (
    <>
      {notes.marks.length > 0 && (
        <FoldSection label={_('Marked text')} count={notes.marks.length}>
          <div className='flex flex-col gap-4'>
            {marks.map((n) => (
              <div
                key={n.id}
                className='hover:bg-base-200 eink-bordered flex items-start gap-2 rounded-lg border-s-4 py-1 pe-1 ps-4'
                style={{ borderInlineStartColor: color(n) }}
              >
                <button
                  type='button'
                  className='flex min-w-0 flex-1 flex-col gap-1 text-start'
                  onClick={() => onOpen(n.cfi)}
                >
                  <span className='text-base-content select-text font-serif text-[15px] leading-relaxed'>
                    {n.text}
                  </span>
                  {(n.note || place(n)) && (
                    <span className='text-base-content/70 text-sm'>
                      {[n.note, place(n)].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </button>
                <Remove onRemove={() => void remove(n.id)} />
              </div>
            ))}
            {notes.marks.length > SHOWN && (
              <button
                type='button'
                className='btn btn-ghost btn-sm self-start'
                onClick={() => setAll(!all)}
              >
                {all ? _('Show fewer') : _('Show all {{n}}', { n: notes.marks.length })}
              </button>
            )}
          </div>
        </FoldSection>
      )}
      {notes.bookmarks.length > 0 && (
        <FoldSection label={_('Bookmarks')} count={notes.bookmarks.length}>
          <ul className='flex flex-col'>
            {notes.bookmarks.map((n) => (
              <li key={n.id} className='hover:bg-base-200 flex items-start gap-1 rounded-lg pe-1'>
                <button
                  type='button'
                  className='flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-start text-sm'
                  onClick={() => onOpen(n.cfi)}
                >
                  <MdBookmark className='text-base-content/60 mt-0.5 shrink-0' />
                  <span className='line-clamp-2 min-w-0 flex-1'>
                    {n.text?.trim() || n.note || _('Bookmark')}
                  </span>
                  {place(n) && (
                    <span className='text-base-content/60 shrink-0 tabular-nums'>{place(n)}</span>
                  )}
                </button>
                <span className='pt-1'>
                  <Remove onRemove={() => void remove(n.id)} />
                </span>
              </li>
            ))}
          </ul>
        </FoldSection>
      )}
    </>
  );
};

export default BookNotes;
