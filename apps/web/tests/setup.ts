import '@testing-library/jest-dom/vitest';

// Minimal polyfills for Radix UI primitives under jsdom.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
