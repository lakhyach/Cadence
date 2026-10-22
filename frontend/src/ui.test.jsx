import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { Alert, EmptyState, StatusBadge, TriageBadge } from './ui';

describe('TriageBadge', () => {
  it('renders the triage level with its semantic colour class', () => {
    const { container } = render(<TriageBadge level="critical" />);
    const badge = container.querySelector('.badge');
    expect(badge).toHaveTextContent(/critical/i);
    expect(badge.className).toContain('badge--critical');
  });

  it('falls back to an honest "Unassessed" label when no level exists', () => {
    const { container } = render(<TriageBadge level={null} />);
    expect(container.querySelector('.badge')).toHaveTextContent(/unassessed/i);
    expect(container.querySelector('.badge--neutral')).not.toBeNull();
  });
});

describe('StatusBadge', () => {
  it('humanises snake_case workflow states', () => {
    render(<StatusBadge status="in_progress" />);
    expect(screen.getByText('in progress')).toBeInTheDocument();
  });

  it('defaults unknown/empty states to pending', () => {
    render(<StatusBadge status={undefined} />);
    expect(screen.getByText('pending')).toBeInTheDocument();
  });
});

describe('Alert', () => {
  it('exposes an assertive role for assistive tech', () => {
    render(<Alert kind="error">Boom</Alert>);
    expect(screen.getByRole('alert')).toHaveTextContent('Boom');
  });
});

describe('EmptyState', () => {
  it('renders an optional action slot', () => {
    render(<EmptyState title="Nothing here" message="Try again" action={<button>Retry</button>} />);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
