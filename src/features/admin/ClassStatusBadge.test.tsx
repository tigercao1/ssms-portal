import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { ClassStatus } from '@/lib/types';
import { ClassStatusBadge } from './ClassStatusBadge';

const CASES: [ClassStatus, string, string[]][] = [
  [
    'scheduled',
    'Scheduled',
    ['bg-status-live/10', 'text-status-live-ink', 'border-l-status-live'],
  ],
  ['completed', 'Completed', ['bg-navy-tint', 'text-navy', 'border-l-navy']],
  [
    'no_show',
    'No-show',
    ['bg-status-pending/15', 'text-ink', 'border-l-status-pending'],
  ],
  [
    'cancelled',
    'Cancelled',
    ['bg-red-tint', 'text-red-press', 'border-l-status-rejected'],
  ],
];

describe('ClassStatusBadge', () => {
  it.each(CASES)(
    'renders %s with its label and colour',
    (status, label, classes) => {
      renderWithProviders(<ClassStatusBadge status={status} />);
      const badge = screen.getByText(label);
      for (const name of classes) expect(badge).toHaveClass(name);
    },
  );

  it('gives every status a distinct colour', () => {
    const { container } = renderWithProviders(
      <>
        {CASES.map(([status]) => (
          <ClassStatusBadge key={status} status={status} />
        ))}
      </>,
    );
    const classNames = Array.from(container.querySelectorAll('span')).map(
      (el) => el.className,
    );
    expect(new Set(classNames).size).toBe(CASES.length);
  });
});
