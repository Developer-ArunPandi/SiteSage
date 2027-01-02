# SiteSage REST API Reference (Phase 2 Foundation)

Base prefix: `/api/v1` (configurable via `API_PREFIX`).

## Standard Response Envelopes

### Success

```json
{
  "success": true,
  "data": {},
  "meta": {
    "timestamp": "2026-12-31T00:00:00.000Z",
    "requestId": "uuid-or-safe-client-id"
  }
}
```

### Error

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": []
  },
  "meta": {
    "timestamp": "2026-12-31T00:00:00.000Z",
    "requestId": "uuid-or-safe-client-id"
  }
}
```

## Endpoints

### `GET /api/v1`

Returns API metadata and documented base endpoints.

- **200 OK**: `{ name, version, prefix, status, endpoints }`

### `GET /api/v1/health`

Liveness check. Reports API status and current Mongoose connection state.

- **200 OK**: `{ status: "ok", service: "sitesage-api", version, environment, uptimeSeconds, database }`

### `GET /api/v1/health/ready`

Readiness check. Actively pings MongoDB (`db.admin().ping()`).

- **200 OK**: `{ status: "ready", service: "sitesage-api", database: "connected", ping: true }`
- **503 Service Unavailable**: `SERVICE_UNAVAILABLE` with `{ status: "not_ready", service: "sitesage-api", database, ping: false }`

## Authentication & RBAC Endpoints (Phase 3)

Authentication uses short-lived HS256 JWT access tokens (`ss_access`, HttpOnly, `SameSite=Lax`, path `/`) and rotating refresh tokens (`ss_refresh`, HttpOnly, `SameSite=Lax`, path `/api/v1/auth`) hashed with SHA-256 in the `refresh_sessions` MongoDB collection. `Authorization: Bearer <token>` is also accepted for API clients.

### `POST /api/v1/auth/register`

- Body: `{ name, email, password }` (`password`: 8–128 chars, at least one letter and one number). Any submitted `role` field is ignored; accounts are always created with `role: "USER"`.
- **201 Created**: `{ user }` + sets `ss_access` and `ss_refresh` cookies.
- **409 Conflict**: duplicate email. **429**: auth rate limit exceeded.

### `POST /api/v1/auth/login`

- Body: `{ email, password }`. Uses `bcrypt.compare` with dummy compare on unknown emails.
- **200 OK**: `{ user }` + sets cookies.
- **401 Unauthorized**: invalid credentials. **403 Forbidden**: deactivated account.

### `POST /api/v1/auth/refresh`

- Atomically rotates `ss_refresh` cookie (`findOneAndUpdate` prevents concurrent double-rotation), revokes previous token, and issues new cookies. Reusing a revoked token revokes the entire session `familyId` immediately. Uses the general API rate limiter so unauthenticated session checks do not exhaust the login/register brute-force bucket.
- **200 OK**: `{ user }`. **401 Unauthorized**: missing, expired, invalid, or reused token.

### `POST /api/v1/auth/logout`

- Revokes current `ss_refresh` session (if present) and clears auth cookies (`200 OK`).

### `POST /api/v1/auth/logout-all` _(requires auth)_

- Revokes all active refresh sessions for the authenticated user and clears cookies (`200 OK`).

### `GET /api/v1/auth/me` _(requires auth)_

- Returns fresh user record from MongoDB (`200 OK`), never stale JWT claims alone.

### `GET /api/v1/admin/users` _(requires `ADMIN` role)_

- Query: `page` (default `1`), `limit` (default `20`, max `100`), optional `role`, optional `search` (regex-escaped against ReDoS).
- **200 OK**: paginated `{ items, pagination }`. **403 Forbidden**: non-admin users.

### `PATCH /api/v1/admin/users/:id/role` _(requires `ADMIN` role)_

- Body: `{ role: "USER" | "ADMIN" }`. Prevents self-demotion (`400 BAD_REQUEST`).

### `PATCH /api/v1/admin/users/:id/status` _(requires `ADMIN` role)_

- Body: `{ isActive: boolean }`. Prevents self-deactivation (`400 BAD_REQUEST`). Deactivating a user immediately revokes all active refresh sessions.

## Audit Submission & Dashboard Endpoints (Phase 4)

All `/api/v1/audits` endpoints require authentication (`ss_access` HttpOnly cookie or `Authorization: Bearer <token>`). Audits always start with `status: "queued"` and `scores: { overall: null, ... }` (no fake scores). Real Playwright scanning begins in Phase 5.

### `POST /api/v1/audits`

- Body: `{ url }` (max 2048 chars, `http:`/`https:` only, no embedded credentials, obvious localhost/private/link-local IPv4/IPv6 literals rejected). Rate-limited by `AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS`.
- Ignores any client-supplied `userId`, `status`, or `scores`.
- **201 Created**: `{ audit }`. **400**: validation error. **429**: rate limit exceeded.

### `GET /api/v1/audits`

- Query: `page` (default `1`), `limit` (default `10`, max `100`), optional `status`, optional `search` (regex-escaped against ReDoS).
- Strictly scoped to the authenticated user's `userId`.
- **200 OK**: paginated `{ items, pagination }`.

### `GET /api/v1/audits/stats`

- Real MongoDB aggregation returning `{ totalAudits, queued, running, completed, failed, averageOverallScore }` (`averageOverallScore` is `null` when no completed audits have scores).

### `POST /api/v1/audits/:id/scan` _(Phase 5–9)_

- Atomically transitions an owned `queued` or `failed` audit to `running` and executes the isolated headless Playwright worker behind mandatory SSRF protections (DNS resolution checks, IPv4/IPv6/mapped-IPv6/metadata blocking, protocol allowlist, per-request route interception, redirect-hop limit & revalidation, timeout, and concurrency semaphore).
- As of Phase 9, collects Web Vitals/navigation/resource metrics, rendered HTML/headers, in-context `axe-core` WCAG results, and multi-viewport responsive layout metrics (`1440x900`, `768x1024`, `390x844`) inside the guarded Chromium context. Runs the performance (Phase 6), SEO (Phase 7), accessibility (Phase 8), and responsive (Phase 9) analyzers, persists category metrics/scores, `scores.overall` (average of non-null category scores), findings, and `summary` counts. `technical` remains `null` until Phase 10.
- **202 Accepted**: `{ audit }` (`status: "running"`). **400**: invalid ObjectId. **401**: unauthenticated. **403**: non-owner. **404**: not found. **409**: already running or completed. **429**: rate limit exceeded.

### `GET /api/v1/audits/:id/findings` _(Phase 6)_

- Query: `page` (default `1`), `limit` (default `50`, max `100`), optional `category`, optional `severity`.
- Enforces `assertOwnershipOrAdmin`. Returns paginated real `AuditFindingDto` records persisted by analyzers.
- **200 OK**: `{ items, pagination }`. **400**: invalid ID/query. **401**: unauthenticated. **403**: non-owner. **404**: not found.

### `GET /api/v1/audits/:id`

- Enforces `assertOwnershipOrAdmin`. **200 OK**: `{ audit }`. **400**: invalid ObjectId. **403**: forbidden. **404**: not found.

### `DELETE /api/v1/audits/:id`

- Enforces `assertOwnershipOrAdmin`. Permanently deletes the audit and cascades `AuditFinding.deleteMany({ auditId })`.
- **200 OK**: `{ deleted: true, id }`.

## Error Codes

| Code                    | HTTP Status | Meaning                                            |
| ----------------------- | ----------- | -------------------------------------------------- |
| `BAD_REQUEST`           | 400         | Invalid request semantics                          |
| `VALIDATION_ERROR`      | 400         | Zod or Mongoose schema validation failed           |
| `INVALID_JSON`          | 400         | Malformed JSON request body                        |
| `INVALID_ID`            | 400         | Invalid MongoDB ObjectId format                    |
| `PAYLOAD_TOO_LARGE`     | 413         | JSON body exceeded `1mb` limit                     |
| `UNAUTHORIZED`          | 401         | Authentication required (Phase 3+)                 |
| `FORBIDDEN`             | 403         | Insufficient role or ownership (Phase 3+)          |
| `CORS_FORBIDDEN`        | 403         | Origin not listed in `CORS_ORIGIN` allowlist       |
| `NOT_FOUND`             | 404         | Endpoint or resource does not exist                |
| `CONFLICT`              | 409         | Unique constraint violation (e.g. duplicate email) |
| `RATE_LIMIT_EXCEEDED`   | 429         | Request quota exceeded within window               |
| `SERVICE_UNAVAILABLE`   | 503         | Database or upstream dependency unavailable        |
| `INTERNAL_SERVER_ERROR` | 500         | Unexpected server error (sanitized)                |

## Database Collections & Indexes (MongoDB / Mongoose)

### `users`

- Fields: `email` (unique, lowercase), `passwordHash` (`select: false`, stripped from JSON/Object), `name`, `role` (`USER` | `ADMIN`, default `USER`), `isActive`, `lastLoginAt`, `createdAt`, `updatedAt`.
- Indexes: `{ email: 1 }` (unique), `{ role: 1, isActive: 1 }`.

### `audits`

- Fields: `userId` (ref `User`), `targetUrl`, `normalizedUrl`, `hostname`, `status` (`queued` | `running` | `completed` | `failed`), `scores` (nullable 0–100; default `null`), `summary` (non-negative int counts; default `0`), `scanMeta`, `performanceMetrics` (nullable subdocument, `source: "playwright" | "lighthouse"`), `seoMetrics` (nullable subdocument, `source: "cheerio"`), `accessibilityMetrics` (nullable subdocument, `source: "axe-core"`), `responsiveMetrics` (nullable subdocument, `source: "playwright"`), `errorMessage`, `startedAt`, `completedAt`, `createdAt`, `updatedAt`.
- Indexes: `{ userId: 1, createdAt: -1 }`, `{ userId: 1, normalizedUrl: 1, createdAt: -1 }`, `{ status: 1, createdAt: 1 }`.

### `audit_findings`

- Fields: `auditId` (ref `Audit`), `userId` (ref `User`), `category`, `severity`, `ruleId`, `title`, `description`, `impact`, `recommendation`, `source`, `evidence` (structured typed subdocument), `explanation` (nullable subdocument for Phase 11), `createdAt`, `updatedAt`.
- Indexes: `{ auditId: 1, severity: 1, category: 1 }`, `{ userId: 1, auditId: 1 }`, `{ auditId: 1, ruleId: 1 }`.

### `refresh_sessions`

- Fields: `userId` (ref `User`), `tokenHash` (unique SHA-256 hex, 64 chars), `familyId` (rotation family UUID), `expiresAt` (TTL index `expireAfterSeconds: 0`), `revokedAt`, `replacedByHash`, `userAgent`, `ipAddress`, `createdAt`, `updatedAt`.
- Indexes: `{ tokenHash: 1 }` (unique), `{ expiresAt: 1 }` (TTL), `{ userId: 1, revokedAt: 1 }`, `{ familyId: 1 }`.

## Security Baseline

- `x-powered-by` disabled; `helmet` strict API CSP (`default-src 'none'; frame-ancestors 'none'`, `useDefaults: false`) & `same-site` CORP.
- Strict CORS origin allowlist (`CORS_ORIGIN`, wildcard `*` rejected when validating env). Runs before the rate limiter so allowed browsers receive CORS headers on `429` responses; pair with edge/reverse-proxy rate limiting for spoofed-origin flood protection in production (Phase 14).
- Rate limiting (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`) returning standardized `429` envelopes.
- Request ID propagation via `X-Request-Id` (validated safe pattern or freshly generated UUID).
- `1mb` JSON payload limit returning `413 PAYLOAD_TOO_LARGE`.
- Error handler never exposes stack traces, DB URIs, or MongoDB duplicate-key internals.
- Note for future `.lean()` queries: Mongoose `toJSON`/`toObject` transforms do not execute on `.lean()` results; always rely on `passwordHash` `select: false` or explicit field projections.
