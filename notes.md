# ReadSphere — Codebase Notes

> Notes made after reading the full repository on 2026-12-18. They describe what the code does today, what is only a prototype, and the full feature list requested for the product.

---

## 1. App overview

**ReadSphere** is a cross-platform e-book store, reader, writing space and community app.

| Part | Path | Purpose |
| --- | --- | --- |
| Customer web app | `apps/web` | React 18 + TypeScript + Vite. Storefront, reader (PDF/EPUB), writing, Space, account screens. Also packaged for iOS and Android with Capacitor (`com.readsphere.app`). |
| API | `apps/api` | NestJS 10 + Prisma 6 + PostgreSQL. Auth, books, payments, AI, audiobooks, admin, profile. |
| Admin panel | `apps/admin` | React + Vite. Catalog upload, user blocking, post/comment moderation. |
| Docs | `README.md`, `TODO.md`, `plan.md`, `specs.md`, `docs/API.md`, `docs/ASSUMPTIONS.md`, `ebook_platform_master_prompt.md` | Product spec, API reference, feature checklist and launch plan. |
| Infra | `infra/docker-compose.yml`, `startup.sh`, `startup-admin.sh` | Local Docker services (PostgreSQL, Redis, Silo/MinIO storage) and dev launchers. |
| Shared packages | `packages/` | Reserved. Not implemented. |

**Tooling:** pnpm 9 workspaces (`apps/*`, `packages/*`), TypeScript, Jest for API, Vite build for web/admin.

**Local run:**
- `./startup.sh` → PostgreSQL, Redis, object storage in Docker; migrations + seed; API on `:3000`; web on `:5173`.
- `./startup-admin.sh` → same Docker services; admin API on `:3001`; admin UI on `:5174`.
- `pnpm -C apps/web dev` alone runs the UI with sample data.

**Environment variables** (`.env.example`, copied to git-ignored `infra/.env`): `DATABASE_URL`, `REDIS_URL`, `MINIO_*`, SMTP settings, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `RAZORPAY_*`, `STRIPE_*`, `WEB_BASE_URL`, `ELEVENLABS_API_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`.

---

## 2. Database model (`apps/api/prisma/schema.prisma`)

- **User** — email (unique), optional password hash (Argon2), role (`SUPER_ADMIN`, `ADMIN`, `CONTENT_MANAGER`, `SUPPORT_AGENT`, `CUSTOMER`, `GUEST`), `isBlocked`. Relations: profile, sessions, devices, library items, payment orders, refresh tokens, posts, comments.
- **UserProfile** — name, avatar URL, phone, language, country, currency.
- **Session**, **Device**, **RefreshToken** — session/device records; refresh tokens are stored and revocable.
- **Book** — title, author, genre, subtitle, description, tagline, ISBN, publishedAt, `priceCents`, `audiobookPriceCents`, currency, files, library items, payment orders.
- **BookFile** — format (`PDF`/`EPUB`), S3 storage key, size, checksum, optional encryption key.
- **LibraryItem** — unique `(userId, bookId)` purchase entitlement.
- **PaymentOrder** — provider, provider order/payment IDs, amount, currency, status, timestamps. Partial unique index: one `PENDING` order per user+book.
- **Post**, **Comment** — basic community tables (post title/body, comment body). Not yet connected to articles, media, likes or book reviews.

**Migrations:** init, admin controls, book catalog metadata, payment checkout.

**Not yet modeled:** rentals/subscriptions, reading progress, bookmarks, highlights, saved quotes, notes, goals, book requests, ratings, book comments, article media, follows, direct messages, 2FA secrets, notifications, podcast/video content.

---

## 3. API (`apps/api`)

Root prefix: none (controllers mounted at `/auth`, `/books`, etc.). Global `ValidationPipe` with whitelist; CORS open; JSON limit 5 MB; raw body kept for payment webhooks. Port from `PORT` (default 3000).

