import React, { useEffect, useRef, useState } from 'react';
import { MdExpandLess, MdExpandMore } from 'react-icons/md';
import { useTranslation } from '@/hooks/useTranslation';

/** A titled block; headings are large and serif so sections read like a book page. */
export const Section: React.FC<{
  label: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ label, action, children }) => (
  <section className='border-base-300 border-t py-6'>
    <div className='mb-3 flex items-center justify-between gap-2'>
      <h3 className='text-base-content font-serif text-xl font-semibold'>{label}</h3>
      {action}
    </div>
    {children}
  </section>
);

export const Placeholder: React.FC<{ text: string }> = ({ text }) => (
  <p className='text-neutral-content text-sm italic'>{text}</p>
);

/** Cuts long content to a few lines with a fade and "Show more". */
export const Clamp: React.FC<{ children: React.ReactNode; maxPx?: number }> = ({
  children,
  maxPx = 140,
}) => {
  const _ = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > maxPx + 24);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxPx]);
  return (
    <div>
      <div
        ref={ref}
        className='relative overflow-hidden'
        style={!open && long ? { maxHeight: maxPx } : undefined}
      >
        {children}
        {!open && long && (
          <div className='from-base-100 pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t' />
        )}
      </div>
      {long && (
        <button
          type='button'
          className='text-base-content mt-1 inline-flex items-center gap-1 text-sm font-semibold'
          onClick={() => setOpen(!open)}
        >
          {open ? _('Show less') : _('Show more')}
          {open ? <MdExpandLess /> : <MdExpandMore />}
        </button>
      )}
    </div>
  );
};

/** Small pill for genres, moods and categories. */
export const Pill: React.FC<{ children: React.ReactNode; tone?: 'plain' | 'accent' }> = ({
  children,
  tone = 'plain',
}) => (
  <span
    className={
      tone === 'accent'
        ? 'eink-bordered rounded-full bg-emerald-700 px-3 py-1 text-xs font-medium text-white'
        : 'eink-bordered bg-base-200 text-base-content rounded-full px-3 py-1 text-xs font-medium'
    }
  >
    {children}
  </span>
);
