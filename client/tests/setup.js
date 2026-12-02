import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(() => {
  cleanup();               // unmount anything a test rendered
  localStorage.clear();    // no login token leaks between tests
  vi.restoreAllMocks();
});
