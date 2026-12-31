import '@testing-library/jest-dom/vitest';
import { beforeEach, vi } from 'vitest';

// Minimal polyfills for Radix UI primitives under jsdom.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// Default unauthenticated stub so unrelated UI tests never hit the network.
beforeEach(() => {
  globalThis.fetch = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication is required.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
});
