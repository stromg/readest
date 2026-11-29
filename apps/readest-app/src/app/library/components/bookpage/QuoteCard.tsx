import React from 'react';
import { MdClose, MdOpenInNew } from 'react-icons/md';
import { useTranslation } from '@/hooks/useTranslation';
import { openExternalUrl } from '@/utils/open';
import Stars from './Stars';

/**
 * fork: a reader's quote on the book page, as a full-width pull quote: large
 * serif text with a thin rule beside it, who said it (and their rating) below,
 * and a link to the original review when there is one.
 */
const QuoteCard: React.FC<{
  quote?: string;
  source: string;
  rating?: number | null;
  url?: string | null;
  onRemove?: () => void;
}> = ({ quote, source, rating, url, onRemove }) => {
  const _ = useTranslation();
  return (
    <figure className='border-base-content/20 eink:border-base-content group relative border-s-2 py-1 pe-8 ps-5'>
      {quote && (
        <blockquote className='text-base-content font-serif text-xl leading-relaxed'>
          {quote}
        </blockquote>
      )}
      <figcaption
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${
          quote ? 'text-neutral-content mt-2' : 'text-base-content'
        }`}
      >
        {rating != null && <Stars value={rating} className='text-sm' />}
        <span>{source}</span>
        {url && (
          <button
            type='button'
            className='link link-hover inline-flex items-center gap-1'
            onClick={() => openExternalUrl(url)}
          >
            {_('Read the review')} <MdOpenInNew />
          </button>
        )}
      </figcaption>
      {onRemove && (
        <button
          type='button'
          aria-label={_('Remove this review')}
          className='btn btn-ghost btn-xs btn-circle absolute end-0 top-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100'
          onClick={onRemove}
        >
          <MdClose />
        </button>
      )}
    </figure>
  );
};

export default QuoteCard;
