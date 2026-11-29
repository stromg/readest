/**
 * The kind of book, which decides the book page's two sections and which
 * reading help fits (a recap of the story, or the key points so far).
 */
export type BookType = 'fiction' | 'technical' | 'nonfiction' | 'memoir' | 'art';

export const BOOK_TYPES: BookType[] = ['fiction', 'technical', 'nonfiction', 'memoir', 'art'];

const FICTION = ['Sci-fi', 'Fantasy', 'Fiction'];
const TECHNICAL = ['Programming', 'Math'];
// Drawing and painting manuals: short pages about what they teach.
const ART = ['Art & design'];
const NONFICTION = [
  'Philosophy',
  'Psychology',
  'Economics',
  'History',
  'Science',
  'Health',
  'Self-help',
];

/**
 * The type the library's categories point to, or null when they don't agree
 * (or say nothing) and the model should tell from the material. Memoirs have
 * no category of their own, so they are always left to the model.
 */
export const typeFromCategories = (tags: string[] = []): BookType | null => {
  const has = (list: string[]) => tags.some((t) => list.includes(t));
  const kinds = [
    has(FICTION) && 'fiction',
    has(TECHNICAL) && 'technical',
    has(NONFICTION) && 'nonfiction',
    has(ART) && 'art',
  ].filter(Boolean) as BookType[];
  return kinds.length === 1 ? kinds[0]! : null;
};

/** The "Type: …" line the book-page text starts with, or null. */
export const parseTypeLine = (text: string): { type: BookType | null; rest: string } => {
  const m = text.match(/^\s*Type:\s*(\w+)\s*\n/i);
  const type = m && BOOK_TYPES.find((t) => t === m[1]!.toLowerCase());
  return { type: type ?? null, rest: m ? text.slice(m[0].length).trim() : text.trim() };
};
