# ReadSphere feature status and implementation plan

This document compares the requested product features with the code currently in this repository. It is an implementation checklist, not a claim that preview screens are production-ready.

## Status key

- **Implemented (prototype):** The UI or local behavior exists, but is limited to sample data or this browser.
- **Implemented (API foundation):** A working backend capability exists, but it is not integrated into the product flow or may not be production-ready.
- **Partial:** The feature has a screen or a small part of its behavior; the production feature is unfinished.
- **Not implemented:** No working product capability was found.

## Current repository baseline

- `apps/web` is a React/Vite product prototype with local sample content and browser `localStorage`.
- `apps/api` is a NestJS/Prisma foundation with PostgreSQL models and a small set of endpoints. The web prototype does not use this API for its product data.
- `apps/admin` is a route/dashboard scaffold; catalog administration and other admin workflows are not implemented.
- The database currently models users, profiles, sessions, devices, refresh tokens, books, book files, and library items. It does not yet model most requested product data, such as orders, rental entitlements, progress, comments, highlights, articles, or messages.
- Existing API service tests cover basic book lookup and audiobook generation. There is no comparable web integration test suite.

## What is already present

### Store, discovery, and book details

- **Implemented (prototype):** Storefront with an original sample catalog, book cards, book descriptions, author/genre information, ratings displayed from fixed sample data, and responsive navigation.
- **Partial:** Admin-uploaded PDF/EPUB catalog entries are fetched into the Store and can be refreshed when the app regains focus. The complete catalog-management, availability, and search workflow is not finished.
- **Implemented (prototype):** Search modes for title, author, genre, and story-description text; genre filters, sorting, and local recommendations based on genre/ratings.
- **Partial:** “AI story search” is a local text match over the sample catalog, not an AI-backed or catalog-wide search.
- **Partial:** Book detail pages show ebook/audio purchase and rental choices and an illustrative length-based rental quote. No payment is taken and no access is granted.
- **Partial:** Book requests can be submitted and viewed in the current browser only; they are not sent to a catalog team.
- **Partial:** “Read a free sample” opens hard-coded sample paragraphs. Purchased admin-uploaded PDFs and EPUBs open through an authenticated, library-entitlement-checked API route; PDFs render page-by-page with PDF.js and have no app download action, while the download endpoint only serves EPUBs. Publisher ingestion, reading progress sync, robust DRM/content-protection policy, and public sample previews for uploaded books remain unfinished. Client-side rendering cannot prevent screenshots or all technical extraction.

### Reader and personal reading features

- **Implemented (prototype):** Sample reader with adjustable text size, serif/sans/dyslexia-friendly type choices, light/sepia/dark themes, line spacing, and a local bookmark.
- **Implemented (prototype):** Selected passages in the sample reader and uploaded PDF/EPUB reader can be saved locally as highlights or quotes; Highlights and Saved quotes have separate views. PDF selections can use the detected paragraph context.
- **Partial:** Text selection is available in the sample and uploaded readers, with a small built-in dictionary for a few words and a demo passage-AI panel. A real long-press selection/lookup flow, full dictionary, AI answers, and citations are not implemented.
- **Partial:** Reading goals can be edited and sessions manually logged, but progress is sample/local data and is not calculated from reading activity.
- **Partial:** Shelf, read-list, highlights, quotes, notes, ratings, comments, and goals persist only in the current browser. Shelf entries are samples, not purchased or rented entitlements.
- **Implemented (prototype):** A personal Markdown notepad/editor and Book Studio writing screens are available, with local drafts and Markdown export. They are not synced or backed up.

### Space, writing, listening, and chat

- **Implemented (prototype):** Space has Read, Listen, Chat, and My writing sections; it can display sample articles, open an article view, and compose/publish a local Markdown article.
- **Implemented (prototype):** The editor has Markdown-style formatting, preview, templates, and image/audio/video attachments for local previews. Article media is temporary and is not uploaded or reliably persisted.
- **Partial:** Article listening uses the browser's speech synthesis. It does not create, store, sell, rent, or deliver generated audiobook editions.
- **Partial:** Article comments and likes are browser-local and have no signed-in authors or shared community feed. The article experience does not yet provide a persisted home feed.
- **Not implemented:** Direct messages between real users. The current Chat tab is a local demo with sample conversations.
- **Partial:** The personal writing screens support drafting and local publishing previews; server-backed drafts, publication controls, article discovery, and personal book publishing are not implemented.

