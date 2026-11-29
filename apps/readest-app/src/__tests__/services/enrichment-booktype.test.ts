import { describe, expect, it } from 'vitest';
import { parseTypeLine, typeFromCategories } from '@/services/enrichment/bookType';

describe('book type', () => {
  it('follows the categories when they agree', () => {
    expect(typeFromCategories(['Sci-fi', 'Fiction'])).toBe('fiction');
    expect(typeFromCategories(['Programming'])).toBe('technical');
    expect(typeFromCategories(['Psychology', 'Self-help'])).toBe('nonfiction');
    expect(typeFromCategories(['Art & design'])).toBe('art');
  });

  it('leaves mixed, unknown or classics-only books to the model', () => {
    expect(typeFromCategories(['Fiction', 'History'])).toBeNull();
    expect(typeFromCategories(['Classics'])).toBeNull();
    expect(typeFromCategories([])).toBeNull();
  });

  it('reads and strips the type line the model starts with', () => {
    expect(parseTypeLine('Type: Memoir\n## What it is about\nText')).toEqual({
      type: 'memoir',
      rest: '## What it is about\nText',
    });
    expect(parseTypeLine('Type: poetry\nText').type).toBeNull();
    expect(parseTypeLine('No type here')).toEqual({ type: null, rest: 'No type here' });
  });
});
