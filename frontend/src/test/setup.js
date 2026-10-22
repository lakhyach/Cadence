// Vitest global setup: load jest-dom matchers and reset any cross-test DOM or
// mock state so component tests stay isolated and deterministic.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
});