### Account, navigation, and backend foundation

- **Implemented (prototype):** Responsive Store/Shelf/Read-list/Space navigation, an overflow menu for secondary features, and a profile editing screen.
- **Partial:** Email/password register and login endpoints, Argon2 password hashing, access JWTs, logout token revocation, and a protected profile endpoint exist in the API. The web sign-in screen is intentionally disconnected. Google sign-in, email verification, password recovery, and 2FA are not implemented.
- **Partial:** Protected book list/detail endpoints and a Prisma book model exist, but there is no complete public catalog API, book upload/admin workflow, or connection from the web app.
- **Implemented (API foundation):** An authenticated endpoint can send supplied text to ElevenLabs and return generated MP3 bytes. It is not a per-book audio publishing pipeline and does not provide playback/library entitlements.
- **Not implemented:** Production billing/payment gateway, checkout/order processing, subscription management, rental expiration, and purchase/rental access enforcement.

## Remaining work checklist

### Product foundation and data ownership

- [ ] Decide and document the product rules that affect implementation: rental periods and price formula, ebook/audio ownership combinations, subscription benefits, publishing visibility, moderation/reporting policies, and payment channel policy.
- [ ] Define API contracts and ownership boundaries for web, API, admin, background jobs, and media storage.
- [ ] Extend the Prisma schema and migrations for catalog metadata (authors, genres, editions, ebook/audio assets, prices, publisher rights), user preferences, library entitlements, progress, highlights, quotes, notes, goals, requests, ratings, comments, orders, subscriptions, articles, follows, and direct messages.
- [ ] Add durable object storage for book and article media, with upload validation, access controls, size limits, and cleanup rules.
- [ ] Replace browser-only product state with authenticated API persistence and account-scoped reads/writes; define migration behavior for existing local preview data.

### Authentication, profile, and account security

- [ ] Connect the web login/register UI to the API and implement session lifecycle, refresh-token rotation/endpoint, expiry, logout, and secure client token storage.
- [ ] Add Google OAuth and email verification/password-reset flows with abuse throttling and clear error handling.
- [ ] Implement TOTP 2FA enrollment, verification, disable/recovery, and single-use backup codes; require the second factor during login when enabled.
- [ ] Persist and edit profile fields through the API; enforce authorization on private profile and account data.
- [ ] Review development seeding and configuration so fixed development accounts/secrets cannot be used in a production environment.

### Catalog, search, requests, and recommendations

- [ ] Build admin book/edition/author/genre management, book file upload and validation, publication state, and pricing controls.
- [ ] Connect the storefront and details pages to catalog APIs; support pagination, filtering, availability, full descriptions, authors, genres, and ebook/audio edition metadata.
- [ ] Implement real title/author/genre search and a story-based AI search flow over an indexed, licensed catalog, with relevance, latency, and fallback behavior.
- [ ] Persist book requests and provide a staff/admin workflow for review and status updates.
- [ ] Replace fixed recommendations with a privacy-aware recommendation service using explicit preferences and reading/purchase signals.
- [ ] Add catalog tests for access rules, filtering, pagination, availability, and search behavior.

### Commerce, rentals, and Shelf

- [ ] Implement server-created checkout sessions with a payment provider; verify payment webhooks, idempotency, refunds, receipts, and failed/cancelled payment states.
- [ ] Create order and entitlement records only after verified payment; never grant access based on a client-side success state.
- [ ] Implement ebook purchase, audiobook purchase, ebook rental, and audiobook rental as distinct product/entitlement types.
- [ ] Agree and implement the rental pricing formula using book length, rental term, and publisher rules; display the authoritative quote before checkout.
- [ ] Add subscription lifecycle, renewal/cancellation, rental start/end timestamps, expiry handling, and access revocation.
- [ ] Connect book detail action buttons to checkout and show clear purchase/rental availability and current ownership.
- [ ] Build the authenticated Shelf from owned/rented entitlements, with continue-reading, audio access, rental expiry, and purchase history.
- [ ] Persist and sync the read-list across devices; keep it separate from purchased/rented Shelf items.
- [ ] Test payment callbacks, duplicate events, expiry boundaries, refunds, and unauthorized access attempts.

