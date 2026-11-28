import { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { eventDispatcher } from '@/utils/event';
import { AuthorPage, loadAuthorPage, saveAuthorPage } from '@/services/enrichment/authorPages';

/** Your own page for the book's author, if you wrote one. */
export const useAuthorPage = (authorName: string) => {
  const { appService } = useEnv();
  const [page, setPage] = useState<AuthorPage | null>(null);

  useEffect(() => {
    if (!appService || !authorName.trim()) return;
    let cancelled = false;
    const load = async () => {
      try {
        const p = await loadAuthorPage(appService, authorName);
        if (!cancelled) setPage(p);
      } catch (e) {
        console.warn('[author page] load failed', e);
      }
    };
    void load();
    // A page saved from the Authors list shows here too.
    eventDispatcher.on('author-page-saved', load);
    return () => {
      cancelled = true;
      eventDispatcher.off('author-page-saved', load);
    };
  }, [appService, authorName]);

  const save = async (next: AuthorPage) => {
    if (!appService) return;
    await saveAuthorPage(appService, authorName, next);
    setPage(next);
  };

  return { page, save };
};
