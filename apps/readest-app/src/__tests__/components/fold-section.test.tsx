import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FoldSection } from '@/app/library/components/bookpage/shared';

describe('a folded book-page section', () => {
  it('starts folded, opens from its heading, and keeps its content mounted', () => {
    render(
      <FoldSection label='Bookmarks' count={3}>
        <p>inside</p>
      </FoldSection>,
    );
    const heading = screen.getByRole('button', { name: /Bookmarks/ });
    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('inside').parentElement!.className).toContain('hidden');
    fireEvent.click(heading);
    expect(heading.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('inside').parentElement!.className).not.toContain('hidden');
  });
});