### Production reader and reading data

- [ ] Complete licensed full-book ingestion and the agreed content-protection policy beyond the current reader-only PDF flow; add reader progress sync and decide whether uploaded books should offer public sample previews.
- [ ] Save and restore reading position, chapter, bookmarks, display settings, and reading-session history per user and device.
- [ ] Implement touch long-press and mouse/keyboard selection for words, lines, paragraphs, and passages; provide accessible selection actions.
- [ ] Connect word lookup to a licensed dictionary/provider and support lookup from both the reader selection toolbar and Dictionary page.
- [ ] Persist highlights with book/edition/location metadata; provide the separate Highlights collection with open-in-book and remove actions.
- [ ] Persist saved quotes independently from highlights and preserve source/location metadata.
- [ ] Connect the passage AI action to a book-context service that cites source locations, respects the reader's current position for spoiler-safe answers, and handles unavailable content safely.
- [ ] Implement the book AI conversation for character, theme, recap, and open-ended questions with account-scoped history and usage limits.
- [ ] Drive reading goals from actual reading progress; support the agreed goal units/periods and accessible progress/reminder settings.
- [ ] Meet the product's accessibility target: keyboard operation, screen-reader semantics, scalable text, contrast, reduced motion, and audio alternatives.

### Ratings, comments, and moderation

- [ ] Persist one rating per user/book and calculate displayed aggregate ratings from server data.
- [ ] Persist book comments as text-only content; reject media/markup uploads server-side and escape rendered text.
- [ ] Add comment ownership, edit/delete rules, pagination, reporting, moderation queues, spam controls, and audit history.
- [ ] Apply the same authenticated and moderated comment model to Space articles; ensure users only edit/delete their own content or authorized moderation targets.

### Audiobooks and accessibility audio

- [ ] Define audiobook generation rights, voice policy, language support, cost limits, and whether generated audio is available for every catalog item.
- [ ] Build background jobs for book/article text ingestion, chunked synthesis, retries, status/progress, and durable audio asset storage. Avoid synchronous full-book generation in a request.
- [ ] Generate and manage audiobook editions for books and Space articles; link generated assets to their source edition/article.
- [ ] Add a persistent audio player with play/pause, seek, speed, chapter navigation, resume position, and accessible controls.
- [ ] Add buy/rent audiobook entitlements and include eligible audiobooks in Shelf.
- [ ] Test provider failures, quota/rate limits, partial jobs, retry/idempotency behavior, and audio delivery permissions.

### Space, publication, and direct messages

- [ ] Add server-backed article drafts, Markdown source storage, version history/autosave, publication state, and `.md` import/export.
- [ ] Upload article image/audio/video assets to persistent storage and render them safely in the article reading experience.
- [ ] Build a shared Space home/feed where published posts appear; support author profiles, article discovery, and opening an article from Read.
- [ ] Keep Read and Listen sections linked to the same articles; replace browser-only speech with generated, reusable article audio while retaining a browser narration fallback if desired.
- [ ] Persist likes/follows/comments and show accurate counts and author identity; define public/private draft and publication visibility.
- [ ] Implement user-to-user direct messaging with conversation authorization, delivery/read state, blocking, reporting, abuse controls, and moderation.
- [ ] Add server-backed Book Studio projects for writing and publishing full books, including draft/publish lifecycle, ownership, file/export handling, and catalog review where required.
- [ ] Persist private notepad entries and support safe Markdown import/export, autosave, and deletion.

### Release readiness and operations

- [ ] Replace the admin placeholder with role-based catalog, order, customer, moderation, and support workflows needed by the product.
- [ ] Add API and web integration/end-to-end tests for authentication, catalog, reader persistence, commerce, writing, and permissions.
- [ ] Add accessibility checks, security review, privacy/data-retention controls, structured logging, monitoring, and operational alerts.
- [ ] Document environment setup, secrets, migrations, backup/restore, payment webhooks, storage, and production deployment.
- [ ] Decide whether Android/iOS clients are in scope for the first release. They are not present in this checkout; if required, define their purchase policy and offline/sync requirements before building them.

