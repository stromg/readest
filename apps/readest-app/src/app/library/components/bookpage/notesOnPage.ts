import * as CFI from 'foliate-js/epubcfi.js';
import type { BookNote } from '@/types/book';
import { nextBooknoteStamp } from '@/utils/booknoteStamp';

const byPlace = (a: BookNote, b: BookNote) => {
  try {
    return CFI.compare(a.cfi, b.cfi);
  } catch {
    return (a.page ?? 0) - (b.page ?? 0);
  }
};

/** A book's live bookmarks and marked text, each in reading order. */
export const bookPageNotes = (notes: BookNote[] = []) => {
  const live = notes.filter((n) => !n.deletedAt && n.cfi);
  return {
    bookmarks: live.filter((n) => n.type === 'bookmark').sort(byPlace),
    marks: live.filter((n) => n.type === 'annotation' && n.text?.trim()).sort(byPlace),
  };
};

/**
 * The notes with one marked as deleted, stamped the way the reader stamps a
 * deletion so it also wins over older copies when the book syncs.
 */
export const removeBookNote = (notes: BookNote[], id: string, now = Date.now()) =>
  notes.map((n) => (n.id === id ? { ...n, deletedAt: nextBooknoteStamp(n, now) } : n));
