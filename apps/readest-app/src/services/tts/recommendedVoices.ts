import type { TTSVoice } from './types';

// fork: voices worth trying first, marked "Recommended" in the voice list.
// Edge: the voices reviews and listeners rate most natural for long reading
// (the Multilingual generation, the British classics, the Swedish pair).
// Kokoro: its own published grades, B- or better. Mac: the Premium voices.
// Edit freely: it is a taste list, not a benchmark.
const EDGE_RECOMMENDED =
  /^en-US-(Ava|Andrew|Emma|Brian)MultilingualNeural$|^en-GB-(Sonia|Ryan)Neural$|^sv-SE-(Sofie|Mattias)Neural$/;

// A or B, with any + or -: af_heart (A), af_bella (A-), af_nicole and bf_emma (B-).
const goodKokoroGrade = (name: string) => /\(([AB])[+-]?\)$/.test(name);

export const isRecommendedVoice = (voice: Pick<TTSVoice, 'id' | 'name'>): boolean =>
  EDGE_RECOMMENDED.test(voice.id) ||
  goodKokoroGrade(voice.name) ||
  /\.premium\./i.test(voice.id) ||
  /\(Premium\)/i.test(voice.name);
