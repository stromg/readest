// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import { findEditions } from '@/services/enrichment/editions';

const b = (hash: string, title: string, author: string, format: string, deletedAt?: number) =>
  ({ hash, title, author, format, deletedAt }) as unknown as Book;

describe('findEditions', () => {
  const lib = [
    b('pdf', 'Island of Doctor Moreau', 'H. G. Wells', 'PDF'),
    b('epub', 'Island of Doctor Moreau: A Novel', 'H. G. Wells', 'EPUB'),
    b('ya', 'The Island of Doctor Moreau', 'Mary Shelley', 'EPUB'),
    b('gone', 'Island of Doctor Moreau', 'H. G. Wells', 'MOBI', 1),
  ];
  it('groups files of the same title and author, best format first', () => {
    expect(findEditions(lib[0]!, lib).map((e) => e.hash)).toEqual(['epub', 'pdf']);
  });
  it('keeps a different author with a similar title apart', () => {
    expect(findEditions(lib[2]!, lib).map((e) => e.hash)).toEqual(['ya']);
  });
  it('matches a file without an author on the title alone', () => {
    const noAuthor = b('na', 'Island of Doctor Moreau', '', 'AZW3');
    expect(findEditions(noAuthor, [...lib, noAuthor]).map((e) => e.hash)).toEqual([
      'epub',
      'na',
      'pdf',
    ]);
  });
});

describe('groupEditions', () => {
  it('keeps one book per title and author, best format, and lists the formats', async () => {
    const { groupEditions } = await import('@/services/enrichment/editions');
    const lib = [
      b('m-pdf', 'Island of Doctor Moreau', 'H. G. Wells', 'PDF'),
      b('m-epub', 'Island of Doctor Moreau: A Novel', 'H. G. Wells', 'EPUB'),
      b('ya', 'The Island of Doctor Moreau', 'Mary Shelley', 'EPUB'),
      b('other', 'White Fang', 'Jack London', 'EPUB'),
    ];
    const g = groupEditions(lib);
    expect(lib.filter((x) => g.isPrimary(x)).map((x) => x.hash)).toEqual(['m-epub', 'ya', 'other']);
    expect(g.formatsOf('m-epub')).toEqual(['EPUB', 'PDF']);
    expect(g.formatsOf('ya')).toEqual(['EPUB']);
  });
  it('joins a file without author to the one same-title book that has an author', async () => {
    const { groupEditions } = await import('@/services/enrichment/editions');
    const lib = [b('a', 'White Fang', 'Jack London', 'PDF'), b('n', 'White Fang', '', 'EPUB')];
    const g = groupEditions(lib);
    expect(lib.filter((x) => g.isPrimary(x)).map((x) => x.hash)).toEqual(['n']);
    expect(g.formatsOf('n')).toEqual(['EPUB', 'PDF']);
  });
});
