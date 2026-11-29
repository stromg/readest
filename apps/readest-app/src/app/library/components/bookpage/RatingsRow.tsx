import React, { useState } from 'react';
import { MdAdd, MdClose, MdOpenInNew, MdRefresh } from 'react-icons/md';
import Stars from './Stars';
import { useTranslation } from '@/hooks/useTranslation';
import { openExternalUrl } from '@/utils/open';
import type { BookRating } from '@/services/enrichment/ratings';
import {
  ManualRating,
  RATING_SOURCES,
  RATING_SOURCE_LABELS,
} from '@/services/enrichment/manualRatings';

interface RatingsRowProps {
  rating: BookRating | null | undefined;
  manual: ManualRating[];
  hardcoverReady: boolean;
  busy: boolean;
  onFetch: (refresh: boolean) => void;
  onSave: (source: string, value: number, count: number | null, url: string | null) => void;
  onRemove: (source: string) => void;
}

const Chip: React.FC<{ children: React.ReactNode; title?: string }> = ({ children, title }) => (
  <span
    title={title}
    className='eink-bordered bg-base-200 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs'
  >
    {children}
  </span>
);

/**
 * Your own ratings from other sites (Goodreads, Amazon, ...) as small editable
 * chips, plus the Hardcover fetch button. Hardcover's rating is the big one
 * above (BigRating).
 */
const RatingsRow: React.FC<RatingsRowProps> = ({
  rating,
  manual,
  hardcoverReady,
  busy,
  onFetch,
  onSave,
  onRemove,
}) => {
  const _ = useTranslation();
  const [editing, setEditing] = useState<{
    source: string;
    value: string;
    count: string;
    url: string;
  } | null>(null);

  const startEdit = (m?: ManualRating) =>
    setEditing({
      source:
        m?.source ?? RATING_SOURCES.find((s) => !manual.some((r) => r.source === s)) ?? 'other',
      value: m ? String(m.rating) : '',
      count: m?.ratingsCount != null ? String(m.ratingsCount) : '',
      url: m?.url ?? '',
    });

  const value = editing ? Number(editing.value.replace(',', '.')) : NaN;
  // fork: an optional link to where the rating is shown, a web address only.
  const url = editing?.url.trim() ?? '';
  const urlOk = !url || /^https?:\/\/\S+$/.test(url);
  const valid = Number.isFinite(value) && value >= 0 && value <= 5 && urlOk;

  return (
    <div className='mt-2 flex flex-wrap items-center gap-2'>
      {manual.map((m) => (
        <Chip key={m.source}>
          <button
            type='button'
            className='inline-flex items-center gap-1'
            onClick={() => startEdit(m)}
          >
            <span className='font-semibold'>★ {m.rating.toFixed(1)}</span>
            <span className='text-neutral-content'>
              {RATING_SOURCE_LABELS[m.source] ?? m.source}
              {m.ratingsCount != null && ` (${m.ratingsCount})`}
            </span>
          </button>
          {m.url && (
            <button
              type='button'
              aria-label={_('Open where this rating comes from')}
              title={m.url}
              onClick={() => openExternalUrl(m.url!)}
            >
              <MdOpenInNew />
            </button>
          )}
          <button type='button' aria-label={_('Remove')} onClick={() => onRemove(m.source)}>
            <MdClose />
          </button>
        </Chip>
      ))}
      {hardcoverReady && (
        <button
          type='button'
          className='btn btn-ghost btn-xs gap-1'
          disabled={busy}
          onClick={() => onFetch(!!rating)}
        >
          <MdRefresh />
          {busy ? _('Fetching…') : rating ? _('Refresh Hardcover') : _('Get from Hardcover')}
        </button>
      )}
      {!editing && (
        <button type='button' className='btn btn-ghost btn-xs gap-1' onClick={() => startEdit()}>
          <MdAdd /> {_('Add rating')}
        </button>
      )}
      {editing && (
        <form
          className='flex flex-wrap items-center gap-2'
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            const count = editing.count.trim() ? Math.round(Number(editing.count)) : null;
            onSave(
              editing.source,
              Math.round(value * 100) / 100,
              Number.isFinite(count) ? count : null,
              url || null,
            );
            setEditing(null);
          }}
        >
          <select
            className='select select-bordered select-xs eink-bordered'
            value={editing.source}
            onChange={(e) => setEditing({ ...editing, source: e.target.value })}
          >
            {RATING_SOURCES.map((s) => (
              <option key={s} value={s}>
                {RATING_SOURCE_LABELS[s]}
              </option>
            ))}
          </select>
          <input
            className='input input-bordered input-xs eink-bordered w-16'
            inputMode='decimal'
            placeholder='4.2'
            aria-label={_('Rating out of 5')}
            value={editing.value}
            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          />
          <input
            className='input input-bordered input-xs eink-bordered w-20'
            inputMode='numeric'
            placeholder={_('ratings')}
            aria-label={_('Number of ratings')}
            value={editing.count}
            onChange={(e) => setEditing({ ...editing, count: e.target.value })}
          />
          <input
            className='input input-bordered input-xs eink-bordered w-56'
            inputMode='url'
            placeholder={_('Link (optional)')}
            aria-label={_('Link to where the rating is shown')}
            value={editing.url}
            onChange={(e) => setEditing({ ...editing, url: e.target.value })}
          />
          <button type='submit' className='btn btn-contrast btn-xs' disabled={!valid}>
            {_('Save')}
          </button>
          <button type='button' className='btn btn-ghost btn-xs' onClick={() => setEditing(null)}>
            {_('Cancel')}
          </button>
          {!urlOk && (
            <span className='text-error text-xs'>{_('The link must start with https://')}</span>
          )}
          {editing.value && !valid && urlOk && (
            <span className='text-error text-xs'>{_('Enter a number from 0 to 5')}</span>
          )}
        </form>
      )}
    </div>
  );
};

export default RatingsRow;

/** The headline rating: large stars, the number, and how many people rated. */
export const BigRating: React.FC<{
  rating: BookRating | null | undefined;
  manual: ManualRating[];
}> = ({ rating, manual }) => {
  const _ = useTranslation();
  const main =
    rating?.rating != null
      ? { value: rating.rating, count: rating.ratingsCount, label: 'Hardcover', url: rating.url }
      : manual[0]
        ? {
            value: manual[0].rating,
            count: manual[0].ratingsCount ?? 0,
            label: RATING_SOURCE_LABELS[manual[0].source] ?? manual[0].source,
            url: manual[0].url ?? null,
          }
        : null;
  if (!main) return null;
  return (
    <div className='mt-4 flex flex-wrap items-center gap-x-3 gap-y-1'>
      <Stars value={main.value} className='text-3xl' />
      <span className='text-base-content font-serif text-4xl font-semibold'>
        {main.value.toFixed(2)}
      </span>
      <span className='text-neutral-content text-sm'>
        {main.count > 0 && _('{{count}} ratings', { count: main.count.toLocaleString() })}
        {' · '}
        {main.url ? (
          <button
            type='button'
            className='link-hover inline-flex items-center gap-1'
            onClick={() => openExternalUrl(main.url!)}
          >
            {main.label} <MdOpenInNew />
          </button>
        ) : (
          main.label
        )}
      </span>
    </div>
  );
};
