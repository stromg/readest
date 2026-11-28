import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import { eventDispatcher } from '@/utils/event';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import { useAuth } from '@/context/AuthContext';
import { saveBookEdit } from '@/services/enrichment/bookEdit';
import { TitleFix, hasFileNameTitle, proposeTitleFix } from '@/services/enrichment/titleFixes';

type Row = TitleFix & { checked: boolean };

/**
 * Titles that are still file names, each with a proposed title and author
 * (Open Library, else an AI guess, else the cleaned name). You tick and
 * correct them; nothing changes until Apply.
 */
const TitleFixesDialog: React.FC = () => {
  const _ = useTranslation();
  const { appService, envConfig } = useEnv();
  const ai = useSettingsStore((s) => s.settings.aiSettings);
  const { user } = useAuth();
  const [applying, setApplying] = useState(false);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  useEffect(() => {
    const show = () => setOpen(true);
    eventDispatcher.on('show-title-fixes', show);
    return () => eventDispatcher.off('show-title-fixes', show);
  }, []);

  useEffect(() => {
    if (!open || !appService) return;
    let cancelled = false;
    const books = useLibraryStore.getState().library.filter(hasFileNameTitle);
    setRows([]);
    setProgress({ done: 0, total: books.length });
    (async () => {
      const http = getAIFetch();
      for (const [i, book] of books.entries()) {
        if (cancelled) return;
        const fix = await proposeTitleFix(appService, http, ai, book).catch(() => null);
        if (cancelled) return;
        if (fix) setRows((r) => [...r, { ...fix, checked: true }]);
        setProgress({ done: i + 1, total: books.length });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, appService, ai]);

  const update = (i: number, patch: Partial<Row>) =>
    setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  const apply = async () => {
    const chosen = rows.filter((r) => r.checked && r.title.trim());
    setApplying(true);
    for (const r of chosen) {
      await saveBookEdit(
        envConfig,
        r.book,
        { title: r.title.trim(), author: r.author.trim() || r.book.author },
        !!user,
      ).catch((e) => console.warn('[title fixes] save failed', r.book.title, e));
    }
    setApplying(false);
    eventDispatcher.dispatch('toast', {
      type: 'info',
      message: _('Fixed {{count}} titles', { count: chosen.length }),
      timeout: 6000,
    });
    setOpen(false);
  };

  const label: Record<TitleFix['source'], string> = {
    openlibrary: 'Open Library',
    ai: _('AI guess'),
    'file name': _('File name'),
  };

  if (!open) return null;
  const busy = progress.done < progress.total;
  const field = 'input input-bordered eink-bordered input-xs w-full';
  return (
    <div className='modal modal-open' role='dialog'>
      <div className='modal-box bg-base-100 flex max-h-[85%] max-w-3xl flex-col rounded-2xl'>
        <h3 className='text-base-content mb-1 font-serif text-xl font-semibold'>
          {_('Fix file-name titles')}
        </h3>
        <p className='text-neutral-content mb-3 text-xs'>
          {busy
            ? _('Looking up {{done}} of {{total}}…', progress)
            : _('Untick or correct any that are wrong, then apply.')}
        </p>
        <ul className='-mx-2 flex-1 overflow-y-auto'>
          {rows.map((r, i) => (
            <li key={r.book.hash} className='flex items-start gap-3 rounded-lg px-2 py-2'>
              <input
                type='checkbox'
                className='checkbox checkbox-sm mt-1'
                checked={r.checked}
                onChange={(e) => update(i, { checked: e.target.checked })}
              />
              <div className='min-w-0 flex-1'>
                <p className='text-neutral-content truncate text-xs line-through'>
                  {r.book.title}
                  {r.book.author ? ` · ${r.book.author}` : ''}
                </p>
                <div className='mt-1 flex gap-2'>
                  <input
                    className={field}
                    value={r.title}
                    onChange={(e) => update(i, { title: e.target.value })}
                  />
                  <input
                    className={`${field} max-w-48`}
                    value={r.author}
                    placeholder={_('Author')}
                    onChange={(e) => update(i, { author: e.target.value })}
                  />
                </div>
              </div>
              <span
                className={`badge badge-sm mt-1 flex-none ${r.source === 'openlibrary' ? 'badge-success' : r.source === 'ai' ? 'badge-warning' : 'badge-ghost'}`}
              >
                {label[r.source]}
              </span>
            </li>
          ))}
        </ul>
        <div className='modal-action'>
          <button type='button' className='btn btn-ghost btn-sm' onClick={() => setOpen(false)}>
            {_('Cancel')}
          </button>
          <button
            type='button'
            className='btn btn-contrast btn-sm'
            disabled={busy || applying || !rows.some((r) => r.checked)}
            onClick={() => void apply()}
          >
            {_('Apply {{count}}', { count: rows.filter((r) => r.checked).length })}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TitleFixesDialog;
