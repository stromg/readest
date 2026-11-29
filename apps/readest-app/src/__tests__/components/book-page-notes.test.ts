import { describe, expect, it } from 'vitest';
import type { BookNote } from '@/types/book';
import { bookPageNotes, removeBookNote } from '@/app/library/components/bookpage/notesOnPage';

const note = (id: string, type: BookNote['type'], cfi: string, extra: Partial<BookNote> = {}) =>
  ({ id, type, cfi, note: '', createdAt: 0, updatedAt: 0, ...extra }) as BookNote;

describe('bookmarks and marked text on the book page', () => {
  it('splits them, drops deleted ones and empty marks, and keeps reading order', () => {
    const { bookmarks, marks } = bookPageNotes([
      note('m2', 'annotation', 'epubcfi(/6/8!/4/2/1:0)', { text: 'later' }),
      note('b1', 'bookmark', 'epubcfi(/6/4!/4/2/1:0)'),
      note('m1', 'annotation', 'epubcfi(/6/4!/4/6/1:0)', { text: 'earlier' }),
      note('gone', 'annotation', 'epubcfi(/6/2!/4/2/1:0)', { text: 'x', deletedAt: 1 }),
      note('blank', 'annotation', 'epubcfi(/6/2!/4/2/1:0)', { text: '  ' }),
      note('ex', 'excerpt', 'epubcfi(/6/2!/4/2/1:0)', { text: 'copied' }),
    ]);
    expect(bookmarks.map((n) => n.id)).toEqual(['b1']);
    expect(marks.map((n) => n.id)).toEqual(['m1', 'm2']);
  });

  it('removes one with a deletion stamp newer than its last change', () => {
    const notes = [
      note('a', 'annotation', 'epubcfi(/6/4!/4/2/1:0)', { text: 'keep', updatedAt: 5 }),
      note('b', 'annotation', 'epubcfi(/6/4!/4/4/1:0)', { text: 'drop', updatedAt: 9000 }),
    ];
    const after = removeBookNote(notes, 'b', 100);
    expect(after[0]!.deletedAt).toBeUndefined();
    expect(after[1]!.deletedAt).toBe(9001);
    expect(bookPageNotes(after).marks.map((n) => n.id)).toEqual(['a']);
  });
});