## Recommended delivery plan

Each phase depends on the earlier shared foundation. A phase is complete only when its API, UI, persistence, authorization, error states, and focused tests work together; a mock screen alone does not count as completion.

### Phase 0 — Product decisions and platform foundation

1. Confirm rental/pricing, product entitlement, publication/privacy, moderation, and launch-platform decisions.
2. Define API contracts and update the database design for the confirmed feature set.
3. Configure durable media storage, background job infrastructure, environment/secrets handling, migrations, and local development setup.
4. Add baseline API integration tests and a web-to-API client/error-handling pattern.

**Exit:** The architecture and business rules are approved, migrations run reproducibly, and the web app can call the API with useful error handling.

### Phase 1 — Accounts, catalog, and core Store

1. Complete email registration/login, refresh/revocation, verification/recovery, Google OAuth, 2FA, and profile persistence.
2. Implement admin catalog management and book/edition/media ingestion.
3. Connect Store, book details, search/filter, read-list, requests, and recommendations to real APIs.

**Exit:** A signed-in user can discover real catalog entries and keep account-scoped profile, request, and read-list data across sessions.

### Phase 2 — Checkout, entitlements, and Shelf

1. Implement payment-provider checkout, webhook verification, order states, receipts, and refunds.
2. Implement separate ebook/audio purchase and rental entitlements plus subscriptions and rental expiry.
3. Replace sample Shelf entries with the user's purchased/rented books and audio editions.

**Exit:** Successful verified payment grants exactly the expected entitlement; failed, refunded, or expired access is handled correctly and covered by tests.

### Phase 3 — Full-book reader and synced reading data

1. Integrate the EPUB reader and secure content delivery for licensed full books.
2. Persist reading position, bookmarks, preferences, reading sessions, highlights, saved quotes, notes, and goals.
3. Complete accessible text selection, long-press actions, and dictionary lookup.

**Exit:** A user can open an entitled full book, resume on another session/device, and manage reading artifacts from their account.

### Phase 4 — Ratings, moderation, and book AI

1. Add server-backed ratings and text-only book comments with ownership and moderation.
2. Add book-content indexing and spoiler-aware AI chat/passage explanations with citations.
3. Replace local story matching and fixed recommendations with catalog-aware services.

**Exit:** Public reader contributions are validated/moderated, and AI responses are grounded in permitted book content with clear failure behavior.

### Phase 5 — Book and article audio

1. Turn the existing ElevenLabs API foundation into a queued, durable generation pipeline.
2. Generate, store, and deliver book/article audio editions with a resumable accessible player.
3. Add audio purchase/rental entitlements and connect Listen/Shelf experiences.

**Exit:** Eligible books and articles have reusable generated audio, and playback is entitlement-checked and resumable.

### Phase 6 — Space publishing and community

1. Persist Markdown article drafts, edits, media uploads, previews, publication, and `.md` export.
2. Build the public/private Space feed, article Read/Listen pages, profiles, likes, and moderated comments.
3. Implement secure one-to-one messaging with blocking/reporting and abuse controls.

**Exit:** Multiple accounts can publish and discover articles, listen to their audio, participate safely, and send authorized private messages.

### Phase 7 — Book Studio and finishing work

1. Persist private Book Studio projects and implement reviewed publishing into the catalog.
2. Complete notepad sync, reading-goal automation/reminders, and profile/account settings.
3. Run end-to-end, accessibility, security, performance, backup/restore, and deployment checks; resolve release blockers.

**Exit:** The documented feature set has production-backed behavior, operational runbooks, and release sign-off evidence. Add native clients only after platform scope and payment rules are confirmed.

## Important scope notes

- The existing `specs.md`, `ebook_platform_master_prompt.md`, and `docs/ASSUMPTIONS.md` contain additional platform, admin, DRM, and deployment requirements. Reconcile them with the current product brief before treating them as committed launch scope.
- Current UI previews are useful for validating navigation and visual direction, but local state, sample content, browser narration, and preview prices must not be presented as real accounts, payments, generated audiobooks, or published community content.
- The documented `/auth/refresh` API capability should be verified against implementation: a refresh-token DTO/client flow is present, but no refresh controller route was found during this audit.
