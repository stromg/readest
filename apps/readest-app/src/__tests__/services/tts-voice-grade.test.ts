import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomTTSService } from '@/types/customTTS';

const fetchMock = vi.fn();
vi.mock('@/services/ai/utils/httpFetch', () => ({ getAIFetch: () => fetchMock }));

import { OpenAICompatibleSpeechProvider } from '@/services/tts/providers/openaiCompatible';

const kokoro = {
  id: 'k',
  name: 'Kokoro',
  baseUrl: 'http://192.168.1.20:8880/v1',
  model: 'kokoro',
} as CustomTTSService;

afterEach(() => fetchMock.mockReset());

describe('Kokoro voice list', () => {
  it("shows each voice's grade and keeps its language and gender", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        voices: [
          { id: 'af_heart', name: 'af_heart', overall_grade: 'A' },
          { id: 'bm_george', name: 'bm_george', overall_grade: 'C' },
          { id: 'af_amelia_inno', name: 'af_amelia_inno' },
        ],
      }),
    });
    const voices = await new OpenAICompatibleSpeechProvider(
      () => [kokoro],
      async () => true,
    ).getAllVoices();
    expect(voices.map((v) => [v.name, v.lang, v.gender])).toEqual([
      ['af_heart (A)', 'en-US', 'female'],
      ['bm_george (C)', 'en-GB', 'male'],
      ['af_amelia_inno', 'en-US', 'female'],
    ]);
  });
});
