import { BRAND, FINDING_SEVERITIES } from '@sitesage/shared';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Layers,
  Palette,
  ShieldCheck,
  Sparkles,
  Type,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BrandLogo } from '@/components/brand/BrandLogo';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Separator,
  SeverityBadge,
  SuccessState,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui';
import { validatePublicUrlSyntax } from '@/lib/validation';

const colorSwatches = [
  {
    name: 'Primary',
    token: '--color-primary',
    hex: BRAND.colors.primary,
    usage: 'Primary CTAs & active indicators',
  },
  {
    name: 'Accent',
    token: '--color-accent',
    hex: BRAND.colors.accent,
    usage: 'Highlights & dark focus rings',
  },
  {
    name: 'Background',
    token: '--color-background',
    hex: BRAND.colors.background,
    usage: 'Dark-first app canvas',
  },
  {
    name: 'Surface',
    token: '--color-surface',
    hex: BRAND.colors.surface,
    usage: 'Cards, panels & modals',
  },
  {
    name: 'Light Background',
    token: '--color-background (light)',
    hex: BRAND.colors.lightBackground,
    usage: 'Light-mode app canvas',
  },
  {
    name: 'Text',
    token: '--color-foreground',
    hex: BRAND.colors.text,
    usage: 'Primary dark-mode ink',
  },
  {
    name: 'Muted',
    token: '--color-muted-foreground',
    hex: BRAND.colors.muted,
    usage: 'Secondary labels & metadata',
  },
  {
    name: 'Success',
    token: '--color-success',
    hex: BRAND.colors.success,
    usage: 'Passed checks & confirmations',
  },
  {
    name: 'Warning',
    token: '--color-warning',
    hex: BRAND.colors.warning,
    usage: 'Medium severity & advisories',
  },
  {
    name: 'Danger',
    token: '--color-danger',
    hex: BRAND.colors.danger,
    usage: 'Critical/high issues & errors',
  },
] as const;

type DemoState = 'empty' | 'loading' | 'success' | 'error';

