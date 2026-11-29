import { useCallback, useEffect, useState } from 'react';
import { Book } from '@/types/book';
import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import {
  HardcoverClient,
  HardcoverSyncMapStore,
  createHardcoverTokenStore,
  isHardcoverConnected,
} from '@/services/hardcover';
import { BookRating, fetchRating, loadRating } from '@/services/enrichment/ratings';
import { BookDetails, fetchBookDetails, loadBookDetails } from '@/services/enrichment/details';
import {
  ManualRating,
  deleteManualRating,
  loadManualRatings,
  saveManualRating,
} from '@/services/enrichment/manualRatings';
import { readBookSample } from '@/services/enrichment/bookSample';
import { loadAddedReviews } from '@/services/enrichment/addedReviews';
import { typeFromCategories } from '@/services/enrichment/bookType';
import {
  BookMaterial,
  BookText,
  TextKind,
  loadTexts,
  saveText,
  writeText,
} from '@/services/enrichment/texts';
import { gatherCatalogueRecord } from '@/services/enrichment/openlibrary';
import { getAIFetch } from '@/services/ai/utils/httpFetch';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Everything the book page shows beyond the book file: Hardcover rating and
 * details, your own ratings, and the written texts. All of it is read from the
 * local store on open; network and AI calls happen only on the page's buttons.
 */
export const useBookEnrichment = (book: Book) => {
  const { appService, envConfig } = useEnv();
  const { settings } = useSettingsStore();
  const hardcoverReady = isHardcoverConnected(settings.hardcover);

  // undefined = not loaded yet, null = never fetched
  const [rating, setRating] = useState<BookRating | null | undefined>(undefined);
  const [details, setDetails] = useState<BookDetails | null>(null);
  const [manual, setManual] = useState<ManualRating[]>([]);
  const [texts, setTexts] = useState<Partial<Record<TextKind, BookText>>>({});
  const [busy, setBusy] = useState<'hardcover' | TextKind | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!appService) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await loadRating(appService, book.hash);
        const [m, t, d] = await Promise.all([
          loadManualRatings(appService, book.hash),
          loadTexts(appService, book.hash),
          r?.sourceId ? loadBookDetails(appService, r.sourceId) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setRating(r);
        setManual(m);
        setTexts(t);
        setDetails(d);
      } catch (e) {
        console.warn('[book page] could not read the enrichment store', e);
        if (!cancelled) setRating(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appService, book.hash]);

  /** Rating and details from Hardcover; `refresh` re-asks instead of using the store. */
  const fetchHardcover = useCallback(
    async (refresh: boolean) => {
      if (!appService || !isHardcoverConnected(settings.hardcover)) return;
      setBusy('hardcover');
      setError('');
      try {
        const client = new HardcoverClient(
          settings.hardcover,
          new HardcoverSyncMapStore(appService),
          createHardcoverTokenStore(envConfig),
        );
        const r = await fetchRating(appService, client, book, refresh);
        setRating(r);
        if (r.sourceId) setDetails(await fetchBookDetails(appService, client, r.sourceId, refresh));
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(null);
      }
    },
    [appService, envConfig, settings.hardcover, book],
  );

  const setManualRating = useCallback(
    async (source: string, value: number, count: number | null, url: string | null = null) => {
      if (!appService) return;
      const r: ManualRating = {
        bookHash: book.hash,
        source,
        rating: value,
        ratingsCount: count,
        url,
        updatedAt: Date.now(),
      };
      await saveManualRating(appService, r);
      setManual((prev) =>
        [...prev.filter((p) => p.source !== source), r].sort((a, b) =>
          a.source.localeCompare(b.source),
        ),
      );
    },
    [appService, book.hash],
  );

  const removeManualRating = useCallback(
    async (source: string) => {
      if (!appService) return;
      await deleteManualRating(appService, book.hash, source);
      setManual((prev) => prev.filter((p) => p.source !== source));
    },
    [appService, book.hash],
  );

  const generate = useCallback(
    async (kind: TextKind, material: Omit<BookMaterial, 'details'>) => {
      if (!appService) return;
      setBusy(kind);
      setError('');
      try {
        const found = await gatherCatalogueRecord(appService, getAIFetch(), book).catch(() => null);
        const t = await writeText(appService, settings.aiSettings, book.hash, kind, {
          ...material,
          details,
          found,
          bookType: typeFromCategories(book.tags),
          sample: kind === 'essay' ? await readBookSample(appService, book) : null,
          addedReviews:
            kind === 'reviews' ? await loadAddedReviews(appService, book.hash).catch(() => []) : [],
        });
        setTexts((prev) => ({ ...prev, [kind]: t }));
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(null);
      }
    },
    [appService, settings.aiSettings, book, details],
  );

  const editText = useCallback(
    async (kind: TextKind, text: string) => {
      if (!appService) return;
      const t: BookText = {
        bookHash: book.hash,
        kind,
        text,
        model: texts[kind]?.model ?? null,
        edited: true,
        updatedAt: Date.now(),
      };
      await saveText(appService, t);
      setTexts((prev) => ({ ...prev, [kind]: t }));
    },
    [appService, book.hash, texts],
  );

  return {
    hardcoverReady,
    aiReady: !!settings.aiSettings?.enabled,
    rating,
    details,
    manual,
    texts,
    busy,
    error,
    fetchHardcover,
    setManualRating,
    removeManualRating,
    generate,
    editText,
  };
};
