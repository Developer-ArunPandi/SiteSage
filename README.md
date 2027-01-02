# SiteSage

> See deeper. Build better.

AI-Powered Website Engineering Intelligence Platform — built as a modular monolith with TypeScript across frontend, backend API, and shared contracts.

## Repository Structure

```text
.
├── apps/
│   ├── api/            # Node.js + Express + TypeScript backend API (REST /api/v1)
│   └── web/            # React + Vite + TypeScript frontend
├── packages/
│   └── shared/         # Shared domain constants and API response contracts
├── SiteSageLogo.jpeg   # Brand identity reference sheet (existing asset)
├── .env.example        # Environment variable template
├── eslint.config.mjs   # Root ESLint flat configuration
├── tsconfig.base.json  # Shared strict TypeScript configuration
└── package.json        # npm workspaces and root scripts
```

> **Note on brand assets:** No SVG brand assets are currently present in the repository — only `SiteSageLogo.jpeg` (brand reference sheet). It has been kept untouched.

## Prerequisites

- Node.js `>= 22.0.0`
- npm `>= 10.0.0`

## Getting Started

```bash
npm install
cp .env.example .env
npm run build
```

Run checks across all workspaces:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test
```

Development servers (build `@sitesage/shared` first on a fresh clone, then run in separate terminals):

```bash
npm run dev:api   # http://localhost:4000/api/v1/health
npm run dev:web   # http://localhost:5173
```

> Note: Running `npm test` automatically builds `@sitesage/shared` via `pretest`. Run `npm run build` before invoking workspace-scoped `dev`/`test` scripts on a fresh clone.

## UI Design System (Phase 1)

- **Tailwind CSS v4** with CSS-first `@theme` tokens in `apps/web/src/index.css`
- **Brand palette:** `#7657F6` (Primary), `#A78BFA` (Accent), `#101827` (Dark bg), `#182235` (Surface), `#F8FAFC` (Light bg / dark text), `#94A3B8` (Muted), `#22C55E` (Success), `#F59E0B` (Warning), `#EF4444` (Danger)
- **Self-hosted typography:** `Inter Variable` (UI) and `JetBrains Mono Variable` (technical data)
- **Reusable primitives (`apps/web/src/components/ui/`):** `Button`, `Badge`, `SeverityBadge`, `Card`, `Input`, `Label`, `Alert`, `Tabs`, `Dialog`, `Separator`, `Tooltip`, `Skeleton`, and standardized `LoadingState`, `EmptyState`, `ErrorState`, and `SuccessState`
- **Brand SVG assets (`apps/web/public/brand/`):** `sitesage-mark.svg`, `favicon.svg`, `sitesage-logo.svg`, and `sitesage-logo-dark.svg`
- **Theme & layout:** Dark-first `ThemeProvider` + `ThemeToggle` (persisted in `localStorage`) and responsive `AppShell` with Escape-dismissible mobile drawer navigation

## Backend & Database Foundation (Phase 2)

- **MongoDB / Mongoose models (`apps/api/src/models/`):** `User`, `Audit`, and `AuditFinding` with strict schemas, indexes, timestamps, ownership fields (`userId`), password redaction (`select: false` + JSON transform), and nullable audit scores (no fake defaults)
- **REST API documentation:** [docs/API.md](docs/API.md)
- **Security middleware:** `helmet`, strict allowlist `cors` (no wildcards), `express-rate-limit`, `X-Request-Id` correlation, Zod request validator, and centralized error handling (`400`/`403`/`404`/`409`/`413`/`429`/`500`/`503`)
- **Health endpoints:** `GET /api/v1`, `GET /api/v1/health`, and `GET /api/v1/health/ready` (pings MongoDB)

## Authentication & RBAC (Phase 3)

