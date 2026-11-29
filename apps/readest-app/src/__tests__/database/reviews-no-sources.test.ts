// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import { migrate } from '@/services/database/migrate';
import { getMigrations } from '@/services/database/migrations';
import type { AppService } from '@/types/system';
import type { AISettings } from '@/services/ai/types';

vi.mock('ai', () => ({ generateText: vi.fn() }));
vi.mock('@/services/ai/providers', () => ({ getAIProvider: () => ({ getModel: () => ({}) }) }));

import { generateText } from 'ai';
import { loadTexts, writeText } from '@/services/enrichment/texts';

const fakeAppService = async () => {
  const db = await NodeDatabaseService.open(':memory:');
  await migrate(db, getMigrations('enrichment'));
  const shared = Object.assign(Object.create(db), { close: async () => {} });
  return { openDatabase: async () => shared } as unknown as AppService;
};

describe('What readers say with nothing to go on', () => {
  it('stores NONE without asking the model', async () => {
    const app = await fakeAppService();
    const ai = { enabled: true, provider: 'openrouter' } as unknown as AISettings;
    const t = await writeText(app, ai, 'b', 'reviews', {
      title: 'Quiet Book',
      author: 'Someone',
      subjects: [],
      details: null,
      found: null,
      addedReviews: [],
    });
    expect(t.text).toBe('NONE');
    expect(generateText).not.toHaveBeenCalled();
    expect((await loadTexts(app, 'b')).reviews?.text).toBe('NONE');
  });
});