### Auth (`/auth`)
- `POST /auth/register` — email + password (min 10 chars), Argon2 hash, returns `{ accessToken, refreshToken }`.
- `POST /auth/login` — validates credentials and blocked status; 401 on failure.
- `POST /auth/refresh` — verifies refresh JWT, checks stored token is not revoked/expired and belongs to user, revokes it and issues a new pair (rotation).
- `POST /auth/logout` — revokes stored refresh token.

Access tokens live 15 minutes; refresh tokens 7 days. JWT guard + roles guard/decorator protect routes.

### Books (`/books`)
- `GET /books` — public catalog list, `skip`/`take` (max 100), newest first. Returns metadata, prices and file formats; never storage keys.
- `GET /books/:id` — public book detail.
- `GET /books/:id/read` — auth + library entitlement; streams PDF or EPUB inline (`no-store`).
- `GET /books/:id/download` — auth + entitlement; EPUB only. PDF download is rejected (403).

### Me (`/me`)
- `GET /me/profile` — returns JWT user payload.
- `GET /me/library` — purchased books for the user.

### Payments (`/payments`)
- `GET /payments/options?currency=` — reports configured providers (Razorpay, Stripe, Stripe UPI for INR).
- Razorpay: `POST /payments/razorpay/orders` (creates/resumes pending order, price loaded from DB), `POST /payments/razorpay/verify` (HMAC signature check + provider payment fetch, must be `captured` and match amount/currency), `POST /payments/razorpay/webhook` (`payment.captured`, HMAC verified).
- Stripe: `POST /payments/stripe/sessions` (hosted Checkout, resumes open session), `GET /payments/stripe/sessions/:sessionId` (ownership check, confirms paid), `POST /payments/stripe/webhook` (`checkout.session.completed`, `async_payment_succeeded`).
- Fulfilment is transactional and idempotent: marks order `PAID` and upserts `LibraryItem`. Only uploaded PDF/EPUB books with positive price in USD or INR are purchasable. Audiobook purchase is not implemented.

### AI (`/ai`)
- `POST /ai/ask` — body `{ context (≤6000 chars), question (≤1000 chars) }`. Sends excerpt + question to OpenRouter chat completions (`OPENROUTER_MODEL`, default `openai/gpt-4o-mini`) with a book-companion system prompt. Returns `{ answer }`. No auth guard on this route and no conversation history or citation storage.

### Audiobooks (`/audiobooks`)
- `POST /audiobooks/generate` — JWT protected. Body `{ text, voiceId }`. Splits text into ~4500-char chunks and calls ElevenLabs `eleven_multilingual_v2` streaming MP3. Returns MP3 bytes. Synchronous request, no stored audio file/job queue.

### Admin (`/admin`, JWT + ADMIN/SUPER_ADMIN)
- `GET /admin/stats` — counts of books, users, posts, comments.
- `GET /admin/books`, `POST /admin/books` (multipart: title, author, genre, optional metadata, price, currency, optional audiobook price, PDF/EPUB file up to 50 MB), `DELETE /admin/books/:id` (removes library items, file records, book and stored files).
- `GET /admin/users`, `PATCH /admin/users/:id/block`, `PATCH /admin/users/:id/unblock` (cannot block self; only super admin can block a super admin).
- `GET/DELETE /admin/posts/:id`, `GET/DELETE /admin/comments/:id` (moderation).

### Storage (`storage/book-storage.service.ts`)
- S3-compatible via `@aws-sdk/client-s3` (local Silo/MinIO). Validates extension and magic bytes (`%PDF-` or ZIP header), computes SHA-256 checksum, auto-creates bucket, reads/deletes objects.

