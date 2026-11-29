import type { AISettings } from '@/services/ai/types';
import { AppService } from '@/types/system';
import { cachedCall } from './db';

type Http = typeof fetch;

/** The model the book-page runs write with, and whether it runs on your own machine. */
export const activeModel = (ai: AISettings): { id: string; local: boolean } =>
  ai.provider === 'ollama'
    ? { id: ai.ollamaModel, local: true }
    : ai.provider === 'openrouter'
      ? { id: ai.openrouterModel ?? '', local: false }
      : { id: ai.aiGatewayCustomModel || ai.aiGatewayModel || '', local: false };

/** USD per token, as OpenRouter lists it. */
export interface ModelPrice {
  prompt: number;
  completion: number;
}

/** OpenRouter's public model list (no key needed), stored once a day. */
export const fetchOpenRouterPrices = async (
  appService: AppService,
  http: Http,
): Promise<Record<string, ModelPrice>> => {
  const day = new Date().toISOString().slice(0, 10);
  const res = await cachedCall(appService, 'openrouter:models', day, async () => {
    const r = await http('https://openrouter.ai/api/v1/models');
    if (!r.ok) throw new Error(`OpenRouter models: ${r.status}`);
    return (await r.json()) as unknown;
  });
  const prices: Record<string, ModelPrice> = {};
  const list = (res as { data?: { id?: string; pricing?: Record<string, string> }[] }).data ?? [];
  for (const m of list) {
    if (!m.id || !m.pricing) continue;
    prices[m.id] = {
      prompt: Number(m.pricing['prompt']),
      completion: Number(m.pricing['completion']),
    };
  }
  return prices;
};

/** A model's price; OpenRouter's "~" aliases ("~anthropic/claude-haiku-latest") also tried plain. */
export const priceFor = (prices: Record<string, ModelPrice>, id: string): ModelPrice | null => {
  const price = prices[id] ?? prices[id.replace(/^~/, '')] ?? null;
  // Router models list -1: the price depends on where a request lands.
  return price && price.prompt >= 0 && price.completion >= 0 ? price : null;
};

// Per book, measured: a full Haiku run of 225 books cost $0.276, which is
// about 6,000 tokens of sources in and 1,200 out per book.
const TOKENS_IN = 6000;
const TOKENS_OUT = 1200;

/** Rough USD for writing one text per book for this many books. */
export const runCost = (price: ModelPrice, books: number) =>
  books * (TOKENS_IN * price.prompt + TOKENS_OUT * price.completion);

/** More than $5 per million tokens out: Opus-class models. */
export const isExpensive = (price: ModelPrice) => price.completion * 1e6 > 5;
