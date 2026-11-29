// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { AISettings } from '@/services/ai/types';
import type { BookDoc } from '@/libs/document';

vi.mock('ai', () => ({ generateText: vi.fn() }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import {
  bookChapters,
  chapterAt,
  chapterText,
  soFarMode,
  lastSoFar,
  storedSoFar,
  unsummarizedChapters,
  writeSoFar,
} from '@/services/enrichment/soFar';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};

const ai = {
  enabled: true,
  provider: 'openrouter',
  openrouterApiKey: 'k',
  openrouterModel: 'haiku',
} as unknown as AISettings;

const words = (tag: string) => Array.from({ length: 80 }, (_, i) => `${tag}${i}`).join(' ');

/** A book of five sections: a title page and chapters at sections 1, 2 and 4. */
const doc = () => {
  const texts = ['Title', words('one'), words('two'), words('twob'), words('three')];
  return {
    toc: [
      { id: 1, label: 'One', href: 's1.xhtml' },
      { id: 2, label: 'Two', href: 's2.xhtml#start' },
      { id: 3, label: 'Three', href: 's4.xhtml' },
    ],
    sections: texts.map((t, i) => ({
      id: `s${i}.xhtml`,
      linear: 'yes',
      createDocument: async () => {
        const body = document.createElement('body');
        body.textContent = t;
        return { body };
      },
    })),
    splitTOCHref: (href: string) => [href.split('#')[0]!, href.split('#')[1] ?? null],
  } as unknown as BookDoc;
};

describe('so far', () => {
  it('picks the recap by book type', () => {
    expect(soFarMode('fiction')).toBe('story');
    expect(soFarMode('memoir')).toBe('story');
    expect(soFarMode('technical')).toBe('points');
    expect(soFarMode(null)).toBe('points');
  });

  it('turns the table of contents into chapters that run to the next one', () => {
    const chapters = bookChapters(doc());
    expect(chapters).toEqual([
      { label: 'One', start: 1, end: 1 },
      { label: 'Two', start: 2, end: 3 },
      { label: 'Three', start: 4, end: 4 },
    ]);
    expect(chapterAt(chapters, 3)).toBe(1);
    expect(chapterAt(chapters, 0)).toBe(-1);
  });

  it('reads a PDF outline by page index and its text layer with spaces', async () => {
    const pages = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      createDocument: async () => {
        const body = document.createElement('body');
        body.innerHTML = `<div class="textLayer"><span>end${i}</span><span>start${i}</span></div>`;
        return { body };
      },
    }));
    const pdf = {
      toc: [
        { id: 1, label: 'Intro', href: '"a"', index: 0 },
        { id: 2, label: 'Day one', href: '"b"', index: 10 },
        { id: 3, label: 'Day two', href: '"c"', index: 40 },
      ],
      sections: pages,
      splitTOCHref: async () => [null, null],
    } as unknown as BookDoc;
    const chapters = bookChapters(pdf);
    expect(chapters[1]).toEqual({ label: 'Day one', start: 10, end: 39 });
    expect(await chapterText(pdf, chapters[0]!)).toContain('end0 start0 end1');

    // Without an outline, pages go in runs of 20.
    const bare = bookChapters({ ...pdf, toc: [] } as unknown as BookDoc);
    expect(bare).toHaveLength(5);
    expect(bare[0]).toEqual({ label: 'Pages 1–20', start: 0, end: 19 });
  });

  it('sends nothing past the chosen chapter and summarizes each chapter once', async () => {
    const app = await fakeAppService();
    const book = doc();
    const chapters = bookChapters(book);
    const gen = vi.mocked(generateText);
    gen.mockImplementation((async ({ prompt }: { prompt: string }) => ({
      text: prompt.startsWith('From these')
        ? 'RECAP'
        : `sum of ${prompt.split('Part: ')[1]?.split('\n')[0]}`,
    })) as never);

    expect(await unsummarizedChapters(app, 'h', chapters, 1, 'story')).toHaveLength(2);
    expect(await writeSoFar(app, ai, 'h', book, chapters, 1, 'story')).toBe('RECAP');
    const prompts = gen.mock.calls.map((c) => (c[0] as { prompt: string }).prompt);
    expect(prompts).toHaveLength(3);
    expect(prompts.join(' ')).toContain('twob79');
    expect(prompts.join(' ')).not.toContain('three0');

    gen.mockClear();
    await writeSoFar(app, ai, 'h', book, chapters, 2, 'story');
    const next = gen.mock.calls.map((c) => (c[0] as { prompt: string }).prompt);
    // Only chapter Three is new, then the recap; One and Two come from the store.
    expect(next).toHaveLength(2);
    expect(next[1]).toContain('sum of One');
    expect(await unsummarizedChapters(app, 'h', chapters, 2, 'story')).toHaveLength(0);

    gen.mockClear();
    expect(await writeSoFar(app, ai, 'h', book, chapters, 2, 'story')).toBe('RECAP');
    expect(gen).not.toHaveBeenCalled();
    // The book page shows a saved recap without asking for one.
    expect(await storedSoFar(app, 'h', chapters, 2, 'story')).toBe('RECAP');
    expect(await storedSoFar(app, 'h', chapters, 0, 'story')).toBeNull();
    // and the last one asked for, with its chapter, before the book is opened
    expect(await lastSoFar(app, 'h')).toEqual({ chapter: 'Three', text: 'RECAP' });
    expect(await lastSoFar(app, 'other')).toBeNull();
  });
});
