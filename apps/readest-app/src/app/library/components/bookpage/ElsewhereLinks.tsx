import React from 'react';
import { MdOpenInNew } from 'react-icons/md';
import { openExternalUrl } from '@/utils/open';
import { getGoodreadsSearchUrl } from '@/utils/goodreads';

/** Where else to read about the book: the exact Hardcover page, searches elsewhere. */
const ElsewhereLinks: React.FC<{ title: string; author: string; hardcoverUrl: string | null }> = ({
  title,
  author,
  hardcoverUrl,
}) => {
  const q = encodeURIComponent(`${title} ${author}`.trim());
  const links = [
    hardcoverUrl && { label: 'Hardcover', url: hardcoverUrl },
    { label: 'Goodreads', url: getGoodreadsSearchUrl(`${title} ${author}`) },
    { label: 'Amazon', url: `https://www.amazon.com/s?k=${q}&i=stripbooks` },
    { label: 'StoryGraph', url: `https://app.thestorygraph.com/browse?search_term=${q}` },
    { label: 'Open Library', url: `https://openlibrary.org/search?q=${q}` },
  ].filter((l): l is { label: string; url: string } => !!l);
  return (
    <div className='flex flex-wrap gap-2'>
      {links.map((l) => (
        <button
          key={l.label}
          type='button'
          className='btn btn-ghost btn-xs eink-bordered gap-1'
          onClick={() => openExternalUrl(l.url)}
        >
          {l.label} <MdOpenInNew />
        </button>
      ))}
    </div>
  );
};

export default ElsewhereLinks;
