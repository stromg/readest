// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import type { AISettings } from '@/services/ai/types';

vi.mock('ai', () => ({ generateText: vi.fn() }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import { hasFileNameTitle, proposeTitleFix } from '@/services/enrichment/titleFixes';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};
const book = (title: string, author = '') => ({ hash: 'h', title, author }) as unknown as Book;
const json = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
const ai = {
  enabled: true,
  provider: 'openrouter',
  openrouterApiKey: 'k',
  openrouterModel: 'm',
} as unknown as AISettings;

const prideAndPrejudice = {
  key: '/works/OL1W',
  title: 'Pride and Prejudice',
  author_name: ['Jane Austen'],
};
// Open Library answers the AI's title/author, not the junk file name.
const http = vi.fn(async (url: string) =>
  json({ docs: url.includes('Austen') ? [prideAndPrejudice] : [] }),
) as unknown as typeof fetch;

describe('title fixes', () => {
  it('only touches titles that are still file names', () => {
    expect(hasFileNameTitle(book('Pride.And.Prejudice-Scanner'))).toBe(true);
    expect(hasFileNameTitle(book('Pride and Prejudice'))).toBe(false);
  });

  it('uses Open Library when the file name finds the book', async () => {
    const app = await fakeAppService();
    const fix = await proposeTitleFix(app, http, ai, book('Pride.And.Prejudice-Austen'));
    expect(fix).toMatchObject({
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      source: 'openlibrary',
    });
    expect(generateText).not.toHaveBeenCalled();
  });

  it('asks the AI once when the name has a junk author, then checks its answer on Open Library', async () => {
    const app = await fakeAppService();
    vi.mocked(generateText).mockResolvedValue({
      text: '{"title": "Pride and Prejudice", "author": "Jane Austen"}',
    } as never);
    const b = book('Pride.And.Prejudice-Scanner');
    expect(await proposeTitleFix(app, http, ai, b)).toMatchObject({
      author: 'Jane Austen',
      source: 'openlibrary',
    });
    await proposeTitleFix(app, http, ai, b);
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it('keeps an unconfirmed AI guess marked as a guess, and cleans the name without AI', async () => {
    const app = await fakeAppService();
    vi.mocked(generateText).mockResolvedValue({
      text: '{"title": "Wuthering Heights", "author": "Emily Bronte"}',
    } as never);
    expect(await proposeTitleFix(app, http, ai, book('Wuthering.Heights'))).toMatchObject({
      title: 'Wuthering Heights',
      author: 'Emily Bronte',
      source: 'ai',
    });
    expect(
      await proposeTitleFix(app, http, undefined, book('The.Secret.Garden-Burnett')),
    ).toMatchObject({
      title: 'The Secret Garden',
      author: 'Burnett',
      source: 'file name',
    });
  });

  it('never takes a title-only Open Library hit for a book with no author', async () => {
    const app = await fakeAppService();
    vi.mocked(generateText).mockResolvedValue({ text: 'UNKNOWN' } as never);
    const anyBook = vi.fn(async () =>
      json({
        docs: [
          {
            key: '/works/X',
            title: 'The Strange Case of Dr Jekyll and Mr Hyde',
            author_name: ['R. L. Stevenson'],
          },
        ],
      }),
    ) as unknown as typeof fetch;
    expect(await proposeTitleFix(app, anyBook, ai, book('Dr.Jekyll.And.Mr.Hyde'))).toMatchObject({
      title: 'Dr Jekyll And Mr Hyde',
      source: 'file name',
    });
  });
});
