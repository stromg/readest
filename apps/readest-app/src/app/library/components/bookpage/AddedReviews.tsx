import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import {
  AddedReview,
  addReview,
  cleanReviewUrl,
  deleteAddedReview,
  loadAddedReviews,
} from '@/services/enrichment/addedReviews';
import QuoteCard from './QuoteCard';

/**
 * fork: reviews you add to the book page yourself: a short quote, an alias for
 * its source and, when there is one, the link to the original review.
 */
const AddedReviews: React.FC<{ bookHash: string }> = ({ bookHash }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const [reviews, setReviews] = useState<AddedReview[]>([]);
  const [adding, setAdding] = useState(false);
  const [quote, setQuote] = useState('');
  const [source, setSource] = useState('');
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!appService) return;
    let cancelled = false;
    loadAddedReviews(appService, bookHash)
      .then((r) => !cancelled && setReviews(r))
      .catch((e) => console.warn('[added reviews] load failed', e));
    return () => {
      cancelled = true;
    };
  }, [appService, bookHash]);

  const badUrl = !!url.trim() && !cleanReviewUrl(url);
  // An alias with a quote, a link or both ("@KevinStark" and the Medium link is enough).
  const canSave = !!source.trim() && !badUrl && (!!quote.trim() || !!cleanReviewUrl(url));

  const save = async () => {
    if (!appService || !canSave) return;
    const added = await addReview(appService, { bookHash, quote, source, url: url || null });
    setReviews((r) => [...r, added]);
    setQuote('');
    setSource('');
    setUrl('');
    setAdding(false);
  };

  const remove = async (id: string) => {
    if (!appService) return;
    await deleteAddedReview(appService, id);
    setReviews((r) => r.filter((x) => x.id !== id));
  };

  const field = 'input input-bordered eink-bordered input-sm w-full';
  return (
    <div className='mt-5'>
      {reviews.length > 0 && (
        <div className='mb-5 flex flex-col gap-6'>
          {reviews.map((r) => (
            <QuoteCard
              key={r.id}
              quote={r.quote}
              source={r.source}
              url={r.url}
              onRemove={() => void remove(r.id)}
            />
          ))}
        </div>
      )}

      {adding ? (
        <div className='eink-bordered bg-base-200 flex flex-col gap-2 rounded-xl p-4'>
          <textarea
            className='textarea textarea-bordered eink-bordered min-h-20 w-full text-sm'
            value={quote}
            placeholder={_('A short quote or summary (optional)')}
            onChange={(e) => setQuote(e.target.value)}
          />
          <div className='flex flex-col gap-2 sm:flex-row'>
            <input
              className={`${field} sm:max-w-56`}
              value={source}
              placeholder={_('Source, e.g. The Guardian or @anna')}
              onChange={(e) => setSource(e.target.value)}
            />
            <input
              className={field}
              value={url}
              placeholder={_('Link to the review (optional)')}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          {badUrl && (
            <p className='text-warning text-xs'>{_('The link must start with https://')}</p>
          )}
          <div className='flex justify-end gap-2'>
            <button type='button' className='btn btn-ghost btn-sm' onClick={() => setAdding(false)}>
              {_('Cancel')}
            </button>
            <button
              type='button'
              className='btn btn-contrast btn-sm'
              disabled={!canSave}
              onClick={() => void save()}
            >
              {_('Add')}
            </button>
          </div>
        </div>
      ) : (
        <button type='button' className='btn btn-ghost btn-sm' onClick={() => setAdding(true)}>
          {_('Add a review')}
        </button>
      )}
    </div>
  );
};

export default AddedReviews;
