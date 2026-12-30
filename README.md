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

## Implementation Roadmap

- [x] **Phase 0:** Repository foundation
- [ ] **Phase 1:** UI design system
- [ ] **Phase 2:** Database and backend foundation
- [ ] **Phase 3:** Authentication and RBAC
- [ ] **Phase 4:** Dashboard and URL submission
- [ ] **Phase 5:** Secure browser scanning
- [ ] **Phase 6:** Performance audit
- [ ] **Phase 7:** SEO audit
- [ ] **Phase 8:** Accessibility audit
- [ ] **Phase 9:** Responsive inspection
- [ ] **Phase 10:** Technical checks and normalized findings
- [ ] **Phase 11:** Explanation engine
- [ ] **Phase 12:** Audit report
- [ ] **Phase 13:** History and comparison
- [ ] **Phase 14:** Settings and deployment
