import { create } from 'zustand';

/** Whether a Kobo is plugged in right now (set by the library's Kobo chip). */
export const useKoboStore = create<{ connected: boolean; setConnected: (c: boolean) => void }>(
  (set) => ({
    connected: false,
    setConnected: (connected) => set({ connected }),
  }),
);
