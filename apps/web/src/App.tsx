import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthSection } from '@/components/auth/AuthSection';
import { DashboardSection } from '@/components/dashboard/DashboardSection';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { TooltipProvider } from '@/components/ui';
import { DesignSystemPage } from '@/pages/DesignSystemPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const navItems: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', href: '#dashboard', active: true },
  { id: 'tokens', label: 'Tokens', href: '#tokens' },
  { id: 'components', label: 'Components', href: '#components' },
  { id: 'auth', label: 'Account', href: '#auth' },
];

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider delayDuration={200}>
          <AppShell navItems={navItems}>
            <DashboardSection />
            <DesignSystemPage />
            <AuthSection />
          </AppShell>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
