import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import { pickRatingHit, type HardcoverRatingHit } from '@/services/enrichment/ratings';

const book = (title: string, author: string) =>
  ({ hash: 'h', title, author, format: 'EPUB', createdAt: 0, updatedAt: 0 }) as Book;

const hit = (title: string, authors: string[], usersCount: number): HardcoverRatingHit => ({
  bookId: usersCount,
  title,
  authors,
  releaseYear: null,
  rating: 4,
  ratingsCount: 10,
  usersCount,
  slug: null,
});

describe('pickRatingHit', () => {
  it('matches on main title and picks the most-read edition', () => {
    const hits = [
      hit('Little Women 2: Good Wives', ['Louisa May Alcott'], 1),
      hit('Little Women', ['Louisa May Alcott'], 48),
    ];
    expect(
      pickRatingHit(book('Little Women: Meg, Jo, Beth and Amy', 'Louisa May Alcott'), hits)
        ?.bookId,
    ).toBe(48);
  });

  it('rejects a hit by another author', () => {
    const hits = [hit('Emma', ['Someone Else'], 99)];
    expect(pickRatingHit(book('Emma', 'Jane Austen'), hits)).toBeNull();
  });

  it('rejects a hit whose title does not match', () => {
    const hits = [hit('Leviathan', ['Thomas Hobbes'], 500)];
    expect(pickRatingHit(book('Great Expectations', 'Charles Dickens'), hits)).toBeNull();
  });

  it('accepts any author when the book has none', () => {
    const hits = [hit('The Art of War', ['Sun Tzu'], 3)];
    expect(pickRatingHit(book('The Art of War', ''), hits)?.bookId).toBe(3);
  });
});
