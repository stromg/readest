import React, { useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { Book } from '@/types/book';
import { AppService } from '@/types/system';
import { BookDoc, DocumentLoader } from '@/libs/document';
import { getAIFetch } from '@/services/ai/utils/httpFetch';
import { loadTexts } from '@/services/enrichment/texts';
import { BookType, BOOK_TYPES, typeFromCategories } from '@/services/enrichment/bookType';
import {
  activeModel,
  fetchOpenRouterPrices,
  ModelPrice,
  priceFor,
} from '@/services/enrichment/modelCost';
import {
  bookChapters,
  Chapter,
  chapterAt,
  chaptersWords,
  soFarCost,
  soFarMode,
  lastSoFar,
  saveLast,
  LastSoFar,
  storedSoFar,
  unsummarizedChapters,
  writeSoFar,
} from '@/services/enrichment/soFar';
import { RichText } from './TextBlock';

/** The type to recap a book as: what the book page judged, else its categories. */
const bookTypeOf = async (appService: AppService, book: Book): Promise<BookType | null> => {
  const stored = (await loadTexts(appService, book.hash).catch(() => null))?.booktype?.text;
  return BOOK_TYPES.find((t) => t === stored) ?? typeFromCategories(book.tags);
};

/** A recap, headed by the chapter it runs up to. */
const Recap: React.FC<{ chapter: string; text: string }> = ({ chapter, text }) => {
  const _ = useTranslation();
  return (
    <div>
      <p className='text-base-content/70 mb-2 text-xs font-semibold uppercase tracking-wide'>
        {_('Up to and including {{chapter}}', { chapter })}
      </p>
      <div className='text-base-content font-serif text-[15px] leading-relaxed'>
        <RichText text={text} />
      </div>
    </div>
  );
};

const usd = (n: number) => (n < 0.01 ? '< $0.01' : `$${n.toFixed(2)}`);

interface Opened {
  doc: BookDoc;
  chapters: Chapter[];
  /** The chapter of your last reading position, or -1. */
  here: number;
}

/**
 * fork: "Story so far" (fiction, memoir) or "Key points so far" (other books)
 * on the book page. You confirm the last chapter you've finished, since a
 * reader who jumps around isn't always at their furthest point; only text up
 * to it is sent.
 */
const SoFar: React.FC<{ book: Book; asked?: number }> = ({ book, asked = 0 }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const settings = useSettingsStore((s) => s.settings);
  const ai = settings.aiSettings;
  const [type, setType] = useState<BookType | null>(null);
  const [opened, setOpened] = useState<Opened | 'opening' | 'failed' | null>(null);
  const [upto, setUpto] = useState(0);
  const [todo, setTodo] = useState<{ chapters: number; words: number } | null>(null);
  const [price, setPrice] = useState<ModelPrice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<LastSoFar | null>(null);
  const mode = soFarMode(type);
  const ready = opened && typeof opened === 'object' ? opened : null;

  useEffect(() => {
    if (!appService) return;
    void bookTypeOf(appService, book).then(setType);
    // The recap you last asked for shows before the book is opened.
    void lastSoFar(appService, book.hash).then(setLast);
  }, [appService, book]);

  useEffect(() => {
    const model = ai?.enabled ? activeModel(ai) : null;
    if (!ready || !appService || !model || model.local || ai?.provider !== 'openrouter') return;
    fetchOpenRouterPrices(appService, getAIFetch())
      .then((p) => setPrice(priceFor(p, model.id)))
      .catch(() => setPrice(null));
  }, [ready, appService, ai]);

  useEffect(() => {
    if (!appService || !ready) return;
    let cancelled = false;
    setTodo(null);
    setResult(null);
    // A recap written before for this chapter shows at once, with no call.
    void storedSoFar(appService, book.hash, ready.chapters, upto, mode).then((text) => {
      if (cancelled || !text) return;
      setResult(text);
      // a saved recap you pick becomes the one the page shows next time
      void saveLast(appService, book.hash, ready.chapters[upto]?.label ?? '', text, null);
    });
    void unsummarizedChapters(appService, book.hash, ready.chapters, upto, mode).then(
      async (list) => {
        const words = await chaptersWords(ready.doc, list);
        if (!cancelled) setTodo({ chapters: list.length, words });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [appService, book.hash, ready, upto, mode]);

  // The book file is opened only when asked: it can be large.
  const open = async () => {
    if (!appService) return;
    setOpened('opening');
    try {
      const { file } = await appService.loadBookContent(book);
      const { book: doc } = await new DocumentLoader(file).open();
      const chapters = bookChapters(doc);
      const location = (await appService.loadBookConfig(book, settings).catch(() => null))
        ?.location;
      const section = location ? (doc.resolveCFI?.(location)?.index ?? -1) : -1;
      const here = chapterAt(chapters, section);
      // The chapter you are in is usually not finished: suggest the one before it.
      setUpto(Math.max(0, here - 1));
      setOpened({ doc, chapters, here });
    } catch (e) {
      console.warn('[so far] could not open', book.title, e);
      setOpened('failed');
    }
  };

  // The button by Start reading opens the book here too.
  useEffect(() => {
    if (asked && !opened) void open();
  }, [asked]);

  const run = async () => {
    if (!appService || !ready || !ai) return;
    setError(null);
    setResult(null);
    try {
      const text = await writeSoFar(
        appService,
        ai,
        book.hash,
        ready.doc,
        ready.chapters,
        upto,
        mode,
        (d, t) => setBusy(`${d} / ${t}`),
      );
      setResult(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const title = mode === 'story' ? _('Story so far') : _('Key points so far');

  if (!ai?.enabled) return null;
  if (!opened || opened === 'opening') {
    return (
      <div className='flex flex-col gap-4'>
        {last && <Recap chapter={last.chapter} text={last.text} />}
        <div>
          <button
            type='button'
            className='btn btn-ghost btn-sm eink-bordered'
            disabled={opened === 'opening'}
            onClick={() => void open()}
          >
            {opened === 'opening'
              ? _('Opening the book…')
              : last
                ? _('Another chapter…')
                : `${title}…`}
          </button>
        </div>
      </div>
    );
  }
  if (opened === 'failed' || !ready || !ready.chapters.length) {
    return <p className='text-sm'>{_('This book has no chapters to go by.')}</p>;
  }

  const cost = todo && price ? soFarCost(price, todo.words, todo.chapters) : null;
  const costNote = !todo
    ? _('Counting…')
    : result
      ? _('Saved recap, nothing is sent.')
      : todo.chapters === 0
        ? _('Chapters are summarized already; only the recap is written (< $0.01).')
        : [
            _('{{n}} new chapters to summarize', { n: todo.chapters }),
            _('{{n}} words', { n: todo.words.toLocaleString() }),
            cost != null && `≈ ${usd(cost)}`,
          ]
            .filter(Boolean)
            .join(' · ');

  return (
    <div className='flex flex-col gap-4'>
      <label className='flex flex-col gap-1 text-sm'>
        <span>{_("The last chapter you've finished")}</span>
        <select
          className='select select-bordered eink-bordered select-sm w-full sm:max-w-md'
          value={upto}
          disabled={!!busy}
          onChange={(e) => {
            setUpto(Number(e.target.value));
            setResult(null);
          }}
        >
          {ready.chapters.map((c, i) => (
            <option key={`${c.start}-${c.end}`} value={i}>
              {c.label}
              {i === ready.here ? ` (${_("you're here")})` : ''}
            </option>
          ))}
        </select>
        <span className='text-base-content/70 text-xs'>
          {_('Nothing after this chapter is sent.')} {costNote}
        </span>
      </label>
      <div>
        <button
          type='button'
          className='btn btn-contrast btn-sm'
          disabled={!!busy || !todo || !!result}
          onClick={() => void run()}
        >
          {busy ? `${_('Summarizing')} ${busy}` : title}
        </button>
      </div>
      {error && <p className='text-error text-sm'>{error}</p>}
      {result && <Recap chapter={ready.chapters[upto]?.label ?? ''} text={result} />}
    </div>
  );
};

export default SoFar;
