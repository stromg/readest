// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import {
  addReview,
  cleanReviewUrl,
  deleteAddedReview,
  loadAddedReviews,
} from '@/services/enrichment/addedReviews';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};

describe('added reviews', () => {
  it('keeps the quotes you add to a book, in order, and deletes one on request', async () => {
    const app = await fakeAppService();
    const a = await addReview(app, {
      bookHash: 'b',
      quote: '  Quiet and gorgeous. ',
      source: 'The Guardian',
      url: 'https://theguardian.com/x',
    });
    await addReview(app, {
      bookHash: 'b',
      quote: 'Too slow.',
      source: 'Goodreads, @anna',
      url: null,
    });
    await addReview(app, { bookHash: 'other', quote: 'x', source: 'y', url: null });
    expect((await loadAddedReviews(app, 'b')).map((r) => [r.quote, r.source, r.url])).toEqual([
      ['Quiet and gorgeous.', 'The Guardian', 'https://theguardian.com/x'],
      ['Too slow.', 'Goodreads, @anna', null],
    ]);
    await deleteAddedReview(app, a.id);
    expect((await loadAddedReviews(app, 'b')).map((r) => r.quote)).toEqual(['Too slow.']);
  });

  it('only accepts web links as the review address', () => {
    expect(cleanReviewUrl(' https://example.com/review ')).toBe('https://example.com/review');
    expect(cleanReviewUrl('javascript:alert(1)')).toBeNull();
    expect(cleanReviewUrl('not a link')).toBeNull();
  });
});
