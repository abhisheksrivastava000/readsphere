# ReadSphere next-steps and launch plan

This is the execution plan for the next implementation work. It is intentionally synchronized with [TODO.md](./TODO.md): that file remains the feature-status checklist and full backlog; this file prioritizes what to do next, identifies observed bugs and launch blockers, and gives concrete development and release procedures.

## 1. Current state and launch target

### What exists today

- `apps/web` is a React/Vite prototype. The main shopping, sample reader, writing, community, and account surfaces use sample content and browser-local state; the current UI does not use the backend for most product behavior.
- `apps/api` is a NestJS/Prisma application with user/auth foundations, protected book lookup, and one synchronous ElevenLabs text-to-audio endpoint.
- `apps/admin` is only a frontend route scaffold. Admin catalog operations are not ready.
- PostgreSQL/Redis are declared in Docker Compose. Compose also declares API, web, and admin services, but those service definitions need fixes before they are usable together.
- The repo has working frontend type-check/build commands, but backend tests currently fail before running tests because the Jest configuration has a syntax error.

### Immediate product recommendation

Do not treat “launch” as “put the current preview on a public production URL.” First launch a controlled, private **web MVP** with:

1. Email accounts and a working session lifecycle.
2. A small, rights-cleared book catalog managed by staff.
3. Store discovery, book details, read-list, and a real Shelf.
4. A real, tested payment and entitlement path before accepting money.
5. A licensed full-book reader with saved progress.
6. Privacy, security, moderation, accessibility, monitoring, and support basics.

Google login, TOTP, AI features, generated book/article audio, subscriptions/rentals, Space community features, direct messages, user book publishing, and native mobile apps should be feature-gated or deferred unless launch scope explicitly requires them. This is a sequencing recommendation, not a change to the requested feature list; the full list remains tracked in [TODO.md](./TODO.md).

## 2. First work to do

Complete these tasks in order before implementing major new product features. Keep each change small, tested, and separately reviewable.

### Step 1 — Restore reliable API tests and establish a green baseline

**Observed bug/blocker:** `apps/api/jest.config.js` has an extra quote after `testRegex`. Running `pnpm -C apps/api test -- --runInBand` fails with a JavaScript `SyntaxError` while loading the Jest config, so no API tests execute.

**Actions**

1. Correct the Jest configuration syntax and ensure it discovers `*.spec.ts` files under the API source tree.
2. Repair the existing `apps/api/src/books/books.service.spec.ts`: the current file contains a duplicated, malformed Prisma mock fragment after the first `prismaMock` declaration.
3. Run API tests and fix only failures exposed by getting the test runner to execute. Do not mask failures or remove meaningful cases.
4. Add the smallest API test script needed for CI to run deterministically (for example, non-watch mode); avoid adding broad tooling unless needed.
5. Record the known-good commands and results in the project documentation/CI configuration.

**Acceptance criteria**

- `pnpm -C apps/api test -- --runInBand` starts Jest and executes the API specs.
- Book-service and audiobook-service tests pass.
- The existing API and web type-checks and web production build remain green.

### Step 2 — Fix auth endpoint and client/API URL contract

**Observed bugs/blockers**

- The frontend API helper attempts `POST /auth/refresh`, and the API docs list it, but `AuthController` has no refresh route. `RefreshTokenDto` exists but is unused. Expired access tokens therefore cannot use the advertised refresh flow.
- Vite proxies `/api` to the API service, but current web requests use root paths such as `/books`, `/auth/login`, and `/auth/refresh`. The API controllers are also mounted at root paths, not under `/api`. The current proxy does not route these calls as written.
- The current primary preview pages do not call the API at all; the older API-connected pages are not proof that the product is integrated.

**Actions**