export function DesignSystemPage() {
  const [urlInput, setUrlInput] = useState('');
  const [validation, setValidation] = useState<{ valid: boolean; message: string } | null>(null);
  const [demoState, setDemoState] = useState<DemoState>('empty');
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [copyStatusMessage, setCopyStatusMessage] = useState<string>('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyHex = async (hex: string) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      setCopyStatusMessage(`Copied ${hex} to clipboard.`);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedHex(null);
        setCopyStatusMessage('');
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      setCopiedHex(null);
      setCopyStatusMessage(`Could not copy ${hex}. Clipboard access is unavailable.`);
    }
  };

  const handleUrlCheck = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidation(validatePublicUrlSyntax(urlInput));
  };

  return (
    <div id="top" className="space-y-10 sm:space-y-12">
      <section className="rounded-xl border border-border bg-surface/80 p-6 sm:p-8 lg:p-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-4 max-w-2xl">
            <Badge variant="default" className="w-fit font-mono">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              UI Design System v0.1
            </Badge>
            <BrandLogo size="lg" showTagline />
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Canonical dark-first design tokens, accessible Radix UI primitives, self-hosted
              typography (<span className="font-mono text-foreground">Inter</span> &amp;{' '}
              <span className="font-mono text-foreground">JetBrains Mono</span>), and standardized
              feedback states used across SiteSage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Inspect Modal Primitive
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Accessible Dialog</DialogTitle>
                  <DialogDescription>
                    Built on Radix UI Dialog with focus trapping, Escape key handling, and
                    responsive sizing for future audit confirmations and settings flows.
                  </DialogDescription>
                </DialogHeader>
                <Alert variant="info">
                  <AlertTitle>Phase 1 scope</AlertTitle>
                  <AlertDescription>
                    Backend APIs, database persistence, and real website scanning begin in Phases 2
                    through 5. No mock audit data is rendered here.
                  </AlertDescription>
                </Alert>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Close</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" asChild>
                  <a href="#components">
                    Explore Primitives
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Jump to interactive component showcase</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </section>

      <section id="tokens" className="scroll-mt-24 space-y-5">
        <div className="flex items-center gap-2.5">
          <Palette className="h-5 w-5 text-primary dark:text-accent" aria-hidden="true" />
          <h2 className="text-xl font-semibold tracking-tight">Color Tokens</h2>
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {copyStatusMessage}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {colorSwatches.map((swatch) => (
            <Card key={swatch.name} className="overflow-hidden">
              <div
                className="h-16 w-full border-b border-border"
                style={{ backgroundColor: swatch.hex }}
                aria-hidden="true"
              />
              <CardContent className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{swatch.name}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyHex(swatch.hex)}
                    aria-label={`Copy ${swatch.name} hex ${swatch.hex}`}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    {copiedHex === swatch.hex ? (
                      <Check className="h-3 w-3 text-success" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {swatch.hex}
                  </button>
                </div>
                <p className="font-mono text-[11px] text-muted-foreground truncate">
                  {swatch.token}
                </p>
                <p className="text-xs text-muted-foreground">{swatch.usage}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <Separator />

      <section id="typography" className="scroll-mt-24 space-y-5">
        <div className="flex items-center gap-2.5">
          <Type className="h-5 w-5 text-primary dark:text-accent" aria-hidden="true" />
          <h2 className="text-xl font-semibold tracking-tight">Typography</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Inter Variable (Interface)</CardTitle>
              <CardDescription>
                Self-hosted sans-serif for headings, body, and UI controls.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Display · 30px / Bold
                </p>
                <p className="text-3xl font-bold tracking-tight">See deeper. Build better.</p>
              </div>
              <div className="space-y-1">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Heading · 20px / Semibold
                </p>
                <p className="text-xl font-semibold tracking-tight">Engineering Audit Overview</p>
              </div>
              <div className="space-y-1">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Body · 14px / Regular
                </p>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Clear, high-contrast typography engineered for dense technical findings,
                  remediation steps, and multi-viewport reports.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>JetBrains Mono Variable (Technical)</CardTitle>
              <CardDescription>
                Self-hosted monospace for URLs, selectors, codes, and metrics.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-md border border-border bg-background p-4 font-mono text-xs sm:text-[13px] leading-relaxed overflow-x-auto">
                <div className="text-muted-foreground"># Design system token sample</div>
                <div>
                  <span className="text-primary dark:text-accent">GET</span> /api/v1/health →{' '}
                  <span className="text-success">200 OK</span>
                </div>
                <div>
                  <span className="text-muted-foreground">primary:</span> #7657F6
                </div>
                <div>
                  <span className="text-muted-foreground">surface:</span> #182235
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Brand SVG assets served from <code className="text-foreground">/brand/</code>{' '}
                (derived from <code className="text-foreground">SiteSageLogo.jpeg</code>).
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      <Separator />

      <section id="components" className="scroll-mt-24 space-y-5">
        <div className="flex items-center gap-2.5">
          <Layers className="h-5 w-5 text-primary dark:text-accent" aria-hidden="true" />
          <h2 className="text-xl font-semibold tracking-tight">Component Primitives</h2>
        </div>

        <Tabs defaultValue="controls">
          <TabsList aria-label="Component categories">
            <TabsTrigger value="controls">Buttons &amp; Badges</TabsTrigger>
            <TabsTrigger value="inputs">Inputs &amp; Validation</TabsTrigger>
            <TabsTrigger value="alerts">Alerts</TabsTrigger>
          </TabsList>

          <TabsContent value="controls">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Button Variants &amp; Sizes</CardTitle>
                  <CardDescription>
                    Consistent hover, disabled, loading, and focus-ring states.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2.5">
                    <Button variant="default">Primary</Button>
                    <Button variant="secondary">Secondary</Button>
                    <Button variant="outline">Outline</Button>
                    <Button variant="ghost">Ghost</Button>
                    <Button variant="destructive">Destructive</Button>
                    <Button variant="link">Link</Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button size="sm">Small</Button>
                    <Button size="default">Default</Button>
                    <Button size="lg">Large</Button>
                    <Button isLoading>Loading</Button>
                    <Button disabled>Disabled</Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Badges &amp; Severity Mapping</CardTitle>
                  <CardDescription>
                    Mapped directly from <code className="text-xs">FINDING_SEVERITIES</code> in{' '}
                    <code className="text-xs">@sitesage/shared</code>.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="default">Default</Badge>
                    <Badge variant="secondary">Secondary</Badge>
                    <Badge variant="outline">Outline</Badge>
                    <Badge variant="success">Success</Badge>
                    <Badge variant="warning">Warning</Badge>
                    <Badge variant="danger">Danger</Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {FINDING_SEVERITIES.map((severity) => (
                      <SeverityBadge key={severity} severity={severity} />
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="inputs">
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle>URL Input Validation Demo</CardTitle>
                <CardDescription>
                  Client-side syntax check only. Real URL submission and server-side SSRF validation
                  will be implemented in Phases 4 and 5.
                </CardDescription>
              </CardHeader>
              <form onSubmit={handleUrlCheck} noValidate>
                <CardContent className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="demo-url-input">Target website URL</Label>
                    <Input
                      id="demo-url-input"
                      type="url"
                      mono
                      placeholder="https://example.com"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        if (validation) setValidation(null);
                      }}
                      aria-invalid={validation ? !validation.valid : undefined}
                      aria-describedby={validation ? 'demo-url-feedback' : undefined}
                    />
                  </div>
                  {validation && (
                    <Alert id="demo-url-feedback" variant={validation.valid ? 'success' : 'danger'}>
                      <AlertTitle>
                        {validation.valid ? 'Syntax valid' : 'Invalid URL syntax'}
                      </AlertTitle>
                      <AlertDescription>{validation.message}</AlertDescription>
                    </Alert>
                  )}
                </CardContent>
                <CardFooter>
                  <Button type="submit">Validate syntax</Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setUrlInput('');
                      setValidation(null);
                    }}
                  >
                    Clear
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </TabsContent>

          <TabsContent value="alerts">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Alert variant="info">
                <AlertTitle>Informational</AlertTitle>
                <AlertDescription>
                  Use for neutral platform context, methodology notes, and scan configuration tips.
                </AlertDescription>
              </Alert>
              <Alert variant="success">
                <AlertTitle>Success</AlertTitle>
                <AlertDescription>
                  Use when validations succeed, audits complete, or settings are persisted.
                </AlertDescription>
              </Alert>
              <Alert variant="warning">
                <AlertTitle>Warning</AlertTitle>
                <AlertDescription>
                  Use for degraded conditions, rate-limit notices, or medium-severity advisories.
                </AlertDescription>
              </Alert>
              <Alert variant="danger">
                <AlertTitle>Error / Critical</AlertTitle>
                <AlertDescription>
                  Use for validation failures, blocked SSRF targets, or critical engineering issues.
                </AlertDescription>
              </Alert>
            </div>
          </TabsContent>
        </Tabs>
      </section>

      <Separator />

      <section id="states" className="scroll-mt-24 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Code2 className="h-5 w-5 text-primary dark:text-accent" aria-hidden="true" />
            <h2 className="text-xl font-semibold tracking-tight">Standardized UI States</h2>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Preview UI state">
            {(['empty', 'loading', 'success', 'error'] as const).map((state) => (
              <Button
                key={state}
                size="sm"
                variant={demoState === state ? 'default' : 'outline'}
                onClick={() => setDemoState(state)}
                aria-pressed={demoState === state}
                className="capitalize"
              >
                {state}
              </Button>
            ))}
          </div>
        </div>

        {demoState === 'empty' && (
          <EmptyState
            title="No audits submitted yet"
            description="Standard empty state pattern shown before a user runs their first website analysis."
            action={
              <Button size="sm" variant="outline" onClick={() => setDemoState('loading')}>
                Preview loading state
              </Button>
            }
          />
        )}
        {demoState === 'loading' && (
          <LoadingState
            title="Analyzing target page..."
            description="Standard loading skeleton pattern with live status region for screen readers."
          />
        )}
        {demoState === 'success' && (
          <SuccessState
            title="Operation completed"
            description="Standard confirmation pattern used after saving changes or completing a workflow."
            action={
              <Button size="sm" variant="outline" onClick={() => setDemoState('empty')}>
                Reset preview
              </Button>
            }
          />
        )}
        {demoState === 'error' && (
          <ErrorState
            title="Unable to complete request"
            description="Standard error state pattern with clear recovery guidance and retry affordance."
            onRetry={() => setDemoState('loading')}
          />
        )}
      </section>
    </div>
  );
}
