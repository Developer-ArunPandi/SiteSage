import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { SeverityBadge } from '@/components/ui';
import { FINDING_SEVERITIES } from '@sitesage/shared';

describe('DesignSystem interactions', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.add('dark');
  });

  it('toggles between dark and light theme and persists preference', async () => {
    const user = userEvent.setup();
    render(<App />);

    const toLight = screen.getByRole('button', { name: 'Switch to light theme' });
    await user.click(toLight);

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem('sitesage-theme')).toBe('light');

    const toDark = screen.getByRole('button', { name: 'Switch to dark theme' });
    await user.click(toDark);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('sitesage-theme')).toBe('dark');
  });

  it('switches UI feedback states including error retry recovery', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText('No audits submitted yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'loading' }));
    expect(
      screen.getByText('Analyzing target page...').closest('[role="status"]'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'success' }));
    expect(screen.getByText('Operation completed').closest('[role="status"]')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'error' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to complete request');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      screen.getByText('Analyzing target page...').closest('[role="status"]'),
    ).toBeInTheDocument();
  });

  it('validates URL input syntax in the Inputs tab', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('tab', { name: 'Inputs & Validation' }));

    const input = screen.getByLabelText('Target website URL');
    await user.type(input, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Validate syntax' }));

    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Only http:// and https:// protocols are permitted.',
    );

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    await user.type(input, 'https://example.com');
    await user.click(screen.getByRole('button', { name: 'Validate syntax' }));

    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Syntax valid').closest('[role="status"]')).toBeInTheDocument();
  });

  it('opens and closes the accessible modal dialog', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Inspect Modal Primitive' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Accessible Dialog' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('toggles mobile navigation drawer and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    const menuButton = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(menuButton);
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close navigation menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open navigation menu' })).toHaveFocus();
  });

  it('marks the active navigation item with aria-current', () => {
    render(<App />);
    const desktopNav = screen.getByRole('navigation', { name: 'Primary navigation' });
    const tokensLink = desktopNav.querySelector('a[href="#tokens"]');
    const typographyLink = desktopNav.querySelector('a[href="#typography"]');

    expect(tokensLink).toHaveAttribute('aria-current', 'true');
    expect(typographyLink).not.toHaveAttribute('aria-current');
  });

  it('announces copy feedback for hex tokens including clipboard failure', async () => {
    const user = userEvent.setup();
    const originalClipboard = navigator.clipboard;
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    try {
      render(<App />);
      const copyButton = screen.getByRole('button', { name: 'Copy Primary hex #7657F6' });
      await user.click(copyButton);

      expect(
        await screen.findByText('Could not copy #7657F6. Clipboard access is unavailable.'),
      ).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true,
      });
    }
  });

  it('renders distinct, accessible badges for all FINDING_SEVERITIES', () => {
    render(
      <div>
        {FINDING_SEVERITIES.map((severity) => (
          <SeverityBadge key={severity} severity={severity} />
        ))}
      </div>,
    );

    const critical = screen.getByText('Critical');
    const high = screen.getByText('High');
    expect(critical).toBeInTheDocument();
    expect(high).toBeInTheDocument();
    expect(critical.className).not.toBe(high.className);
    expect(screen.getByText('Medium')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.getByText('Info')).toBeInTheDocument();
  });
});