### Seed (`prisma/seed.ts`)
- Reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` (≥12 chars) from `infra/.env`, upserts a super admin.
- Creates demo customers `alice@example.com` / `bob@example.com` with fixed passwords (development only — must not run in production).
- Creates a "Sample Book" if missing.

### Known backend issues
- `apps/api/jest.config.js` has a stray quote after `testRegex`, so Jest fails to load its config. `plan.md` mentions this; it is still present.
- `docs/API.md` says errors use RFC 7807 `problem+json`; actual exceptions return NestJS default `{ statusCode, message, error }`.
- No rate limiting, no Google OAuth, no 2FA, no email verification/password reset endpoints.
- `/ai/ask` and `/audiobooks/generate` have no usage limits or content access checks.
- No health/readiness endpoints.

---

## 4. Customer web app (`apps/web`)

Single large `src/App.tsx` (~1950 lines) + `src/pages/PreviewPages.tsx` (~956 lines) + small helper files.

### Auth and routing
- If no `readsphere-access-token` in `sessionStorage`, every route redirects to `/login`.
- `LoginPage` (in `PreviewPages.tsx`) calls `/auth/login` or `/auth/register`, stores tokens in `sessionStorage`.
- `authenticatedFetch` adds bearer token and retries once after `POST /auth/refresh`; clears tokens on failure.
- Note: legacy `src/pages/LoginPage.tsx`, `BooksPage.tsx`, `BookPage.tsx`, `HomePage.tsx`, `components/NavBar.tsx`, `utils/api.ts` use `localStorage` and are not mounted by `App.tsx` — leftover/older code.

### Navigation
- **Desktop sidebar:** Store, My shelf, Read-list, Space + account "···" overflow menu.
- **Top bar:** search box (⌘K/Ctrl+K focus) and "More" overflow menu.
- **Mobile bottom tabs:** Store, Shelf, Saved (read-list), Space.
- **Overflow menu items:** Profile, Dictionary, Highlights, Saved quotes, Reading goals, Personal notepad, Book Studio, Book requests, Rentals & membership, Settings & security, Sign out.

### Store and discovery (`/`, `/search`, `/book/:id`)
- Merges 8 hard-coded sample books (`src/data/books.ts`) with admin-uploaded books fetched from `GET /books?take=100` (refreshed on window focus).
- Home: hero, featured book, "New in the library" (uploaded), curated rows, local recommendation row based on recent shelf book's genre/author or rating ≥ 4.8, genre tiles.
- Search tabs: Title, Author, Genre, "AI story search". All are local substring filters; story mode is not AI.
- Book detail: description, tagline, rating/rating count (sample data), formats, read-list toggle, purchase options, rental quote estimate, sample reader link, sample shelf add.
  - Uploaded books: "Buy ebook" opens `CheckoutModal` (email login/register inside modal, provider options, Razorpay checkout.js or Stripe redirect to hosted checkout). On success, book is added to shelf. Read available only if on shelf; opens `UploadedBookReader`.
  - Sample books: checkout disabled; "Rent to read" and "Rent audiobook" show an illustrative length-based price (`min(60% of price, max(1.49, words/1000 * 0.07 * multiplier))`, multiplier 1 / 1.6 / 2.5 for 7 / 14 / 30 days) and a note that rental checkout is not connected.
  - Audiobook purchase shows "coming soon".
- **Rating:** one rating per book, saved in `localStorage` (`readsphere-rating-<id>`); not shared or aggregated.
- **Comments:** text only, max 2000 chars, rejects `<img>/<video>/<audio>/<iframe>`, Markdown images and `data:image`. Saved per book in `localStorage` (`readsphere-comments-<id>`). Delete works locally. No server persistence, pagination or moderation for these.
- **Book AI panel:** shows a demo prompt box with spoiler-safe checkbox; on submit it only shows a toast that book AI is not connected. (The real AI call exists in the reader's `BookCompanion`.)

### Reader (`/reader/:id`)
**Sample reader** (hard-coded paragraphs per sample book):
- Font size 16–26px, typeface serif/sans/dyslexia-friendly, line spacing, light/sepia/dark theme, local bookmark.
- Text selection toolbar (mouse/touch): selected word → meaning (asks AI), select paragraph, highlight, save quote; passage → highlight, note, save quote, ask AI.
- Selection is saved to `localStorage` keys `readsphere-highlights`, `readsphere-quotes`, `readsphere-notes`.
- Progress bar and page count are static ("Sample · 18%", "1 / 6").
- `BookCompanion` calls `/ai/ask` with selected context (max 6000 chars) and question; shows answer/errors.

**Uploaded book reader** (`UploadedBookReader`):
- Fetches `/books/:id/read`, renders PDF with PDF.js (canvas + text layer, single/double page, 9-page thumbnails, zoom 50–200%, fullscreen, page slider, selection + paragraph detection from text-layer geometry) or EPUB with epub.js (paginated, TOC as chapter thumbnails, generated locations for slider, selection events).
- Read aloud uses browser `speechSynthesis` (current EPUB section or PDF pages from current page).
- Same selection actions (word meaning via AI, paragraph select, highlight, save quote, ask AI). Saves locally with page/"current reading position".
- No resume position, no cross-device sync, no DRM beyond authenticated streaming.

### Shelf, read-list and personal collections
- `shelfIds` persisted in `localStorage` (`readsphere-shelf`) and merged with `/me/library` purchases on route change. Sample books can be added to a "demo shelf".
- `/shelf` tabs: My books, Read-list. `/wishlist` separate read-list page. Download button calls `/books/:id/download` (EPUB only).
- `/highlights` — Highlights page reading `readsphere-highlights`, open-in-reader and remove.
- `/saved` — Saved quotes page reading `readsphere-quotes`, copy/open/remove.
- `/goals` — editable goal (target, unit: books/minutes/pages, period: year/month/day) + manual "Log a reading session" + static weekday streak; local only.
- `/notepad` — private Markdown notes (`readsphere-notes`), rich editor with Markdown export (`.md`).
- `/studio` — Book Studio drafts (`readsphere-projects`), Markdown editor, word count, export `.md`. No publishing flow.
- `/requests` — submit book title/author (`readsphere-requests`); local only.

### Settings, profile, membership, dictionary
- `/profile` — local profile (`readsphere-profile`), Posts/Likes/Comments/Subscribers tabs derived from local articles, likes and comments. Delete own post/comment local.
- `/settings` — dark mode (local), reading reminders, larger text, analytics toggles; 2FA is a preview only (no secret, disabled button).
- `/membership` — example 7/14/30-day rental cards; no active rental or payment.
- `/dictionary` — 4 demo words (`quiet`, `island`, `promise`, `belonging`); no external dictionary provider.

### Space (`/space`)
Tabs: **Read**, **Listen**, **Chat**, **My writing** (all local via `localStorage`).
- **Read:** list of starter articles + user-published articles; open article view with Markdown rendering, like toggle, comments, and media display (images/audio/video from object URLs). "Write an article" opens the rich editor (formatting toolbar, preview, templates, audience selector, authors, image/audio/video file attachments up to 20 MB each; media URLs are temporary and stripped when saving).
- "Listen to article" uses browser `speechSynthesis`; no generated audio file.
- **Listen:** list of articles with play/stop using browser narration; opens article in Read.
- **Chat:** local demo conversation list (fake people) and local message list (`readsphere-chat`); not sent to anyone.
- **My writing:** prompt to start writing, switches to Read with the editor.

### Theme and polish
- Light/dark app theme (`readsphere-theme`).
- Accessibility touches: ARIA labels, roles, `aria-pressed`, focus handling. No formal audit.

### Web gaps
- Most product data (shelf samples, comments, ratings, highlights, quotes, goals, notes, drafts, articles, profile, requests, settings) is browser-local only.
- No Google login, email verification, password reset, 2FA.
- No AI story search, no recommendation service, no real dictionary, no rental/subscription checkout, no audiobook purchase/playback of generated files, no real direct messages, no book publishing, no podcast/video podcast.
- `vite.config.ts` proxies `/api`, `/books`, `/auth`, `/payments`, `/me` to `localhost:3000`; `/ai` and `/audiobooks` are not in the proxy list (calls to `/ai/ask` work only via same-origin proxy if added or through `VITE_API_URL`).
- No test suite for the web app.

---

## 5. Admin panel (`apps/admin`)

- Login via `/auth/login`; checks `/me/profile` role is ADMIN or SUPER_ADMIN.
- Token auto-refresh on 401 (`localStorage`, `refreshAccessToken`).
- Views: Overview (counts, recent posts, shortcuts), Book catalog (upload form with title/author/genre/subtitle/tagline/description/ISBN/date/price/currency/audiobook price/PDF-EPUB file, catalog table, delete), Users (search, block/unblock, role and status pills), Posts and Comments moderation (search, delete).
- Dark mode toggle.
- No edit-book flow, no order/payment/customer-support views, no article media, no published-book review.

---

## 6. Mobile packaging

- Capacitor config `apps/web/capacitor.config.ts`: appId `com.readsphere.app`, webDir `dist`.
- Native projects exist in `apps/web/android` and `apps/web/ios`.
- Scripts: `mobile:sync`, `mobile:add:ios/android`, `mobile:open:ios/android`.
- Assumption doc: web-only purchases initially for mobile.

---

## 7. Existing docs and their state

- `README.md` — accurate overview of current run steps, checkout configuration, preview-vs-production limits.
- `TODO.md` — detailed feature-status checklist and phased delivery plan. Some items are now stale (e.g., payments and upload reader are now implemented; refresh route exists).
- `plan.md` — launch plan with P0/P1 bugs. Several are stale (refresh route now exists, Compose web port is now `5173:80`, admin Dockerfile now exists); Jest config syntax error is still present.
- `specs.md` — "Pagewise" product & technical spec (vision, personas, stack recommendation, data model, API, AI architecture, payments, audio, security, moderation, NFRs, roadmap, risks).
- `ebook_platform_master_prompt.md` — master build prompt (larger, not fully read here; referenced by specs/plans).
- `docs/API.md` — API reference (mostly current; error format section is aspirational).
- `docs/ASSUMPTIONS.md` — early assumptions (React/Vite, NestJS, Prisma, MinIO, epub.js/PDF.js; MVP web-only purchase; phase notes).

---

## 8. Requested product features (full list to build)

Status words: **Prototype** = UI/local only; **Partial** = some real backend/flow; **API** = backend exists but not fully wired; **Missing** = not present.

### Store and books
- [ ] **Store to buy ebooks** — Partial: admin-uploaded PDF/EPUB books are listed and purchasable; 8 sample books are demo only.
- [ ] **Read books** — Partial: real PDF/EPUB reader for purchased uploaded books; sample reader for demo titles; no progress sync.
- [ ] **Chat with the book AI** — Partial: reader asks `/ai/ask` about selected passage; book-page chat is demo only; no persisted chat history or spoiler-safe position logic.
- [ ] **Comment about book (text only, no pictures/gifs)** — Prototype: local text-only comments with basic media rejection; no server API.
- [ ] **Rate book** — Prototype: local 1–5 rating per book; no aggregate or server storage.
- [ ] **Search book** — Partial: local title/author/genre search across sample + live catalog.
- [ ] **AI book search (story based)** — Missing: "AI story search" tab is local substring matching.
- [ ] **Request book** — Prototype: local list only.
- [ ] **Book description** — Done for catalog books (description, tagline, subtitle, author, genre, prices).
- [ ] **Payment gateway to purchase the book** — API: Razorpay and Stripe checkout with verification, webhooks, entitlements for ebooks.
- [ ] **Subscription to rent books, price by book length** — Prototype: example rental quote on book page and membership page; no checkout, subscription or expiry.
- [ ] **Recommendations** — Prototype: simple genre/author/rating rule on sample catalog.

### Reader features
- [ ] **Dictionary search for words; long press a word to get meaning** — Partial: 4-word demo dictionary page; long-press/selection on touch devices opens selection toolbar; word meaning goes to AI.
- [ ] **Long press / select a passage, paragraph or line and talk to AI about it** — Partial: selection toolbar with paragraph selection and `BookCompanion` AI ask; no line-level selection; PDF/EPUB selection supported.
- [ ] **Highlights section (separate from library)** — Prototype: `/highlights`, local storage.
- [ ] **Saved quotes section** — Prototype: `/saved`, local storage.
- [ ] **Read-list / wishlist for books to buy later** — Prototype: local storage, separate from shelf.
- [ ] **Shelf for rented/bought books** — Partial: purchased ebooks loaded from API `/me/library`; samples/read-list local; no rentals.
- [ ] **Customisable reading goals** — Prototype: local goal settings + manual session logging.
- [ ] **Natural, comfortable reading layout** — Prototype/Done: themes, fonts, spacing, size, single/double page, zoom, fullscreen, TOC/thumbnails.
- [ ] **Personal notepad** — Prototype: private Markdown notes with `.md` export and Substack-like editor.
- [ ] **Private writing space (Substack-like), publish to Space** — Prototype: notepad is separate from Space; Space has its own article writer.
- [ ] **`.md` saving, Substack-type writing setup** — Prototype: Markdown editor/preview/export; no `.md` import.
- [ ] **Personal book writing space; publish to app** — Prototype: Book Studio drafts with Markdown editor/export; no publishing.
- [ ] **Convert every book to audiobook (accessibility)** — API only: ElevenLabs text-to-audio endpoint; no per-book audio generation, storage, purchase or player. Browser read-aloud exists for uploaded books.
- [ ] **Convert every Space article to audiobook** — Partial: browser speech synthesis only.

### Accounts and navigation
- [ ] **Google login** — Missing.
- [ ] **Email login** — Done (API + web login/register).
- [ ] **2FA** — Missing (settings preview only).
- [ ] **Four main buttons:** Store, Shelf, Space, overflow menu — Done. Profile lives under overflow menu — Done.
- [ ] **Overflow menu for future buttons** — Done (desktop side + top bar; mobile has 4 tabs).

### Space / community
- [x] **Space with Read, Listen, Chat, home feed** — Prototype: Read/Listen/Chat/My writing tabs with local articles. **Home** feed tab is missing (the Read list acts as the feed).
- [ ] **Read section: full articles with images, words, audio, video** — Prototype: Markdown articles; media attachments displayed but temporary/not persisted.
- [ ] **Listen section / podcast; listen button inside article** — Prototype: browser narration, no podcast feed, no generated audio files.
- [ ] **Chat: anyone can DM anyone privately** — Prototype: local demo only. No real messaging.
- [ ] **Podcast** — Missing.
- [ ] **Video podcast** — Missing (only article video attachments).

### Book access options
- [ ] **When opening a book: buy read / rent read / buy audio / rent audio** — Partial: Buy ebook works for uploaded books; Rent to read and Rent audiobook show example quotes only; Buy audio shows "coming soon".

---

## 9. Suggested next steps (short)

1. Fix `apps/api/jest.config.js` and confirm API tests run.
2. Add API models + endpoints for library artifacts: progress, highlights, quotes, notes, goals, ratings, book comments, requests, rentals/subscriptions, articles (drafts, media, comments, likes), DMs, 2FA.
3. Wire web screens from `localStorage` to the API; remove leftover unused pages.
4. Add `/ai` and `/audiobooks` to the Vite dev proxy (or use `VITE_API_URL` consistently).
5. Implement AI story search, real dictionary lookup, rental/subscription checkout with expiry, audiobook job pipeline + player, Google OAuth, 2FA.
6. Add Space home feed, real Listen/podcast audio, video podcast, and real user messaging.
