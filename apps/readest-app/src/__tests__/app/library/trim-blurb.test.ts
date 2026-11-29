import { describe, expect, it } from 'vitest';
import {
  cleanOpenLibraryText,
  pickBlurb,
  trimBlurb,
} from '@/app/library/components/bookpage/trimBlurb';

describe('book file descriptions cut off mid-sentence', () => {
  it('end at the last full sentence', () => {
    expect(trimBlurb('<p>Ask yourself.</p><p>Have you spent money on logos, but...</p>')).toBe(
      '<p>Ask yourself.',
    );
    expect(trimBlurb('Do you want out? Then read on and…')).toBe('Do you want out?');
    expect(trimBlurb('He said “go.” And then she…')).toBe('He said “go.”');
  });

  it('stay as they are when they end properly or have no full sentence', () => {
    expect(trimBlurb('<p>A whole description.</p>')).toBe('<p>A whole description.</p>');
    expect(trimBlurb('Only half a sentence...')).toBe('Only half a sentence...');
  });
});

describe('which description the book page shows', () => {
  it("takes the file's own first, then Hardcover's, then Open Library's", () => {
    expect(pickBlurb({ file: '<p>File.</p><p>More.</p>', hardcover: 'HC.' })).toEqual({
      source: 'file',
      text: 'File.\n\nMore.',
    });
    expect(pickBlurb({ file: '<p> </p>', hardcover: 'HC.', openLibrary: 'OL.' })).toEqual({
      source: 'hardcover',
      text: 'HC.',
    });
    expect(pickBlurb({ openLibrary: 'OL.' })).toEqual({ source: 'openlibrary', text: 'OL.' });
    expect(pickBlurb({})).toBeNull();
  });

  it("drops Open Library's notes and keeps link text", () => {
    const raw =
      'A guide to [Python](https://python.org) for beginners. ([source][1])\n\n----------\nContains:\n- Part one\n\n[1]: https://example.com';
    expect(cleanOpenLibraryText(raw)).toBe('A guide to Python for beginners.');
  });
});

describe('blurb length', () => {
  it('keeps a long description to about 150 words, ending at a sentence', async () => {
    const { shortenToWords } = await import('@/app/library/components/bookpage/trimBlurb');
    const sentence = 'This sentence has exactly eight words in it. ';
    const text = shortenToWords(sentence.repeat(40));
    expect(text.split(/\s+/).length).toBeLessThanOrEqual(150);
    expect(text.endsWith('it.')).toBe(true);
    expect(shortenToWords('One very long first sentence without end')).toBe(
      'One very long first sentence without end',
    );
  });
});