1. Decide and document one URL convention: either same-origin `/api/...` with a configured API prefix/proxy, or an explicit API base URL with appropriate CORS rules. Use the same convention in development, tests, and production.
2. Implement refresh-token rotation using the existing persisted refresh-token model: validate signature, expiry, ownership, and revocation; revoke the consumed token; issue a new pair; reject replayed/expired tokens with an appropriate non-success status.
3. Make login failures return a proper HTTP authentication error instead of a success-shaped `{ error: ... }` response with a 200 status.
4. Ensure the client handles access-token refresh once, updates tokens only after a successful response, and clears session state on terminal authentication failure.
5. Add controller/service tests for valid refresh, expired/revoked token, replay, invalid credentials, logout, and the chosen URL contract.
6. Connect only the minimal web auth screens and profile to these APIs after the contract is stable. Keep unimplemented sign-in options clearly disabled rather than implying they work.

**Acceptance criteria**

- A fresh login, protected request, access-token expiry, refresh, and logout all have a tested, observable result.
- Every error response has an appropriate HTTP status; no invalid login looks like success.
- The web client can call API endpoints in local development and in the eventual production topology without relying on a mismatched proxy path.

### Step 3 — Make development startup repeatable and safe

**Observed launch blockers**

- `infra/docker-compose.yml` defines an admin build, but `apps/admin/Dockerfile` is absent.
- The web Dockerfile produces an Nginx image serving on port 80, while Compose publishes `5173:5173`. The container port mapping does not match the image's serving port.
- Compose starts the API container without an explicit migration/seed step. By contrast, `startup.sh` runs PostgreSQL/Redis in Docker and runs the API/web processes on the host. These are two different run modes and should not be confused.
- `infra/.env` is local development configuration. The checked-in example/default values are placeholders and must never be treated as production secrets.

**Actions**

1. Choose and document the supported local workflow:
   - **Web preview only:** Vite on the host; no database required.
   - **Local full stack:** PostgreSQL and Redis in Docker, API and web in host dev mode via `startup.sh`.
   - **Container smoke test:** only after fixing Dockerfiles/ports, health checks, migrations, and startup dependencies.
2. Fix Compose to match the chosen workflow. If Compose is intended to run web, align the published port with the Nginx container port; if it is intended to run Vite, use a development image/command and the Vite port intentionally.
3. Either add the missing admin Dockerfile and correct admin service contract or remove/disable that Compose service until it is implemented. Do not leave a default `docker compose up` path broken.
4. Add explicit API health/readiness endpoints and Compose health checks. Wait for healthy dependencies before API readiness.
5. Make migration and seed execution an explicit safe development/release operation. Do not automatically seed fixed demo users into production.
6. Add a startup/teardown check so Ctrl+C stops only processes started by the script and leaves shared Docker services/data untouched unless the operator explicitly asks to remove them.
7. Update README startup instructions and clearly state which URLs and services are expected in each run mode.

**Acceptance criteria**

- A new developer can follow one documented path from dependency setup to opening the app.
- The full-stack local path starts its dependencies, applies migrations, starts the API and web app, and reports their URLs.
- Container smoke tests use correct internal/external ports and fail clearly if a dependency is unhealthy.
- No local convenience setting or seed password can silently become a production configuration.

## 3. Bugs and technical debt to resolve before public launch

These are concrete repository findings or critical release risks. Fix the blockers first; track larger product work in the linked TODO checklist.

### P0 — Must fix before a usable integrated MVP

- [ ] Fix invalid `apps/api/jest.config.js` syntax; restore test execution.
- [ ] Fix malformed/duplicated Prisma mock code in `apps/api/src/books/books.service.spec.ts`.
- [ ] Implement the missing `/auth/refresh` route and token-rotation behavior, or remove the unsupported client/docs promise until it exists.
- [ ] Align frontend API paths, Vite proxy/API prefix, API controller paths, and production API origin.
- [ ] Change login failure from HTTP 200 `{ error: ... }` to a proper authentication failure.
- [ ] Resolve Compose web container port mismatch (`5173:5173` versus Nginx port 80).
- [ ] Resolve the Compose admin build pointing at a missing `apps/admin/Dockerfile`, or explicitly remove that service until it is supported.
- [ ] Add end-to-end smoke verification that the app, API, database, migrations, and authentication actually work together.

### P1 — Must fix before real accounts or money

