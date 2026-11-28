import { describe, expect, it } from 'vitest';
import { toBookDetails } from '@/services/enrichment/details';
import {
  buildEssayPrompt,
  buildReviewSummaryPrompt,
  pickQuotes,
} from '@/services/enrichment/texts';

const raw = {
  title: 'Walden',
  slug: 'walden',
  description: ' A year by a pond. ',
  cached_tags: {
    Genre: [{ tag: 'Philosophy' }, { tag: 'Classics' }],
    Mood: [{ tag: 'Reflective' }, { tag: 'Inspiring' }],
  },
  list_books: [
    {
      list: {
        name: 'Classics to read',
        slug: 'besr',
        books_count: 23,
        likes_count: 11,
        user: { username: 'reader1' },
      },
    },
    { list: null },
  ],
  user_books: [
    {
      rating: 5,
      review_raw: 'One of the best philosophical books out there. A year in the woods.',
      likes_count: 3,
      user: { username: 'reader2' },
    },
    { rating: 4, review_raw: '   ', likes_count: 9, user: { username: 'empty' } },
  ],
};

describe('toBookDetails', () => {
  it('parses genres, lists with urls and non-empty reviews', () => {
    const d = toBookDetails(raw)!;
    expect(d.description).toBe('A year by a pond.');
    expect(d.genres).toEqual(['Philosophy', 'Classics']);
    expect(d.moods).toEqual(['Reflective', 'Inspiring']);
    expect(d.lists).toEqual([
      {
        name: 'Classics to read',
        booksCount: 23,
        likes: 11,
        url: 'https://hardcover.app/@reader1/lists/besr',
      },
    ]);
    expect(d.reviews.map((r) => r.user)).toEqual(['reader2']);
    expect(d.reviewsUrl).toBe('https://hardcover.app/books/walden/reviews');
  });

  it('returns null for a missing book', () => {
    expect(toBookDetails(null)).toBeNull();
  });
});

describe('pickQuotes', () => {
  it('cuts the first sentence verbatim from each review', () => {
    expect(pickQuotes(toBookDetails(raw))).toEqual([
      { text: 'One of the best philosophical books out there.', user: 'reader2', rating: 5 },
    ]);
  });
});

describe('prompts', () => {
  const base = { title: 'Walden', author: 'Henry David Thoreau', subjects: ['Philosophy'] };

  it('forbids invented facts and quotes', () => {
    const { system } = buildEssayPrompt({ ...base, details: null });
    expect(system).toMatch(/Never invent quotes/);
  });

  it('tells the model not to mention reviews when there are none', () => {
    const { prompt } = buildEssayPrompt({
      ...base,
      details: { ...toBookDetails(raw)!, reviews: [] },
    });
    expect(prompt).toMatch(/do not mention reviews/);
    expect(prompt).not.toMatch(/Review 1/);
  });

  it('passes the reviews and lists to the model when they exist', () => {
    const { prompt } = buildEssayPrompt({ ...base, details: toBookDetails(raw) });
    expect(prompt).toMatch(/Review 1 \(5\/5, 3 likes\)/);
    expect(prompt).toMatch(/"Classics to read"/);
    expect(buildReviewSummaryPrompt({ ...base, details: toBookDetails(raw) }).prompt).toMatch(
      /Review 1/,
    );
  });
});

describe('essay prompt with a catalogue record', () => {
  it('names the identified book and says the file title may be a file name', async () => {
    const { buildEssayPrompt } = await import('@/services/enrichment/texts');
    const { prompt } = buildEssayPrompt({
      title: 'Moby.Dick.Or.The.Whale',
      author: '',
      subjects: [],
      details: null,
      found: {
        title: 'Moby Dick: Or The Whale',
        authors: ['Design Studio Press'],
        year: '2012',
        publisher: 'Design Studio Press',
        pages: 160,
        description: '',
        subjects: ['Robots'],
        wikipedia: '',
      },
    });
    expect(prompt).toContain('Catalogue record (Open Library, Wikipedia)');
    expect(prompt).toContain('Moby Dick: Or The Whale');
    expect(prompt).toContain('Subjects: Robots');
    expect(prompt).toMatch(/file name/i);
  });
});
