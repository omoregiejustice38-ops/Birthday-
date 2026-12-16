# Cloudflare Workers Backend Migration Audit

Date: 2026-12-16
Target repository: `omoregiejustice38-ops/Birthday-`
Target branch: `cloudflare-migration`
Target Worker: `forever-queen-70th.foreverqueen.workers.dev`
Existing production domain preserved: `forever-queen-invite.vercel.app`

## Root Cause of Previous Deployment Failure

The initial `cloudflare-migration` Worker attempt failed during bundling/execution because `worker.ts` imported `express` (`body-parser` -> `raw-body` -> `iconv-lite`) and wrapped it via `cloudflare:node`'s `httpServerHandler`. Additionally, the compatibility router (`server/workerRouterCompat.ts`) replaced Express `Router` returns with a custom `WorkerRouter`, breaking local Express entry points (`server.ts`, `api/index.ts`) and Express-based test suites, while leaving `node:crypto`, `Buffer`, and isolate-local `Map` stores in place for session revocation and login rate limiting.

## Worker-Native Architecture

The backend is now separated cleanly into framework-independent Fetch handlers and thin runtime adapters:

1. **Cloudflare Worker Entry Point (`worker.ts`)**:
   - Routes `/api` and `/api/*` exclusively through `handleWorkerApiRequest` (`server/worker/apiHandler.ts`).
   - Unknown `/api/*` endpoints always return structured `404` JSON responses and never fall through to `env.ASSETS` (`index.html`).
   - Non-`/api/*` routes serve static SPA assets from `env.ASSETS` with security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`).
   - Exports the `AdminAuthState` Durable Object class for Wrangler binding.

2. **Shared Fetch Handlers (`server/handlers/rsvpHandlers.ts`, `server/handlers/adminHandlers.ts`)**:
   - Implement all public RSVP endpoints (`/api/rsvp/event/:slug`, `/api/rsvp/register`, `/api/rsvp/lookup`) and all protected admin endpoints (`/api/admin/auth-status`, `/api/admin/login`, `/api/admin/logout`, `/api/admin/me`, `/api/admin/events`, `/api/admin/events/:eventId`, `/overview`, `/zones`, `/tables`, `/categories`, `/category-rules`, `/eligibility`, `/seats/:seatId/block`, `/rsvps/:rsvpId/reassign`, `/rsvps/:rsvpId/cancel`, `PATCH /rsvps/:rsvpId`, `DELETE /rsvps/:rsvpId`, `/attendees/:attendeeId/checkin`, `/attendees/:attendeeId/undo-checkin`, `/vouchers/verify`) once, with zero Express or Node HTTP runtime dependencies.
   - Express local dev (`server.ts`) and Vercel serverless (`api/index.ts`) remain intact via thin adapters (`server/routes/rsvpRoutes.ts`, `server/routes/adminRoutes.ts`, `server/routes/expressBridge.ts`) that delegate to the same handler logic.

3. **Explicit Worker Environment Bindings (`server/config/runtimeConfig.ts`)**:
   - Resolves `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `APP_URL`, `CORS_ALLOWED_ORIGINS`, `ASSETS`, and `ADMIN_AUTH_DO` from Worker `env` bindings first, falling back to `process.env` for Node local development/Vercel.
   - Keeps Supabase secret keys and admin credentials strictly server-side.

4. **Shared Security State via Cloudflare Durable Objects (`server/durableObjects/AdminAuthState.ts`)**:
   - SQLite-backed Durable Object (`new_sqlite_classes: ["AdminAuthState"]` in `wrangler.jsonc`) maintaining three tables:
     - `login_rate_limits`: per-client IP attempt counters and 15-minute lockout windows shared globally across all Worker isolates.
     - `revoked_tokens`: logged-out session `jti` revocations shared across all isolates and pruned automatically upon expiration.
     - `cluster_secrets`: consistent cluster-wide fallback HMAC secret when `ADMIN_SESSION_SECRET` is not explicitly configured.

5. **Web Crypto Authentication (`server/services/adminAuth.ts`)**:
   - Uses `crypto.subtle` (HMAC-SHA256 signing/verification, SHA-256 hashing) and `crypto.getRandomValues` instead of `node:crypto` and `Buffer`.
   - Enforces timing-safe password comparison using fixed-length SHA-256 digests (`verifyAdminPasswordAsync`).

6. **Request Validation & HTTP Hardening (`server/http/responseUtils.ts`)**:
   - Measures UTF-8 payload byte length (not UTF-16 string length) and enforces a strict 32 KB JSON limit (`413`), rejects non-JSON write content types (`415`), and rejects malformed JSON (`400`).
   - Uses trusted Cloudflare `CF-Connecting-IP` for login rate limiting (`X-Forwarded-For` ignored unless Worker direct peer IP unavailable in local testing).
   - Restricts CORS to same-origin requests or explicit `CORS_ALLOWED_ORIGINS` / `APP_URL` origins (never `*`).
   - Sets `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin` on API responses.

## Required Cloudflare Worker Environment Variables & Secrets

Set via Wrangler secrets or Cloudflare Dashboard (never committed to Git):
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` (Secret)
- `ADMIN_PASSWORD` (Secret)
- `ADMIN_SESSION_SECRET` (Secret — strongly recommended for explicit key rotation/control)
- `APP_URL` (Optional; e.g., `https://forever-queen-70th.foreverqueen.workers.dev`)
- `CORS_ALLOWED_ORIGINS` (Optional comma-separated origin allowlist)

## Preserved Event & Security Invariants

- Event slug `forever-queen-70th`, capacity `130`, max party size `2`.
- Open RSVP flow preserved (no invitation code check, no email verification/Resend).
- Existing Supabase PostgreSQL schema and RPC functions untouched.
- Admin dashboard and public invitation/RSVP routes remain separated.