- [ ] Replace local demo authentication/profile/catalog flows with API-backed, account-scoped state.
- [ ] Secure access/refresh token storage and session lifecycle; add verification, reset, abuse throttling, and security headers/rate limiting.
- [ ] Replace seeded fixed credentials and placeholder JWT/payment/provider secrets with environment-managed secrets. Fail closed if required production secrets are missing.
- [ ] Add server-side payment webhook verification, idempotency, refund/order state handling, and entitlement authorization before checkout is released.
- [ ] Add text-only comment validation and ownership/moderation on the server, not only in a local UI.
- [ ] Ensure protected book files and audio cannot be fetched through guessable/public storage URLs.
- [ ] Add backup/restore, error logging, health/monitoring, privacy retention/deletion, and incident/support procedures.

### P2 — Resolve as the matching feature phases are implemented

- [ ] Replace sample-only shelf/read-list/progress/highlights/quotes/goals/comments/ratings/requests with durable API persistence.
- [ ] Replace the hard-coded sample reader and demo dictionary with licensed book content, reader selection semantics, and a dictionary provider.
- [ ] Replace local story matching and sample recommendations with catalog-aware search/recommendations.
- [ ] Replace local Space chat, local publishing, temporary media URLs, and browser speech with authenticated, persisted, moderated services and durable generated audio.
- [ ] Implement accessible layouts, keyboard operation, touch/long-press selection, reduced-motion support, and screen-reader labels across real user flows.

## 4. Feature implementation sequence

This schedule maps directly to the phases in [TODO.md](./TODO.md). The first implementation PR should address Section 2 Steps 1–3, not begin payment, AI, or messaging work before the baseline can be tested and run.

### Phase 0 — Decisions, contracts, and developer baseline

**Do next**

1. Resolve P0 blockers above.
2. Confirm launch scope and business rules: ebook/audio purchase combinations, rental duration/price formula, subscription access, publishing visibility, moderation, and launch platforms.
3. Define resource/API contracts and extend the Prisma model for only the approved MVP first; add migrations and data ownership/retention rules.
4. Establish health endpoints, structured error conventions, deterministic test setup, CI checks, and a documented local environment.
5. Decide object storage and job queue responsibilities. Do not implement book/audio media flow until authorization and retention rules are known.

**Definition of done:** A developer can run the web preview and integrated API/database locally; backend tests execute; web/API contracts and MVP data ownership are documented.

### Phase 1 — Accounts and real Store

1. Complete email registration/login/logout/refresh, password verification/reset, email verification, and profile persistence.
2. Add Google OAuth and TOTP only when their credentials, recovery policy, and security tests are available.
3. Build staff/admin catalog management for book, author, genre, editions, rights, prices, and validated assets.
4. Connect Store, descriptions, title/author/genre search, read-list, requests, and recommendations to catalog APIs.
5. Add catalog authorization, pagination, filtering, validation, and UI loading/empty/error states.

**Definition of done:** A real signed-in account browses a rights-cleared catalog, requests a missing title, and sees its profile/read-list across sessions.

### Phase 2 — Payment, rental/subscription, and Shelf

1. Finalize provider, legal/tax, refund, currency, and web/mobile payment rules before coding checkout.
2. Implement server-created orders and provider checkout; grant access only after verified, idempotent webhooks.
3. Model ebook/audio entitlements independently; implement rentals/subscriptions, expiry, cancellation, refunds, and access revocation.
4. Connect detail-page buttons and authoritative quotes to checkout; display owned/rented status.
5. Build the actual Shelf, purchase history, rental expiration, and read-list separately.

**Definition of done:** Test purchases/rentals behave correctly for success, failure, duplicate webhooks, refund, expiry, and unauthorized access; no production payment runs in preview mode.

### Phase 3 — Full reading and reading data

1. Select and integrate the production EPUB reader with licensed sample files and content-protection rules.
2. Implement server-saved progress, bookmarks, reader preferences, reading sessions, highlights, saved quotes, notepad entries, and read goals.
3. Add word/line/paragraph/passage selection for pointer, touch long-press, and keyboard-accessible operation.
4. Connect dictionary lookup and test selected word context and unavailable words.
5. Test progress restoration, offline/online transitions if supported, multi-session conflict behavior, and entitlement checks.

