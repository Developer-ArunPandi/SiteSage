import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AuthSection } from '@/components/auth/AuthSection';

function renderAuthSection() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthSection />
    </QueryClientProvider>,
  );
}

describe('AuthSection', () => {
  it('shows sign-in form when unauthenticated and validates inputs client-side', async () => {
    const user = userEvent.setup();
    renderAuthSection();

    expect(await screen.findByText('Account Access')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
  });

  it('signs in as USER and displays role-protected notice', async () => {
    const user = userEvent.setup();
    const userPayload = {
      id: '507f1f77bcf86cd799439011',
      email: 'dev@example.com',
      name: 'Dev User',
      role: 'USER',
      isActive: true,
      lastLoginAt: null,
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'No' } }),
            { status: 401 },
          ),
        );
      }
      if (url.endsWith('/auth/login')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: userPayload } }), {
            status: 200,
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, data: { loggedOut: true } }), { status: 200 }),
      );
    });

    renderAuthSection();
    await screen.findByText('Account Access');

    await user.type(screen.getByLabelText('Email'), 'dev@example.com');
    await user.type(screen.getByLabelText('Password'), 'Password123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Dev User')).toBeInTheDocument();
    expect(screen.getByText('Standard USER session')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Account Access')).toBeInTheDocument();
  });

  it('loads and renders real ADMIN user directory', async () => {
    const adminUser = {
      id: '507f1f77bcf86cd799439012',
      email: 'admin@example.com',
      name: 'Site Admin',
      role: 'ADMIN',
      isActive: true,
      lastLoginAt: null,
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: adminUser } }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/admin/users')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [adminUser],
                pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
              },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderAuthSection();

    expect(await screen.findByText('User Directory (ADMIN)')).toBeInTheDocument();
    expect(screen.getAllByText('admin@example.com').length).toBeGreaterThanOrEqual(2);
  });
});
