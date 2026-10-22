import { describe, it, expect } from 'vitest';
import { errorMessage } from './client';

describe('errorMessage', () => {
  it('surfaces a FastAPI string detail', () => {
    expect(errorMessage({ response: { data: { detail: 'Illegal status transition.' } } }, 'fallback'))
      .toBe('Illegal status transition.');
  });

  it('falls back when detail is a structured (non-string) validation payload', () => {
    expect(errorMessage({ response: { data: { detail: [{ loc: ['body'] }] } } }, 'Please check the form.'))
      .toBe('Please check the form.');
  });

  it('explains a network failure with the API base URL', () => {
    const msg = errorMessage({ code: 'ERR_NETWORK' });
    expect(msg).toMatch(/Cannot reach the Cadence API/);
  });

  it('uses the fallback for an unknown error shape', () => {
    expect(errorMessage({}, 'Something went wrong.')).toBe('Something went wrong.');
  });
});
