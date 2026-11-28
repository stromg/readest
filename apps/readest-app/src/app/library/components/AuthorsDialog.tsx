import React, { useEffect, useMemo, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import { eventDispatcher } from '@/utils/event';
import {
  AuthorEntry,
  AuthorPage,
  AuthorStatus,
  draftAuthorPage,
  listAuthorStatuses,
  loadAuthorPage,
  saveAuthorPage,
} from '@/services/enrichment/authorPages';
import { formatTitle } from '@/utils/book';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import { useSettingsStore } from '@/store/settingsStore';
import { fetchAuthorProfile, fetchAuthorWorks } from '@/services/enrichment/openlibrary';
import AuthorPageEditor from './bookpage/AuthorPageEditor';

const ORDER: AuthorStatus[] = ['ai', 'unchecked', 'source', 'page'];

/** Every author in the library and how much the book pages know, weakest first. */
const AuthorsDialog: React.FC = () => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const library = useLibraryStore((s) => s.library);
  const languages = useSettingsStore((s) => s.settings.bookLanguages);
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AuthorEntry[]>([]);
  const [editing, setEditing] = useState<{ key: string; page: AuthorPage } | null>(null);

  useEffect(() => {
    const show = () => setOpen(true);
    eventDispatcher.on('show-authors', show);
    return () => eventDispatcher.off('show-authors', show);
  }, []);

  const booksBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const b of library) {
      const a = b.author?.trim();
      if (!a || b.deletedAt) continue;
      m.set(a, [...(m.get(a) ?? []), formatTitle(b.title)]);
    }
    return m;
  }, [library]);

  const refresh = () => {
    if (!appService) return;
    listAuthorStatuses(appService, [...booksBy.keys()])
      .then((list) =>
        setEntries(
          list.sort(
            (a, b) =>
              ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name),
          ),
        ),
      )
      .catch((e) => console.warn('[authors] list failed', e));
  };
  useEffect(() => {
    if (open) refresh();
  }, [open, booksBy]);

  const edit = async (e: AuthorEntry) => {
    if (!appService) return;
    let page = await loadAuthorPage(appService, e.name);
    if (!page) {
      // Same start as the book page: Open Library's books and photo (stored answers).
      const http = getAIFetch();
      const profile = e.olKey
        ? await fetchAuthorProfile(appService, http, e.olKey).catch(() => null)
        : null;
      const works = e.olKey
        ? await fetchAuthorWorks(appService, http, e.olKey, '', languages).catch(() => [])
        : [];
      page = draftAuthorPage(e.name, {
        bio: e.bio || profile?.bio || '',
        photo: profile?.photoUrl ?? null,
        born: profile?.born,
        died: profile?.died,
        works,
        library,
      });
    }
    setEditing({ key: e.name, page });
  };

  const label: Record<AuthorStatus, string> = {
    ai: _('Needs a look'),
    unchecked: _('Not looked up'),
    source: _('From a source'),
    page: _('Your page'),
  };

  if (!open) return null;
  return (
    <>
      <div className='modal modal-open' role='dialog'>
        <div className='modal-box bg-base-100 flex max-h-[85%] max-w-xl flex-col rounded-2xl'>
          <h3 className='text-base-content mb-1 font-serif text-xl font-semibold'>
            {_('Authors')}
          </h3>
          <p className='text-neutral-content mb-3 text-xs'>
            {_('"Needs a look": no source was found, so the bio is from the AI or missing.')}
          </p>
          <ul className='-mx-2 flex-1 overflow-y-auto'>
            {entries.map((e) => (
              <li key={e.name}>
                <button
                  type='button'
                  className='hover:bg-base-200 flex w-full items-center gap-3 rounded-lg px-2 py-2 text-start'
                  onClick={() => void edit(e)}
                >
                  <span className='text-base-content min-w-0 flex-1 truncate text-sm'>
                    {e.name}
                    <span className='text-neutral-content ms-2 text-xs'>
                      {booksBy.get(e.name)?.length ?? 0}
                    </span>
                  </span>
                  <span
                    className={`badge badge-sm ${e.status === 'ai' ? 'badge-warning' : e.status === 'page' ? 'badge-success' : 'badge-ghost'}`}
                  >
                    {label[e.status]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className='modal-action'>
            <button type='button' className='btn btn-ghost btn-sm' onClick={() => setOpen(false)}>
              {_('Close')}
            </button>
          </div>
        </div>
      </div>
      {editing && appService && (
        <AuthorPageEditor
          initial={editing.page}
          onSave={async (p) => {
            await saveAuthorPage(appService, editing.key, p);
            eventDispatcher.dispatch('author-page-saved');
            refresh();
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
};

export default AuthorsDialog;
