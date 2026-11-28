// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AppService } from '@/types/system';
import type { Book } from '@/types/book';
import { moveBookFileToTrash } from '@/services/enrichment/trash';

const fakeFs = (files: string[]) => {
  const set = new Set(files);
  const dirs = new Set<string>();
  return {
    set,
    dirs,
    app: {
      exists: async (p: string) => set.has(p) || dirs.has(p),
      createDir: async (p: string) => void dirs.add(p),
      copyFile: async (src: string, _b: string, dst: string) => {
        if (!set.has(src)) throw new Error('no src');
        set.add(dst);
      },
      deleteFile: async (p: string) => void set.delete(p),
    } as unknown as AppService,
  };
};

describe('moveBookFileToTrash', () => {
  it('moves an in-place file into _deleted next to it', async () => {
    const fs = fakeFs(['/lib/readest/A.Book-Smith.2020.epub']);
    const to = await moveBookFileToTrash(fs.app, {
      filePath: '/lib/readest/A.Book-Smith.2020.epub',
    } as Book);
    expect(to).toBe('/lib/readest/_deleted/A.Book-Smith.2020.epub');
    expect([...fs.set]).toEqual(['/lib/readest/_deleted/A.Book-Smith.2020.epub']);
  });
  it('keeps both when a file of that name is already in _deleted', async () => {
    const fs = fakeFs(['/lib/X.epub', '/lib/_deleted/X.epub']);
    const to = await moveBookFileToTrash(fs.app, { filePath: '/lib/X.epub' } as Book);
    expect(to).toMatch(/^\/lib\/_deleted\/X \(\d+\)\.epub$/);
    expect(fs.set.has('/lib/_deleted/X.epub')).toBe(true);
  });
  it('does nothing for a book Readest stores itself', async () => {
    const fs = fakeFs([]);
    expect(await moveBookFileToTrash(fs.app, { filePath: undefined } as Book)).toBeNull();
  });
});
