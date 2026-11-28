// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const tauriFetch = vi.fn();
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: (...a: unknown[]) => tauriFetch(...a) }));

import { getCachedImageUrl, type CoverContext } from '@/services/bookService';

const ctxWith = (files: Map<string, ArrayBuffer>) =>
  ({
    appPlatform: 'tauri',
    localBooksDir: '/books',
    fs: {
      getPrefix: async () => '/cache',
      exists: async (p: string) => files.has(p),
      stats: async (p: string) => ({ size: files.get(p)?.byteLength ?? 0 }),
      writeFile: async (p: string, _b: string, c: ArrayBuffer) => void files.set(`/cache/${p}`, c),
      getImageURL: async (p: string) => `asset://${p}`,
      openFile: vi.fn(async () => {
        throw new Error('RemoteFile must not be used for a web image');
      }),
    },
  }) as unknown as CoverContext;

const jpeg = (bytes: number) => ({
  ok: true,
  status: 200,
  arrayBuffer: async () => new Uint8Array(bytes).buffer,
});

describe('getCachedImageUrl for a web image', () => {
  it('downloads with one GET (redirects followed) and stores the bytes', async () => {
    const files = new Map<string, ArrayBuffer>();
    tauriFetch.mockResolvedValueOnce(jpeg(5));
    const url = await getCachedImageUrl(
      ctxWith(files),
      'https://covers.openlibrary.org/b/id/1-M.jpg',
    );
    expect(url).toMatch(/^asset:\/\/\/cache\/img_[0-9a-f]{32}$/);
    expect([...files.values()][0]!.byteLength).toBe(5);
  });
  it('never stores an empty answer', async () => {
    const files = new Map<string, ArrayBuffer>();
    tauriFetch.mockResolvedValueOnce(jpeg(0));
    await expect(getCachedImageUrl(ctxWith(files), 'https://x.org/a.jpg')).rejects.toThrow(
      /empty/i,
    );
    expect(files.size).toBe(0);
  });
  it('refetches over an empty file left in the cache', async () => {
    const files = new Map<string, ArrayBuffer>();
    const first = await (async () => {
      tauriFetch.mockResolvedValueOnce(jpeg(3));
      return getCachedImageUrl(ctxWith(files), 'https://x.org/b.jpg');
    })();
    const key = first.replace('asset://', '');
    files.set(key, new ArrayBuffer(0));
    tauriFetch.mockResolvedValueOnce(jpeg(4));
    await getCachedImageUrl(ctxWith(files), 'https://x.org/b.jpg');
    expect(files.get(key)!.byteLength).toBe(4);
  });
});
