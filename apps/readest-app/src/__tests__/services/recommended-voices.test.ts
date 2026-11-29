import { describe, expect, it } from 'vitest';
import { isRecommendedVoice } from '@/services/tts/recommendedVoices';

const v = (id: string, name = id) => ({ id, name });

describe('recommended voices', () => {
  it('marks the praised Edge voices only', () => {
    for (const id of [
      'en-US-AvaMultilingualNeural',
      'en-US-BrianMultilingualNeural',
      'en-GB-SoniaNeural',
      'en-GB-RyanNeural',
      'sv-SE-SofieNeural',
      'sv-SE-MattiasNeural',
    ]) {
      expect(isRecommendedVoice(v(id, 'x'))).toBe(true);
    }
    for (const id of ['en-US-AvaNeural', 'en-US-GuyNeural', 'en-GB-LibbyNeural']) {
      expect(isRecommendedVoice(v(id, 'x'))).toBe(false);
    }
  });

  it("marks Kokoro voices graded B- or better by Kokoro's own grades", () => {
    expect(isRecommendedVoice(v('k:af_heart', 'af_heart (A)'))).toBe(true);
    expect(isRecommendedVoice(v('k:af_bella', 'af_bella (A-)'))).toBe(true);
    expect(isRecommendedVoice(v('k:bf_emma', 'bf_emma (B-)'))).toBe(true);
    expect(isRecommendedVoice(v('k:am_puck', 'am_puck (C+)'))).toBe(false);
    expect(isRecommendedVoice(v('k:af_plain', 'af_plain'))).toBe(false);
  });

  it('marks Mac Premium voices', () => {
    expect(isRecommendedVoice(v('com.apple.voice.premium.en-US.Ava', 'Ava'))).toBe(true);
    expect(isRecommendedVoice(v('com.apple.voice.compact.en-US.Samantha', 'Samantha'))).toBe(false);
  });
});
