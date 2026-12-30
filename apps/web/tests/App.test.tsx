import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.js';

describe('App foundation shell', () => {
  it('renders the SiteSage name and tagline from shared constants', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'SiteSage' })).toBeInTheDocument();
    expect(screen.getByText('See deeper. Build better.')).toBeInTheDocument();
  });
});