**Definition of done:** An entitled user reads a full book, resumes at the saved position, and manages highlights/quotes/notes/goals from another session.

### Phase 4 — Reader community and AI

1. Add server-backed ratings and text-only comments, moderation/reporting, ownership, rate limits, and abuse handling.
2. Index licensed book content with source-location metadata and strict account/content access controls.
3. Implement book chat and passage explanation with citations and spoiler-safe reading-position boundaries.
4. Implement AI story search over available books and replace fixed recommendations with a privacy-aware service.
5. Add AI provider cost limits, prompt/data retention policy, user disclosure, failure handling, and tests for grounded answers.

**Definition of done:** No AI or community feature leaks unlicensed/private content; ratings/comments are shared, moderated, and attributable to authenticated users.

### Phase 5 — Audiobooks

1. Convert the existing synchronous ElevenLabs proof of concept into a queued job workflow with generation status, retries, cancellation, and idempotency.
2. Store generated assets durably and bind each asset to a book edition/article; expose only assets a user is entitled to access.
3. Add an accessible player with position, resume, speed, chapter navigation, and playback error handling.
4. Add audiobook purchase/rental to the entitlement model and Shelf.
5. Generate article audio for Space Listen, reusing assets instead of synthesizing on each play.

**Definition of done:** Audio is generated, retained, and played with authorized access, recoverable job failure, and resumable playback.

### Phase 6 — Space and messaging

1. Persist Markdown drafts, edit history, autosave, `.md` import/export, publication visibility, and durable media uploads.
2. Build the shared home/read feed and author pages; connect Read and Listen to the same article identity.
3. Add likes, follows, article comments, notifications as needed, and moderation workflows.
4. Add direct messaging only with authenticated identities, conversation access controls, blocking, reporting, abuse controls, and retention policy.

**Definition of done:** Multiple test accounts can publish/discover/listen/interact and message safely; media and posts survive reloads and are access-controlled.

### Phase 7 — Book Studio and launch hardening

1. Add private book projects, autosave/versioning, export, review, and a deliberate publish-to-catalog flow.
2. Complete notepad sync, goal automation/reminders, account settings, and profile controls.
3. Complete accessibility, privacy, security, performance, backup/restore, and operational review.
4. Run release-candidate tests in staging with realistic but non-sensitive test data.
5. Launch to a limited cohort, monitor issues, and widen availability only after operational acceptance.

**Definition of done:** Every launch-scope item has production-backed implementation, owner, tests, support instructions, and rollback plan.

## 5. How to run the app during development

The commands below describe the current repository workflow. Keep secrets in local environment files and never paste them into source control, plans, tickets, or logs.

### Prerequisites

- Node.js 20 or newer.
- pnpm 9, matching the package-manager declaration.
- Docker Desktop/daemon only for PostgreSQL, Redis, or container smoke tests.
- Local environment values appropriate for development. Do not reuse the placeholder JWT, payment, storage, or provider settings in production.

### Option A — Run the web preview only

This is the fastest route for UI review. It does not need PostgreSQL, Redis, or API authentication.

