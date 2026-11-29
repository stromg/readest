import { describe, expect, it, vi } from 'vitest';
import type { AISettings } from '@/services/ai/types';

vi.mock('ai', () => ({ generateText: vi.fn() }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import { draftAuthorPageBio } from '@/services/enrichment/texts';

const ai = {
  enabled: true,
  provider: 'openrouter',
  openrouterApiKey: 'k',
  openrouterModel: 'haiku',
  backupModel: 'sonnet',
} as unknown as AISettings;

describe('Write with AI on an author page', () => {
  it('drafts about the name written on the page, identified by its books', async () => {
    vi.mocked(generateText).mockResolvedValueOnce({
      text: 'Thomas Paine founded AppSumo.',
    } as never);
    const text = await draftAuthorPageBio(ai, 'Thomas Paine', ['Common Sense']);
    expect(text).toBe('Thomas Paine founded AppSumo.');
    const prompt = (vi.mocked(generateText).mock.calls[0]![0] as { prompt: string }).prompt;
    expect(prompt).toContain('Thomas Paine is the author of: "Common Sense"');
    expect(prompt).toContain('about 150 words');
  });

  it('asks the backup model when the main one does not know, and gives up with nothing', async () => {
    vi.mocked(generateText).mockReset();
    vi.mocked(generateText)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never)
      .mockResolvedValueOnce({ text: 'UNKNOWN' } as never);
    expect(await draftAuthorPageBio(ai, 'Nobody Known', ['Some Title'])).toBeNull();
    expect(vi.mocked(generateText).mock.calls).toHaveLength(3);
  });

  it('needs a name and at least one book', async () => {
    expect(await draftAuthorPageBio(ai, '  ', ['A'])).toBeNull();
    expect(await draftAuthorPageBio(ai, 'Name', [])).toBeNull();
  });
});
