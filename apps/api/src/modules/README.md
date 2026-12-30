# API Modules (Modular Monolith)

Modules are added strictly according to the implementation roadmap:

- `auth/` — Registration, login, refresh/logout, RBAC middleware (Phase 3)
- `users/` — User model, profile, admin management (Phase 2–3, 14)
- `audits/` — Audit orchestration, history, comparison (Phase 2, 4, 13)
- `scanner/` — SSRF-hardened isolated Playwright worker (Phase 5)
- `analyzers/` — Category analyzers:
  - `performance/` (Phase 6)
  - `seo/` (Phase 7)
  - `accessibility/` (Phase 8)
  - `responsive/` (Phase 9)
  - `technical/` (Phase 10)
- `findings/` — Findings normalization & persistence (Phase 10)
- `explanations/` — Deterministic, evidence-based explanation engine (Phase 11)
