import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/event', () => ({ eventDispatcher: { dispatch: vi.fn() } }));

import { eventDispatcher } from '@/utils/event';
import { handleGestureChange, handleGestureStart } from '@/app/reader/utils/iframeEventHandlers';

const pinch = (type: string, scale: number, target: EventTarget) => {
  const event = Object.assign(new Event(type, { cancelable: true }), { scale });
  Object.defineProperty(event, 'currentTarget', { value: target });
  return event;
};

describe('Mac trackpad pinch on a PDF page', () => {
  it('zooms in and out by how far the fingers move, three steps per 10%', () => {
    const doc = new EventTarget();
    handleGestureStart(pinch('gesturestart', 1, doc));
    handleGestureChange(pinch('gesturechange', 1.2, doc));
    handleGestureChange(pinch('gesturechange', 1.1, doc));
    const calls = vi.mocked(eventDispatcher.dispatch).mock.calls;
    expect(calls[0]![0]).toBe('zoom-in');
    expect((calls[0]![1] as { factor: number }).factor).toBeCloseTo(6);
    expect(calls[1]![0]).toBe('zoom-out');
    expect((calls[1]![1] as { factor: number }).factor).toBeCloseTo(3);
  });

  it("stops the webview's own page zoom", () => {
    const event = pinch('gesturechange', 1.5, new EventTarget());
    handleGestureChange(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
