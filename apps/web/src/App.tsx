import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthSection } from '@/components/auth/AuthSection';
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
  { id: 'tokens', label: 'Tokens', href: '#tokens', active: true },
  { id: 'typography', label: 'Typography', href: '#typography' },
  { id: 'components', label: 'Components', href: '#components' },
  { id: 'states', label: 'UI States', href: '#states' },
  { id: 'auth', label: 'Account', href: '#auth' },
];

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider delayDuration={200}>
          <AppShell navItems={navItems}>
            <DesignSystemPage />
            <AuthSection />
          </AppShell>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
