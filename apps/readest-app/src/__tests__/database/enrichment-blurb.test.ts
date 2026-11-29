// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { AISettings } from '@/services/ai/types';

vi.mock('ai', () => ({ generateText: vi.fn(async () => ({ text: 'A short blurb.' })) }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import { condenseBlurb, loadTexts, wordCount } from '@/services/enrichment/texts';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};
const ai = {
  enabled: true,
  provider: 'openrouter',
  openrouterApiKey: 'k',
  openrouterModel: 'haiku',
} as unknown as AISettings;

describe('condensed descriptions', () => {
  it('stores the shortened text for the book, told to add nothing', async () => {
    const app = await fakeAppService();
    await condenseBlurb(app, ai, 'b', 'word '.repeat(600));
    expect((await loadTexts(app, 'b')).blurb).toMatchObject({
      text: 'A short blurb.',
      model: 'haiku',
    });
    const call = vi.mocked(generateText).mock.calls[0]![0] as { system: string; prompt: string };
    expect(call.system).toMatch(/Add nothing/);
    expect(call.prompt).toMatch(/about 120 words/);
  });

  it('counts words to decide what is long', () => {
    expect(wordCount('  one two\nthree  ')).toBe(3);
  });
});