- **Backend auth (`apps/api/src/modules/auth/`):** `bcrypt` password hashing, HttpOnly `SameSite=Lax` cookies with HS256 JWT access tokens and rotating SHA-256-hashed refresh sessions (`refresh_sessions` MongoDB collection with TTL index and token-reuse family revocation)
- **RBAC:** `USER` and `ADMIN` roles enforced server-side (`createRequireAuth`, `requireRole`, `assertOwnershipOrAdmin`); registration always assigns `USER`
- **Dedicated auth rate limiter:** `AUTH_RATE_LIMIT_MAX_REQUESTS` on `/auth/register`, `/auth/login`, `/auth/refresh`
- **Frontend (`apps/web/src/components/auth/AuthSection.tsx`):** TanStack Query session/auth integration with single-flight 401 refresh retry, Zod client validation, loading/empty/error/success states, and role-gated ADMIN user directory

## Dashboard & URL Submission (Phase 4)

- **Shared URL validation & normalization (`packages/shared/src/audits.ts`):** single source of truth used by both frontend and backend (blocks non-`http(s)`, embedded credentials, and obvious localhost/private/link-local literals; full DNS/redirect SSRF hardening runs in Phase 5)
- **Backend API (`/api/v1/audits`):** `POST`, `GET` (paginated/filtered/ReDoS-safe search), `GET /stats` (MongoDB aggregation), `GET /:id`, `DELETE /:id` (cascades `AuditFinding` cleanup) — all auth-protected with strict ownership verification and dedicated submit rate limiter
- **Frontend (`apps/web/src/components/dashboard/DashboardSection.tsx`):** Zustand filter/pagination store + TanStack Query live integration, real KPI cards (`—` when no scores exist), details & delete confirmation dialogs, and loading/empty/error/success states

## Secure Browser Scanning (Phase 5)

- **SSRF guard (`apps/api/src/modules/scanner/ssrf-guard.ts`):** strict `http:`/`https:` protocol allowlist, cloud metadata/internal hostname blocking, full IPv4 & IPv6 range blocking (including RFC1918, loopback, link-local, CGNAT, multicast, NAT64, 6to4, and `::ffff:` IPv4-mapped IPv6), and fail-closed DNS resolution checking every returned record
- **Isolated Playwright worker (`apps/api/src/modules/scanner/browser-worker.ts`):** headless Chromium in isolated context (`serviceWorkers: 'block'`, `acceptDownloads: false`, `ignoreHTTPSErrors: false`), per-request `context.route` SSRF revalidation, redirect revalidation & max-hop cap, timeout, and clean resource teardown
- **Scan orchestrator (`apps/api/src/modules/scanner/scan-orchestrator.ts`):** atomic `queued`/`failed` → `running` claim, concurrency semaphore (`SCANNER_MAX_CONCURRENT`), sanitized error persistence, and `POST /api/v1/audits/:id/scan` (`202 Accepted`)
- **Frontend:** `Run scan` / `Retry scan` controls, conditional 3s polling while audits are running, and real `scanMeta` display in the Details dialog

> **Note:** For real browser execution, ensure Chromium is installed (`npx playwright install chromium --workspace=@sitesage/api`).

## Performance Audit (Phase 6)

- **In-context Web Vitals collection (`apps/api/src/modules/scanner/browser-worker.ts`):** collects real `TTFB`, `FCP`, `LCP`, `CLS`, `DOMContentLoaded`, `Load`, transfer/decoded bytes, request count, render-blocking scripts/stylesheets, and large resources **inside the SSRF-guarded Playwright context** (zero unguarded external browser subprocesses)
- **Deterministic Performance Analyzer (`apps/api/src/modules/analyzers/performance/performance.analyzer.ts`):** calibrates 0–100 score strictly from measured Core Web Vitals (returns `null` if unmeasured — no fake scores), emits evidence-based findings, and includes `extractMetricsFromLighthouseLhr()` adapter for optional Lighthouse JSON reports
- **Findings API & UI:** `GET /api/v1/audits/:id/findings` (paginated, category/severity filters, ownership-protected) and `PerformanceDetailsPanel` in the Dashboard Details modal