```bash
pnpm install
pnpm -C apps/web dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). Expect sample catalog content, local-only state, and disconnected purchase/authentication/AI actions; this is not a production app.

### Option B — Run the local API and web app

The repository's `startup.sh` runs PostgreSQL and Redis through Docker Compose, then runs Prisma migrations/client generation/seed and starts API and web dev servers on the host.

1. Start Docker Desktop.
2. Ensure `infra/.env` exists and is configured for local development. If creating it for the first time, copy the example and replace placeholders with local-only values; do not overwrite an existing file without checking its contents.
3. Install workspace dependencies:

   ```bash
   pnpm install
   ```

4. Start the stack:

   ```bash
   ./startup.sh
   ```

5. Open the Vite URL printed by the web process. The API listens on port 3000 by default.
6. Stop the processes with Ctrl+C. Before relying on the script for shared or important local data, fix/verify its teardown behavior; the script currently brings its Compose stack down when it exits.

The startup script runs database migrations and a development seed. Do not run that seed against production, staging with real data, or any database whose contents must be preserved. The current API test suite has a known Jest config syntax error, so repair Section 2 Step 1 before treating tests as a startup gate.

### Useful development checks

The following checks were run while preparing this plan:

- API TypeScript type-check: passed.
- Web TypeScript type-check: passed.
- Web production build: passed.
- API tests: blocked before execution by a syntax error in `apps/api/jest.config.js`.

After fixing the Jest configuration, use:

```bash
pnpm -C apps/api test -- --runInBand
pnpm -C apps/api type-check
pnpm -C apps/web type-check
pnpm -C apps/web build
```

Once scripts are made consistent across workspace packages, run the repository-wide equivalents from the root as a CI check. The root scripts currently recurse through all workspaces, including admin; verify their behavior before using them as the sole release gate.

## 6. How to prepare a real launch

The current Compose file and `startup.sh` are local development aids, not a production deployment procedure. Do not expose them directly to the public internet as the launch solution.

### Launch gates

Do not invite external customers or accept real payments until all of these are true:

1. **Scope and rights:** written MVP scope, content/publisher rights, privacy terms, refund rules, rental/subscription terms, and launch-region decisions are approved.
2. **Real product path:** account, catalog, purchase entitlement, full reader, and Shelf flows use backend state; the preview banner/sample mode cannot be mistaken for production.
3. **Security:** production secrets are managed outside Git, password/session/2FA policies are reviewed, private content is entitlement-checked, rate limits and authorization tests pass, and seed/demo credentials are disabled.
4. **Commerce:** payment provider production keys/webhooks are configured and verified; order state, refunds, receipts, tax/currency policy, duplicate callbacks, and access revocation are tested.
5. **Reliability:** database migrations are reviewed and reversible where practical, automated backups and restore drills are documented, health checks/alerts/logging exist, and rollback is rehearsed.
6. **Quality:** API/web integration tests, accessibility checks, security review, responsive-device checks, and production build checks pass in CI.
7. **Operations:** support/moderation ownership, incident response, data deletion/export, retention policy, and launch monitoring are ready.

### Suggested launch sequence

1. Provision separate development, staging, and production environments; use managed or appropriately operated PostgreSQL, Redis/job infrastructure, and private object storage.
2. Configure secrets through the deployment platform's secret manager. Use unique strong JWT signing keys and provider credentials per environment; never copy `infra/.env` to production.
3. Build immutable API/web artifacts in CI, run type-checks/tests/builds, scan dependencies/artifacts, and deploy to staging.
4. Apply reviewed schema migrations as a controlled release step. Do not rely on an application container silently mutating the production database at boot.
5. Deploy API and web with TLS, correct origins/proxy paths, secure cookies/token policies, health checks, and least-privilege service identities.
6. Configure payment callback URLs and storage access policies; verify callbacks with provider test events before enabling production checkout.
7. Load only rights-cleared catalog content using the admin workflow; do not seed sample customer credentials into a production database.
8. Run end-to-end smoke tests in staging: register/login, browse/search, buy or rent a test title, confirm Shelf entitlement, read/resume, request support, and verify logout/expired access.
9. Launch behind feature flags to a small cohort. Monitor error rate, payment reconciliation, API latency, job failures, moderation reports, and support requests.
10. Widen access gradually. If payment, access-control, or data-integrity checks fail, disable checkout/affected features and roll back the application release without deleting user data.

## 7. Definition of next milestone

The next milestone is **“Integrated local baseline ready for feature development,”** not public launch.

It is complete when:

- The API test runner and malformed book spec are repaired, and API tests execute.
- Refresh/login behavior and the frontend/API URL contract are tested.
- The local developer run path is unambiguous and works end-to-end.
- Compose service/Dockerfile/port mismatches are resolved or container mode is clearly marked unsupported until fixed.
- API/web type-checks and web build pass.
- The TODO.md Phase 0 decisions and remaining checklist are updated to reflect completed work.

After this milestone, start Phase 1 from [TODO.md](./TODO.md): authenticated catalog and Store integration. Do not skip ahead to payment or user messaging until the account, catalog, test, and authorization foundations are in place.
