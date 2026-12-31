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

- Fields: `userId` (ref `User`), `targetUrl`, `normalizedUrl`, `hostname`, `status` (`queued` | `running` | `completed` | `failed`), `scores` (nullable 0–100; default `null`), `summary` (non-negative int counts; default `0`), `scanMeta`, `errorMessage`, `startedAt`, `completedAt`, `createdAt`, `updatedAt`.
- Indexes: `{ userId: 1, createdAt: -1 }`, `{ userId: 1, normalizedUrl: 1, createdAt: -1 }`, `{ status: 1, createdAt: 1 }`.

### `audit_findings`

- Fields: `auditId` (ref `Audit`), `userId` (ref `User`), `category`, `severity`, `ruleId`, `title`, `description`, `impact`, `recommendation`, `source`, `evidence` (structured typed subdocument), `explanation` (nullable subdocument for Phase 11), `createdAt`, `updatedAt`.
- Indexes: `{ auditId: 1, severity: 1, category: 1 }`, `{ userId: 1, auditId: 1 }`, `{ auditId: 1, ruleId: 1 }`.

## Security Baseline

- `x-powered-by` disabled; `helmet` strict API CSP (`default-src 'none'; frame-ancestors 'none'`, `useDefaults: false`) & `same-site` CORP.
- Strict CORS origin allowlist (`CORS_ORIGIN`, wildcard `*` rejected when validating env). Runs before the rate limiter so allowed browsers receive CORS headers on `429` responses; pair with edge/reverse-proxy rate limiting for spoofed-origin flood protection in production (Phase 14).
- Rate limiting (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`) returning standardized `429` envelopes.
- Request ID propagation via `X-Request-Id` (validated safe pattern or freshly generated UUID).
- `1mb` JSON payload limit returning `413 PAYLOAD_TOO_LARGE`.
- Error handler never exposes stack traces, DB URIs, or MongoDB duplicate-key internals.
- Note for future `.lean()` queries: Mongoose `toJSON`/`toObject` transforms do not execute on `.lean()` results; always rely on `passwordHash` `select: false` or explicit field projections.
