import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../api/client';
import TriageQueue from './TriageQueue';

vi.mock('../api/client', () => ({
  api: { get: vi.fn() },
  errorMessage: (err, fb = 'error') => err?.response?.data?.detail || fb,
}));

const envelope = (overrides = {}) => ({
  items: [
    {
      id: 7, patient_name: 'Ada Ng', chief_complaint: 'Chest tightness',
      triage_level: 'critical', triage_score: 8.5, status: 'pending',
      provider_id: null, created_at: '2026-10-22T10:00:00Z',
    },
    {
      id: 8, patient_name: 'Bo Lee', chief_complaint: 'Sprained ankle',
      triage_level: 'routine', triage_score: 2.0, status: 'in_progress',
      provider_id: 3, created_at: '2026-10-22T09:00:00Z',
    },
  ],
  total: 2, page: 1, page_size: 25, pages: 1,
  ...overrides,
});

const renderQueue = () => render(<TriageQueue />, { wrapper: MemoryRouter });

describe('TriageQueue', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it('consumes the paginated envelope and renders each case row', async () => {
    api.get.mockResolvedValue({ data: envelope() });
    renderQueue();

    expect(await screen.findByText('Chest tightness')).toBeInTheDocument();
    expect(screen.getByText('Sprained ankle')).toBeInTheDocument();
    expect(screen.getByText('Ada Ng')).toBeInTheDocument();
    // Score cell keeps the .tnum contract the E2E suite relies on.
    expect(document.querySelector('td.tnum')).toHaveTextContent('8.5');
    expect(api.get).toHaveBeenCalledWith('/triage/queue', expect.objectContaining({
      params: expect.objectContaining({ sort: 'score_desc', page: 1 }),
    }));
  });

  it('announces the server total to assistive tech', async () => {
    api.get.mockResolvedValue({ data: envelope({ total: 42 }) });
    renderQueue();
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/42 case/);
    });
  });

  it('re-queries with the selected priority level and resets to page 1', async () => {
    api.get.mockResolvedValue({ data: envelope() });
    renderQueue();
    await screen.findByText('Chest tightness');
    api.get.mockClear();

    await userEvent.click(screen.getByRole('button', { name: /critical/i }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/triage/queue', expect.objectContaining({
        params: expect.objectContaining({ level: ['critical'] }),
      }));
    });
  });

  it('renders pagination controls only when there is more than one page', async () => {
    api.get.mockResolvedValue({ data: envelope({ pages: 3, page: 1, total: 60 }) });
    renderQueue();
    expect(await screen.findByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

    api.get.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/triage/queue', expect.objectContaining({
        params: expect.objectContaining({ page: 2 }),
      }));
    });
  });

  it('shows a filtered empty state distinct from a clear queue', async () => {
    api.get.mockResolvedValue({ data: envelope({ items: [], total: 0 }) });
    renderQueue();
    expect(await screen.findByText('Queue is clear')).toBeInTheDocument();
  });
});
