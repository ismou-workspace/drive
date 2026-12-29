import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoadFailed } from '../../src/features/frame/page-states';

describe('a load that failed', () => {
  it('is a banner under the words, with the one thing to do', () => {
    const retry = vi.fn();
    render(<LoadFailed onRetry={retry} />);
    expect(screen.getByText('Your files couldn’t be loaded')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
