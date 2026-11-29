import { describe, expect, it } from 'vitest';
import type { AISettings } from '@/services/ai/types';
import { activeModel, isExpensive, priceFor, runCost } from '@/services/enrichment/modelCost';

const haiku = { prompt: 1e-6, completion: 5e-6 };
const opus = { prompt: 15e-6, completion: 75e-6 };

describe('model cost for book-page runs', () => {
  it('names the model each provider writes with', () => {
    expect(
      activeModel({
        provider: 'openrouter',
        openrouterModel: '~anthropic/claude-haiku-latest',
      } as AISettings),
    ).toEqual({
      id: '~anthropic/claude-haiku-latest',
      local: false,
    });
    expect(activeModel({ provider: 'ollama', ollamaModel: 'gemma4' } as AISettings)).toEqual({
      id: 'gemma4',
      local: true,
    });
  });

  it('finds a price for an OpenRouter alias by its plain id', () => {
    const prices = { 'anthropic/claude-haiku-latest': haiku };
    expect(priceFor(prices, '~anthropic/claude-haiku-latest')).toBe(haiku);
    expect(priceFor(prices, 'unknown/model')).toBeNull();
    expect(priceFor({ 'r/x': { prompt: -1, completion: -1 } }, 'r/x')).toBeNull();
  });

  it('estimates a library run and flags Opus-class prices', () => {
    // Haiku 5.5 on OpenRouter: 225 books x (6000 x $0.10/M + 1200 x $0.50/M) = $0.27,
    // the measured $0.276 of the full rewrite run.
    expect(runCost({ prompt: 1e-7, completion: 5e-7 }, 225)).toBeCloseTo(0.27, 2);
    expect(runCost(haiku, 200)).toBeCloseTo(2.4, 2);
    expect(isExpensive(haiku)).toBe(false);
    expect(isExpensive(opus)).toBe(true);
  });
});
