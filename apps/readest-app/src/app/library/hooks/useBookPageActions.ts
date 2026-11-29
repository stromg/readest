import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import { eventDispatcher } from '@/utils/event';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import {
  HardcoverClient,
  HardcoverSyncMapStore,
  createHardcoverTokenStore,
  isHardcoverConnected,
} from '@/services/hardcover';
import { rateLibrary } from '@/services/enrichment/ratings';
import { enrichLibrary } from '@/services/enrichment/library';
import { categorizeLibrary, categoryShelves } from '@/services/enrichment/categories';
import { readBookshelves } from '@/services/bookshelves/state';
import { saveBookshelfDraft } from '@/services/bookshelves/persistence';

// One library run at a time, wherever it was started from.
let enrichRunning = false;

/**
 * fork: whole-library runs for the book pages (ratings, AI texts, categories),
 * started from Settings → AI → Book pages. Progress shows as toasts.
 */
export const useBookPageActions = () => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings } = useSettingsStore();

  const handleRateLibrary = async () => {
    if (!appService || !isHardcoverConnected(settings.hardcover)) return;
    const client = new HardcoverClient(
      settings.hardcover,
      new HardcoverSyncMapStore(appService),
      createHardcoverTokenStore(envConfig),
    );
    const books = useLibraryStore.getState().library;
    const toast = (message: string, timeout = 2000) =>
      eventDispatcher.dispatch('toast', { type: 'info', message, timeout });
    toast(_('Fetching ratings…'));
    let result;
    try {
      result = await rateLibrary(appService, client, books, (done, total) =>
        toast(_('Ratings {{done}} of {{total}}', { done, total })),
      );
    } catch (e) {
      console.warn('[ratings] library run failed', e);
      toast(_('Fetching ratings failed: {{error}}', { error: String(e) }), 8000);
      return;
    }
    const { rated, failed, skipped } = result;
    toast(
      _('Ratings done: {{rated}} fetched, {{skipped}} already had one, {{failed}} failed', {
        rated,
        skipped,
        failed,
      }),
      6000,
    );
  };

  const handleEnrichLibrary = async (mode: 'missing' | 'rewrite' | 'force' = 'missing') => {
    if (!appService || enrichRunning) return;
    enrichRunning = true;
    const client = isHardcoverConnected(settings.hardcover)
      ? new HardcoverClient(
          settings.hardcover,
          new HardcoverSyncMapStore(appService),
          createHardcoverTokenStore(envConfig),
        )
      : null;
    const ai = settings.aiSettings?.enabled ? settings.aiSettings : null;
    const toast = (message: string, timeout = 60000) =>
      eventDispatcher.dispatch('toast', { type: 'info', message, timeout });
    try {
      const r = await enrichLibrary(
        appService,
        client,
        ai,
        useLibraryStore.getState().library,
        ({ done, total, title }) => {
          if (!title) return;
          console.warn(`[enrich] ${done + 1}/${total} ${title}`);
          toast(_('Enriching {{done}} of {{total}}: {{title}}', { done: done + 1, total, title }));
        },
        undefined,
        { rewrite: mode === 'rewrite', force: mode === 'force', http: getAIFetch() },
      );
      console.warn('[enrich] done', r);
      toast(
        _(
          'Library enriched: {{rated}} rated, {{essays}} essays, {{summaries}} review summaries, {{failed}} failed',
          r,
        ),
        0,
      );
    } catch (e) {
      console.warn('[enrich] library run failed', e);
      toast(_('Enriching failed: {{error}}', { error: String(e) }), 0);
    } finally {
      enrichRunning = false;
    }
  };

  const handleCategorize = async () => {
    const ai = settings.aiSettings;
    if (!appService || enrichRunning || !ai?.enabled) return;
    enrichRunning = true;
    const toast = (message: string, timeout = 60000) =>
      eventDispatcher.dispatch('toast', { type: 'info', message, timeout });
    try {
      const store = useLibraryStore.getState();
      const r = await categorizeLibrary(
        appService,
        ai,
        store.library,
        (done, total, title) =>
          title &&
          toast(_('Sorting {{done}} of {{total}}: {{title}}', { done: done + 1, total, title })),
      );
      await store.updateBooks(envConfig, r.changed);
      const inUse = [...new Set(useLibraryStore.getState().library.flatMap((b) => b.tags ?? []))];
      const base = readBookshelves(useSettingsStore.getState().settings);
      const added = categoryShelves(base, inUse);
      if (added.length) await saveBookshelfDraft(envConfig, base, [...base, ...added]);
      toast(
        _('Library sorted: {{categorized}} books, {{shelves}} new shelves, {{failed}} failed', {
          categorized: r.categorized,
          shelves: added.length,
          failed: r.failed,
        }),
        0,
      );
    } catch (e) {
      console.warn('[categories] run failed', e);
      toast(_('Sorting failed: {{error}}', { error: String(e) }), 0);
    } finally {
      enrichRunning = false;
    }
  };

  return {
    canRate: isHardcoverConnected(settings.hardcover),
    canWrite: !!settings.aiSettings?.enabled,
    rateLibrary: handleRateLibrary,
    enrichLibrary: handleEnrichLibrary,
    categorize: handleCategorize,
  };
};
