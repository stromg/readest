import { describe, expect, it } from 'vitest';
import {
  buildEssayPrompt,
  buildReviewSummaryPrompt,
  resolveCitations,
  reviewSources,
  type BookMaterial,
} from '@/services/enrichment/texts';

const material = (over: Partial<BookMaterial> = {}): BookMaterial => ({
  title: 'Middlemarch',
  author: 'George Eliot',
  subjects: [],
  details: {
    description: '',
    genres: [],
    moods: [],
    lists: [],
    reviews: [{ rating: 4, text: 'Quiet and gorgeous.', likes: 3, user: 'anna' }],
    reviewsUrl: 'https://hardcover.app/books/middlemarch/reviews',
  },
  found: {
    title: 'Middlemarch',
    authors: ['George Eliot'],
    year: '2023',
    publisher: '',
    pages: 160,
    description: '',
    subjects: [],
    wikipedia: '',
    reception: {
      text: 'It won the Booker Prize.',
      url: 'https://en.wikipedia.org/wiki/Middlemarch#Reception',
    },
  },
  ...over,
});

describe('book page prompts', () => {
  it('asks for the section pair of the book type, with the contents and opening as evidence', () => {
    const { prompt } = buildEssayPrompt(
      material({ bookType: 'fiction', sample: { toc: ['One', 'Two'], opening: 'They spin.' } }),
    );
    expect(prompt).toContain('Book type: fiction');
    expect(prompt).toContain('"Premise" and "Reading experience"');
    expect(prompt).toContain('Table of contents:\nOne\nTwo');
    expect(prompt).toContain('They spin.');
    expect(buildEssayPrompt(material()).prompt).toContain('Book type: unknown, infer it');
  });

  it('gives each reader review and the Wikipedia reception an id to cite', () => {
    expect(reviewSources(material()).map((s) => s.id)).toEqual(['h1', 'w1']);
    expect(buildReviewSummaryPrompt(material()).prompt).toContain(
      '[w1] Wikipedia: It won the Booker Prize.',
    );
    expect(buildReviewSummaryPrompt(material({ bookType: 'art' })).prompt).toContain(
      'art instruction book',
    );
  });

  it('links cited sources and drops lines with no source or an invented one', () => {
    const answer = [
      '- Readers find it quiet and beautiful [h1]',
      '- Critics praised it [w1]',
      '- Everyone agrees it is a masterpiece',
      '- A newspaper loved it [w7]',
    ].join('\n');
    expect(resolveCitations(answer, reviewSources(material())).split('\n')).toEqual([
      '- Readers find it quiet and beautiful ([@anna on Hardcover](https://hardcover.app/books/middlemarch/reviews))',
      '- Critics praised it ([Wikipedia](https://en.wikipedia.org/wiki/Middlemarch#Reception))',
    ]);
  });

  it('reads the ways a model writes its bullets and grouped citations', () => {
    const answer = [
      '* Readers find it quiet [h1, w1]',
      '• Critics praised it [w1][h1]',
      '1. **Short** and calm [h1; w1].',
      '- Mixed bag [h1, w7]',
    ].join('\n');
    const links =
      '([@anna on Hardcover](https://hardcover.app/books/middlemarch/reviews), [Wikipedia](https://en.wikipedia.org/wiki/Middlemarch#Reception))';
    expect(resolveCitations(answer, reviewSources(material())).split('\n')).toEqual([
      `- Readers find it quiet ${links}`,
      '- Critics praised it ([Wikipedia](https://en.wikipedia.org/wiki/Middlemarch#Reception), [@anna on Hardcover](https://hardcover.app/books/middlemarch/reviews))',
      `- **Short** and calm. ${links}`,
    ]);
  });

  it('cites reviews you added with a quote, and leaves out link-only ones', () => {
    const m = material({
      addedReviews: [
        {
          id: 'a',
          bookHash: 'b',
          quote: 'A lie I fell for.',
          source: '@KevinStark',
          url: 'https://medium.com/x',
          addedAt: 1,
        },
        {
          id: 'c',
          bookHash: 'b',
          quote: '',
          source: '@linkonly',
          url: 'https://example.com',
          addedAt: 2,
        },
      ],
    });
    expect(reviewSources(m).map((s) => s.id)).toEqual(['h1', 'm1', 'w1']);
    expect(resolveCitations('- One reader felt misled [m1]', reviewSources(m))).toBe(
      '- One reader felt misled ([@KevinStark](https://medium.com/x))',
    );
  });
});
