import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';

describe('App Phase 1 shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.add('dark');
  });

  it('renders the SiteSage brand identity, tagline, and design system sections', () => {
    render(<App />);

    expect(screen.getAllByText('See deeper. Build better.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('heading', { name: 'Color Tokens' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Typography' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Component Primitives' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Standardized UI States' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toBeInTheDocument();
  });

  it('defaults to dark theme on initial load', () => {
    render(<App />);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });

  it('references the official SiteSage SVG brand assets', () => {
    const { container } = render(<App />);
    const srcs = Array.from(container.querySelectorAll('img')).map((img) =>
      img.getAttribute('src'),
    );

    expect(srcs).toContain('/brand/sitesage-logo.svg');
    expect(srcs).toContain('/brand/sitesage-logo-dark.svg');
    expect(srcs).toContain('/brand/sitesage-mark.svg');
  });
});
