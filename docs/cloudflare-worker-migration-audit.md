# Cloudflare Workers Backend Migration Audit

Date: 2026-12-16
Target branch: `cloudflare-migration`
Scope: replace the Express/Node HTTP server adapter with native Workers request handling while preserving application behavior.

## Current deployment failure

`worker.ts` imports `express`, creates an Express application, starts a Node HTTP server on port 8787, and adapts it with `cloudflare:node`'s `httpServerHandler`. The reported build validation failure originates in Express' JSON parsing dependency chain (`body-parser` -> `raw-body` -> `iconv-lite`). The Vite frontend build succeeds; Worker validation fails before the application can serve traffic.

## Additional compatibility and correctness findings

1. **Express is embedded in the route layer, not only the entry point.** Both RSVP and admin route modules instantiate `Router()` and use Express request/response/middleware semantics. Replacing only `worker.ts` will not remove the dependency.
2. **Node-specific crypto APIs remain in the auth layer.** `server/supabaseClient.ts` and `server/services/adminAuth.ts` import `node:crypto` and use `Buffer`. These need an explicit Workers compatibility decision or a Web Crypto/base64url implementation with parity tests.
3. **Configuration is read through `process.env`.** Supabase URL/keys and admin secrets are read by the server modules. Worker secrets should be injected from the Worker environment, not bundled into the frontend or assumed to exist in `process.env`.
4. **Security state is isolate-local memory.** Admin token revocations and login rate-limit buckets are stored in module-level `Map` instances. Worker isolates can be restarted or run concurrently, so these maps do not provide globally consistent revocation/rate limiting. A shared durable store (for example Durable Objects) is required for production-grade behavior.
5. **Request metadata differs.** Existing handlers rely on Express fields such as `req.ip`, `req.params`, `req.query`, `req.body`, and response helpers. A Worker adapter must populate these deliberately, including trusted client-IP handling and query parsing.
6. **The admin router contains many endpoints.** The migration must preserve route methods, paths, validation, status codes, response bodies, auth checks, and cache headers; a partial port risks breaking the admin portal.

## Required migration approach

- Keep the existing Vercel/Express server entry point and route behavior intact.
- Introduce a Worker-native Fetch entry point and a small Worker-compatible routing/request-response layer; remove runtime Express imports from code bundled into the Worker.
- Keep domain/store operations and Supabase schema/RPC calls unchanged.
- Make environment configuration explicit and server-only.
- Replace or deliberately redesign isolate-local revocation/rate-limit state using shared storage, with documented semantics.
- Preserve the SPA asset fallback for non-`/api/*` requests.
- Add parity tests for all public RSVP endpoints and every admin route, including login, invalid/expired/revoked sessions, rate limiting, authorization failures, and malformed JSON.
- Run TypeScript checks, frontend build, route tests, and Wrangler dry-run/deploy validation before considering the Worker ready.

## Safety boundaries

- No Supabase schema/data changes.
- No secret values committed to Git or exposed to the browser.
- No production branch changes, merges, DNS changes, or live traffic cutover as part of this migration.
- Do not claim deployment success until Wrangler validation and live endpoint smoke tests pass.
