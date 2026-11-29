import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SpeedPresets } from '@/app/reader/components/tts/SpeedRuler';

describe('speed presets', () => {
  it('offers the common speeds, marks the current one and sets one with a tap', () => {
    const onSelect = vi.fn();
    render(<SpeedPresets rate={1.25} onSelect={onSelect} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['0.75×', '1×', '1.25×', '1.5×', '2×']);
    expect(
      buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
    ).toEqual(['1.25×']);
    fireEvent.click(screen.getByText('1.5×'));
    expect(onSelect).toHaveBeenCalledWith(1.5);
  });
});
