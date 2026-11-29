import { describe, expect, it } from 'vitest';
import type { CustomTTSService } from '@/types/customTTS';
import { isLocalTTSService, usableTTSServices } from '@/services/tts/localTTS';

const service = (baseUrl: string) =>
  ({ id: baseUrl, name: baseUrl, baseUrl, model: 'kokoro' }) as CustomTTSService;

describe('local TTS servers', () => {
  it('counts this computer and private networks as local', () => {
    for (const url of [
      'http://localhost:8880/v1',
      'http://127.0.0.1:8880/v1',
      'http://192.168.1.20:8880/v1',
      'http://10.0.0.5/v1',
      'http://172.20.1.2:8880/v1',
      'http://kokoro.local:8880/v1',
    ]) {
      expect(isLocalTTSService(service(url))).toBe(true);
    }
  });

  it('never counts an online service or a broken URL as local', () => {
    for (const url of [
      'https://api.openai.com/v1',
      'https://openrouter.ai/api/v1',
      'http://172.32.0.1/v1',
      'http://192.168.evil.com/v1',
      'not a url',
    ]) {
      expect(isLocalTTSService(service(url))).toBe(false);
    }
  });

  it('keeps online services for Premium only', () => {
    const list = [service('http://192.168.1.20:8880/v1'), service('https://api.openai.com/v1')];
    expect(usableTTSServices(list, true)).toHaveLength(2);
    expect(usableTTSServices(list, false).map((s) => s.baseUrl)).toEqual([
      'http://192.168.1.20:8880/v1',
    ]);
  });
});
