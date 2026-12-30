import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { TooltipProvider } from '@/components/ui';
import { DesignSystemPage } from '@/pages/DesignSystemPage';

const navItems: readonly NavItem[] = [
  { id: 'tokens', label: 'Tokens', href: '#tokens', active: true },
  { id: 'typography', label: 'Typography', href: '#typography' },
  { id: 'components', label: 'Components', href: '#components' },
  { id: 'states', label: 'UI States', href: '#states' },
];

export function App() {
  return (
    <ThemeProvider defaultTheme="dark">
      <TooltipProvider delayDuration={200}>
        <AppShell navItems={navItems}>
          <DesignSystemPage />
        </AppShell>
      </TooltipProvider>
    </ThemeProvider>
  );
}