## SEO Audit (Phase 7)

- **Rendered HTML capture (`apps/api/src/modules/scanner/browser-worker.ts`):** captures rendered HTML (`<= 2 MB`) and response headers (including `X-Robots-Tag`) inside the SSRF-guarded Playwright context — performs zero unguarded outbound HTTP requests
- **Deterministic Cheerio Analyzer (`apps/api/src/modules/analyzers/seo/seo.analyzer.ts`):** scores document title, meta description, indexability (`meta robots`, `googlebot`, `X-Robots-Tag`), canonical link resolution & mismatch, `html[lang]`, viewport meta, heading hierarchy (`h1` count & skipped levels), image `alt` attributes, link anchor text, Open Graph / Twitter Card metadata, and JSON-LD parse validity (returns `score: null` for empty HTML)
- **Persistence & UI:** nullable `seoMetrics` subdocument on `Audit`, combined `scores.overall` averaging non-null category scores, `GET /api/v1/audits/:id/findings?category=seo`, and `SeoDetailsPanel` in the Dashboard Details modal

## Accessibility Audit (Phase 8)

- **In-context `axe-core` execution (`apps/api/src/modules/scanner/browser-worker.ts`):** injects local `axe-core` (`axe.source`) inside the SSRF-guarded Playwright page for HTML documents and evaluates `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `best-practice` rules with zero outbound network requests
- **Deterministic Accessibility Analyzer (`apps/api/src/modules/analyzers/accessibility/accessibility.analyzer.ts`):** maps `axe-core` impacts (`critical`/`serious`/`moderate`/`minor`) to SiteSage severities, tracks affected node counts and WCAG tags, filters non-HTTP `helpUrl` values, and returns `score: null` when zero rules were evaluated
- **Persistence & UI:** nullable `accessibilityMetrics` subdocument on `Audit`, combined `scores.overall` averaging non-null category scores, `GET /api/v1/audits/:id/findings?category=accessibility`, and `AccessibilityDetailsPanel` in the Dashboard Details modal

## Responsive Inspection (Phase 9)

- **Multi-viewport Playwright inspection (`apps/api/src/modules/scanner/browser-worker.ts`):** tests `1440x900` (desktop), `768x1024` (tablet), and `390x844` (mobile) inside the existing SSRF-guarded Chromium context, checking viewport meta/zoom rules, horizontal overflow, overflowing selectors, `< 44x44px` tap targets, `< 12px` text, and clipped images
- **Deterministic Responsive Analyzer (`apps/api/src/modules/analyzers/responsive/responsive.analyzer.ts`):** computes 0–100 score (`null` if no viewports measured), emits per-viewport overflow findings and targeted sizing/zoom findings with CSS selectors and measured pixel values
- **Persistence & UI:** nullable `responsiveMetrics` subdocument on `Audit`, combined 4-category `scores.overall`, `GET /api/v1/audits/:id/findings?category=responsive`, and `ResponsiveDetailsPanel` in the Dashboard Details modal

## Implementation Roadmap

- [x] **Phase 0:** Repository foundation
- [x] **Phase 1:** UI design system
- [x] **Phase 2:** Database and backend foundation
- [x] **Phase 3:** Authentication and RBAC
- [x] **Phase 4:** Dashboard and URL submission
- [x] **Phase 5:** Secure browser scanning
- [x] **Phase 6:** Performance audit
- [x] **Phase 7:** SEO audit
- [x] **Phase 8:** Accessibility audit
- [x] **Phase 9:** Responsive inspection
- [ ] **Phase 10:** Technical checks and normalized findings
- [ ] **Phase 11:** Explanation engine
- [ ] **Phase 12:** Audit report
- [ ] **Phase 13:** History and comparison
- [ ] **Phase 14:** Settings and deployment
