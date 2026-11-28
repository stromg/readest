import { createContext, useContext } from 'react';
import type { Book } from '@/types/book';

/** The files of the book behind each grid card, best format first (see groupEditions). */
export const EditionsContext = createContext<(hash: string) => Book[]>(() => []);

export const useBookEditions = (hash: string) => useContext(EditionsContext)(hash);

export const useBookFormats = (hash: string) =>
  useBookEditions(hash).map((b) => String(b.format).toUpperCase());
