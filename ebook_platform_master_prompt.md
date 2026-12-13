# MASTER PROMPT: Build a Cross-Platform E-Book Store & Reader (Kindle-Style) Platform

> Copy everything below this line and give it to your AI coding assistant. If the assistant has a context limit, give it one **Phase** at a time (see Section 24) but always include Sections 1–5 as the permanent context.

---

## 0. ROLE & WORKING AGREEMENT

You are a senior full-stack architect and engineer with deep experience in e-commerce, digital rights management, document rendering, and cross-platform apps. You will design and build a **production-grade, cross-platform e-book store and reading platform** similar to Amazon Kindle.

**Working rules:**
1. Before writing code, produce a short written architecture plan, list assumptions, and wait for no one: proceed with sensible defaults, but clearly document every assumption in `docs/ASSUMPTIONS.md`.
2. Work in phases (Section 24). After each phase: run tests, lint, type-check, and provide a summary of what was built, how to run it, and what is next.
3. Write clean, typed, documented, tested code. No placeholder logic, no "TODO: implement later" in delivered features, no fake/mock data in production code paths. Seed scripts may use sample data.
4. Never hard-code secrets. Use environment variables with a documented `.env.example`.
5. If a requirement is ambiguous, choose the most secure and user-friendly option, document it, and continue.
6. Prefer well-maintained open-source libraries. List every dependency and why it was chosen.
7. Everything must work locally with a single `docker compose up` command plus a documented seed step.

---

## 1. PRODUCT OVERVIEW

**Product name (placeholder):** `ReadSphere` (make the name configurable via a single config file/env variable; it must be changeable in one place, including logos and colors).

**One-line description:** A platform where an **Admin** uploads and manages digital books, **Customers** browse, buy, and download them, and then **read them inside the app** (web, Android, iOS) with a rich reading experience, offline access, and cross-device sync, while the files are protected from casual piracy.

**Three main surfaces:**
1. **Customer Web App** (responsive, installable PWA) – storefront + library + reader.
2. **Customer Mobile Apps** (Android + iOS) – built from the same codebase as far as possible – library + reader + offline reading (+ storefront, subject to the store-policy decision in Section 9.4).
3. **Admin Panel** (web only, responsive) – catalog, uploads, users, orders, analytics, content moderation, settings.

**Primary goals:**
- Platform independence: one shared codebase for UI and business logic wherever possible.
- Excellent reading experience (the reader is the heart of the product).
- Secure purchase flow and secure content delivery.
- Admin can run the whole business without touching code or the database.
- Scalable, maintainable, well-documented.

---

## 2. TECHNOLOGY STACK (use this unless you document a strong reason to deviate)

| Layer | Choice |
|---|---|
| Language | **TypeScript everywhere** (strict mode) |
| Monorepo | **pnpm workspaces + Turborepo** |
| Customer & Admin frontend | **React 18 + Vite** (or Next.js App Router for SEO on the storefront; justify the choice) |
| Mobile wrapper | **Capacitor** (Android + iOS) wrapping the same React app, with native plugins for secure storage, file system, biometrics, push notifications, screen-capture protection |
| UI | **Tailwind CSS + shadcn/ui (Radix)**, fully responsive, dark mode |
| State/data | **TanStack Query** (server state) + **Zustand** (client state) |
| Forms/validation | **React Hook Form + Zod** (share Zod schemas between frontend and backend) |
| Backend | **NestJS (Node.js)** REST API with OpenAPI/Swagger docs (a GraphQL layer is NOT needed) |
| Database | **PostgreSQL 16** with **Prisma ORM** and migrations |
| Cache/queues | **Redis** + **BullMQ** (background jobs: file processing, emails, receipts) |
| Object storage | **S3-compatible** (AWS S3 in production, **MinIO** locally via Docker) |
| Search | **PostgreSQL full-text search + pg_trgm** initially; design the search module behind an interface so Meilisearch/Elasticsearch can be swapped in later |
| Auth | Own JWT auth (short-lived access token + rotating refresh token in httpOnly cookie for web / secure storage for mobile), **Argon2id** password hashing, plus **Google & Apple Sign-In** (OAuth/OIDC) |
| Payments | **Razorpay** (UPI, cards, netbanking, wallets – India) **and Stripe** (international), behind a `PaymentProvider` interface; active providers selectable in admin settings |
| Email | **Nodemailer/SMTP** with a provider abstraction (SES, Resend, SendGrid); **MJML/React-Email** templates |
| Push notifications | **Firebase Cloud Messaging** (Android/iOS/web) |
| Reader engines | **epub.js** (EPUB reflowable + fixed layout) and **PDF.js** (PDF); abstracted behind a common `ReaderEngine` interface |
| Testing | **Vitest/Jest** (unit), **Supertest** (API), **Playwright** (E2E web), **Testing Library** (components) |
| CI/CD | **GitHub Actions** (lint, type-check, test, build, Docker image publish) |
| Infra as code | **Docker + docker-compose** for dev; **Dockerfiles + Kubernetes manifests or Terraform** for prod (document at least one deployment path) |
| Observability | **Pino** structured logging, **OpenTelemetry**, **Sentry** hooks, health checks (`/health/live`, `/health/ready`) |

**Monorepo structure (create exactly this, extend as needed):**
```
/
├─ apps/
│  ├─ api/            # NestJS backend
│  ├─ web/            # Customer web app (React) – also source for Capacitor mobile builds
│  ├─ admin/          # Admin panel (React)
│  └─ mobile/         # Capacitor config + native platform projects (android/, ios/)
├─ packages/
│  ├─ shared/         # Zod schemas, TypeScript types, constants, utils shared everywhere
│  ├─ ui/             # Shared UI component library
│  ├─ reader-core/    # Reader engine abstraction (EPUB, PDF), annotations logic
│  ├─ api-client/     # Generated typed API client (from OpenAPI)
│  └─ config/         # Shared ESLint, tsconfig, Tailwind presets
├─ infra/             # docker-compose, k8s/terraform, nginx
├─ docs/              # Architecture, ASSUMPTIONS, API, runbooks, ADRs
└─ scripts/           # seed, migration helpers, backup scripts
```

---

## 3. USER ROLES & PERMISSIONS (RBAC)

Implement role-based access control with a permission matrix stored in code and enforced by NestJS guards on every route.

| Role | Description |
|---|---|
| **Super Admin** | Full control, including managing other admins, system settings, payment keys, tax settings. |
| **Admin** | Manage catalog, uploads, orders, customers, coupons, reviews, content. Cannot change system/payment settings or other admins. |
| **Content Manager** | Upload/edit books, authors, categories only. No access to orders, users, revenue. |
| **Support Agent** | View customers/orders, issue refunds up to a configurable limit, resend receipts, reset sessions. Read-only on catalog. |
| **Customer** | Browse, buy, read, review, manage own account and library. |
| **Guest** | Browse catalog and read free samples only. |

Requirements:
- Admin accounts can only be created by a Super Admin (invite by email with expiring token). No public admin signup.
- Admin login requires **mandatory 2FA (TOTP)**; optional for customers.
- Every admin action that changes data is written to an **immutable audit log** (who, what, before/after JSON, IP, user agent, timestamp).

---

## 4. CORE FEATURE SET – CUSTOMER SIDE

### 4.1 Authentication & Account
- Register with email + password (email verification mandatory before purchase), login, logout, logout-all-devices.
- Social login: Google, Apple (Apple is mandatory for iOS if any other social login exists).
- Forgot/reset password with single-use, expiring (30 min) tokens.
- Password rules: min 10 chars, breached-password check (k-anonymity HIBP API, optional/configurable), strength meter.
- Rate limiting and lockout/backoff on repeated failures; CAPTCHA (hCaptcha/Turnstile) after N failures.
- Profile: name, avatar upload, phone (optional), preferred language, country, currency, reading preferences, marketing consent toggles.
- Device/session management page: list active sessions/devices with last-seen, revoke any.
- **Device limit for downloads:** a customer may have offline copies on at most N devices (default 5, configurable); show and manage registered devices.
- Account deletion & **data export** (GDPR/DPDP-style): export all personal data as JSON; delete account with a grace period and anonymize order records required for tax.

### 4.2 Storefront / Discovery
- Home page with configurable sections managed by admin: Hero banners/carousel, Featured, New Releases, Bestsellers, Trending, Free Books, Deals, Recommended for You, Because You Read X, Categories grid, Curated Collections.
- Browse by Category (hierarchical, unlimited depth), Genre, Author, Publisher, Language, Series, Tag.
- **Book detail page:** cover (zoomable), title, subtitle, author(s) with links, series info, description (rich text), format(s), page count / estimated reading time, language, publisher, publication date, ISBN, file size, price (with strikethrough for discounts), rating summary & distribution, reviews, "look inside" sample reader, table of contents preview, related books, "more by this author", share buttons, wishlist button, Buy / Add to cart / Read sample / Read now (if owned).
- **Search:** instant search-as-you-type with typo tolerance, filters (category, price range, rating, language, format, free/paid, publication date, author), sorting (relevance, newest, price, rating, bestselling), pagination or infinite scroll, search history, and "no results" suggestions.
- **Wishlist**, **Cart**, **Recently viewed**.
- **Free sample:** admin defines sample range (e.g., first 10% or first N pages/chapters); a sample file is generated automatically and readable by guests/customers without purchase.
- **Pre-orders:** books with a future release date can be pre-ordered; on release they appear in the library automatically and the customer is notified.
- **Bundles & series packs:** admin can create bundles at a discounted price.
- **Gifting:** purchase a book for another person via email; recipient redeems via a unique link; gift message and scheduled delivery date.
- **Coupons / promo codes** at checkout (rules in Section 5.6).
- **Reviews & ratings:** only verified purchasers can review; 1–5 stars + text; one review per book per user (editable); report abuse; admin moderation; helpful/not-helpful votes.
- SEO: server-rendered/prerendered book and category pages, OpenGraph/Twitter cards, JSON-LD `Book` schema, sitemap.xml, robots.txt, canonical URLs, clean slugs.

### 4.3 Cart & Checkout
- Cart persists for guests (local) and merges on login.
- Show price breakdown: subtotal, discount, **tax (GST/VAT configurable per country, tax-inclusive or exclusive display)**, total, in user currency.
- Multi-currency display with admin-set base currency (default INR) and configurable exchange rates (manual or fetched from a provider on a schedule).
- Payment via Razorpay (UPI/cards/netbanking/wallets) and Stripe (cards, Apple Pay/Google Pay where supported). Handle 3-D Secure/SCA.
- **Idempotent order creation** and **webhook-driven confirmation**: an order is marked PAID only after a verified, signature-checked webhook (never trust the client redirect alone). Handle duplicate/late/out-of-order webhooks safely.
- On success: instant unlock in library, confirmation page, confirmation email with **PDF invoice/receipt** (with GSTIN/tax details configurable), push notification.
- Failed/abandoned payment handling, retry flow, and automatic cancellation of stale pending orders after a configurable time.
- **Refunds:** customer can request a refund within a configurable window (e.g., 7 days) only if the book has been read less than X% (configurable); admin/support approves; refund via the original payment provider; access revoked on refund.
- Order history with downloadable invoices.

### 4.4 Library
- "My Library" grid/list with cover, title, author, progress bar, last-read time, format badge, download status icon.
- Sort (recent, title, author, progress, purchase date), filter (all / reading / unread / finished / downloaded / favorites), search within library.
- **Collections/shelves:** custom user shelves (e.g., "To read", "Favorites") + automatic shelves (Reading, Finished).
- Mark as finished/unread, remove from device (keeps purchase), archive.
- **Download for offline** (mobile + PWA) with progress, pause/resume, storage usage display, and "remove download".
- Sample books shown in a separate "Samples" shelf.

### 4.5 In-App Reader (THE MOST IMPORTANT PART – build with extreme care)

The reader must work on web, Android and iOS with the same UI.

**Formats:**
- **EPUB 2/3** (reflowable and fixed-layout) – primary format.
- **PDF** – via PDF.js, with text layer, zoom, fit-width/fit-page, and a "reflow/reader mode" fallback where possible.
- Architecture must allow adding MOBI/AZW3/CBZ (comics) later via the `ReaderEngine` interface; implement CBZ/CBR comic support as an optional extension if time allows.

**Reading features:**
- Paginated mode (page-flip with animation, swipe/tap zones/keyboard arrows) and **continuous scroll mode**.
- **Typography controls:** font family (at least 6 incl. a dyslexia-friendly font like OpenDyslexic/Lexend, serif/sans/mono), font size (slider, 12–40px), line height, paragraph spacing, margins, text alignment (left/justify), hyphenation toggle, publisher-style vs user-style toggle.
- **Themes:** White, Sepia, Gray, Dark, True Black (AMOLED), plus auto-switch with system theme and scheduled night mode. Brightness control on mobile (in-app overlay).
- **Table of contents** drawer with nested chapters and current-chapter highlight; chapter progress.
- **Progress:** percentage, page X of Y (location-based for reflowable), estimated time left in chapter/book (computed from the reader's own speed).
- **Bookmarks:** add/remove, list, jump.
- **Highlights & notes:** select text → color highlight (at least 4 colors), add note, underline, copy (subject to copy-limit policy – see 5.3), share quote (as text or image card, subject to policy). List of all annotations per book with search, filter, jump, export (Markdown/PDF) of the user's own notes.
- **In-book search** with highlighted results and result list.
- **Dictionary lookup & translate:** long-press a word → definition popover (offline dictionary pack optional; use a free dictionary API) and optional translation via a pluggable provider.
- **Text-to-speech:** read aloud using platform TTS with play/pause, speed, voice selection, and sentence highlighting.
- **Footnotes/endnotes** pop-ups, internal links, external links with confirmation.
- Image viewer (tap to zoom) for illustrations; table handling; RTL languages (Arabic, Urdu) and vertical writing (basic) support; Hindi/Devanagari and other Indic scripts must render correctly.
- Gestures: pinch to zoom (PDF/fixed-layout), double-tap, swipe, tap zones configurable (left/right/center).
- Keyboard shortcuts on web (arrows, space, `T` for TOC, `/` for search, `B` for bookmark, `+/-` font size, `Esc`).
- Immersive full-screen mode, keep-screen-awake option, "reading goal" timer.
- **Reading session tracking:** time spent, pages read, speed, streaks (used for stats; respect privacy toggle).
- **Cross-device sync ("Whispersync"-style):** last read position, bookmarks, highlights, notes, reading settings, finished status – synced across devices in near real time with **conflict resolution** (last-write-wins per item using vector/timestamp + device id; position conflicts prompt "Continue from page X on [Device]?").
- **Offline-first:** reader works fully offline for downloaded books; all changes (progress, notes) are queued locally (IndexedDB on web / SQLite on mobile) and synced when online.
- Accessibility: screen-reader support (ARIA, VoiceOver/TalkBack), adjustable contrast, large touch targets, reduced-motion respect, full keyboard navigation.
- Performance: open a typical 5 MB EPUB in < 2 seconds on a mid-range phone; lazy-load chapters; virtualize long content; memory-safe for 100 MB+ PDFs.

### 4.6 Reading Insights & Engagement
- Stats page: books finished, time read per day/week/month, streak, average speed, genres read, yearly "Reading Wrapped"-style summary.
- Reading goals (daily minutes / books per year) with reminders via push.
- Recommendations: content-based (category/author/tags similarity) at first, with a pluggable interface for collaborative filtering later.
- Notifications center (in-app): new release from followed author, price drop on wishlist, pre-order released, gift received, order updates.
- **Follow authors**; manage notification preferences per channel (email/push/in-app).

### 4.7 Settings
Language (i18n), theme, default reader settings, download over Wi-Fi only, storage management, notification preferences, privacy (opt out of analytics/reading stats), security (change password, 2FA, sessions/devices), data export/delete, legal links, app version, "contact support".

---

## 5. CORE FEATURE SET – ADMIN PANEL

### 5.1 Dashboard
KPI cards (today/7d/30d/custom range): revenue, orders, new customers, active readers, refund rate, average order value, top-selling books, conversion funnel (view → cart → checkout → paid), revenue by category/author/country/payment method, charts with date filters, pending actions (reviews to moderate, refund requests, failed payments, files failed processing). Export any report to CSV/XLSX/PDF.

### 5.2 Book Management (Catalog)
- **Create/Edit/Delete(soft)/Archive/Publish/Unpublish/Schedule publish** books.
- **Upload flow (critical):**
  - Drag-and-drop **chunked, resumable uploads** (tus protocol or S3 multipart with presigned URLs) for EPUB/PDF files up to at least **500 MB**; progress bar, pause/resume, retry; client-side checksum (SHA-256).
  - Server-side validation: MIME sniffing (magic bytes, not just extension), file-size limit, **antivirus scan (ClamAV)**, EPUB structural validation (**EPUBCheck**), PDF sanity check (corruption, password-protected detection).
  - **Automatic metadata extraction** from EPUB/PDF (title, author, language, publisher, description, ISBN, cover, TOC, page/word count); admin can review and override every field.
  - **Cover handling:** auto-extract cover; or admin uploads; auto-generate multiple sizes (thumbnail, card, detail, hi-res) in WebP/AVIF with fallbacks; enforce aspect ratio guidance.
  - **Processing pipeline** (BullMQ jobs with status visible in UI: Queued → Scanning → Validating → Processing → Encrypting → Ready/Failed with error reasons and retry button):
    1. Virus scan  2. Validate  3. Extract metadata/cover/TOC  4. Compute word count & reading time  5. Generate **sample** (configurable range)  6. Create **encrypted** delivery copy (Section 6)  7. Store original in a private "masters" bucket and delivery copy in a separate bucket  8. Index for search.
  - Support multiple **file versions/revisions** of the same book (e.g., corrected edition); customers who own the book get the latest version automatically with a changelog; keep history and allow rollback.
  - **Bulk upload:** upload many files at once, or a ZIP + CSV/XLSX manifest to create many books in one go, with a dry-run validation report.
- **Book fields:** title, subtitle, slug (auto + editable), description (rich text, sanitized), short blurb, authors (multiple, with role: author/translator/illustrator/editor), publisher, imprint, series name + number, edition, language(s), categories (multi), tags, ISBN-10/13, publication date, page count, word count, age rating/maturity flag, format, file(s), cover(s), sample settings, pricing, tax class, territory availability (allow/deny countries), **DRM/protection settings** (Section 6), SEO fields (meta title/description), status, featured flags, display order.
- **Pricing:** base price per currency, discounts (percentage/fixed, with start/end dates), free books, "pay what you want" (optional), regional pricing overrides, price history log.
- Author management (profile, bio, photo, social links, books), Publisher management, Category tree editor (drag and drop), Tag management, Series management.
- Bulk actions: publish/unpublish, change category, apply discount, delete, export to CSV.
- Preview exactly how the book looks on the storefront and in the reader before publishing.

### 5.3 Content Protection Policy Settings (per book, with global defaults)
Admin can set: allow/deny **copy-to-clipboard** (or limit to N characters/percent), allow/deny **print** (PDF), allow/deny **text-to-speech**, allow/deny **sharing quotes**, allow/deny **offline download**, max devices, watermark on/off, allow/deny screenshots (where the OS permits blocking), lending allowed (Section 8, optional).

### 5.4 Order & Payment Management
- Orders list with filters (status, date, payment method, customer, amount, coupon), detail page with timeline (created → paid → delivered → refunded), payment provider reference IDs, webhooks log.
- Manual actions: resend receipt, grant a book to a customer for free (comped/with reason), revoke access, issue full/partial refund via provider API, mark fraud, add internal notes.
- Failed payments and webhook error queue with replay.
- Reconciliation report comparing internal records with provider settlements.
- Invoice numbering sequence (legal, gapless per financial year) and credit notes for refunds.

### 5.5 Customer Management
Searchable list; profile view with orders, library, devices, sessions, reading stats (if consent), support notes; actions: suspend/unsuspend, force logout, reset 2FA, verify email manually, delete/anonymize (GDPR), impersonate-view (read-only, audit-logged, Super Admin only), export customer data.

### 5.6 Marketing & Promotions
- **Coupons:** percentage/fixed, min cart value, max discount cap, usage limit total/per user, applicable books/categories/authors, first-purchase-only, validity window, stackability rules, auto-apply link (`?coupon=CODE`), bulk code generation (CSV export).
- **Homepage CMS:** manage banners (image, link, schedule, audience), featured sections order, curated collections.
- **Email campaigns:** newsletter to segments (all, buyers of a category, inactive 30 days, wishlist owners), templates, unsubscribe handling, delivery stats (or integrate with an external provider via webhook).
- Push notification broadcast (segmented) with scheduling.
- Abandoned-cart emails (configurable delay, max 2 reminders, respects consent).
- Referral program (optional): give/get credit.

### 5.7 Reviews & Moderation
Queue of new/reported reviews, approve/reject/edit/delete, ban word list, auto-flag via simple profanity/spam heuristics, reply as publisher.

### 5.8 Support Tools
In-app contact form → ticket system (simple built-in: status, assignee, replies via email, attachments) or integration hook for Zendesk/Freshdesk; canned responses; link ticket to order/user.

### 5.9 System Settings (Super Admin)
Site name/logo/colors/favicons, supported currencies & exchange rates, tax rules per country/state (GST slabs, HSN/SAC for e-books), payment provider keys and toggles (stored encrypted), SMTP/email provider, storage config, sample percentage default, refund policy window, device limit default, maintenance mode, feature flags, legal pages editor (Terms, Privacy, Refund, Cookie), localization strings, SEO defaults, analytics IDs, allowed countries.

### 5.10 Admin Security & Audit
Mandatory 2FA, IP allowlist option, session timeout, audit log viewer with filters/export, login history, role & permission editor (Super Admin), activity alerts (e.g., bulk delete, refund spikes) via email.

---

## 6. CONTENT PROTECTION / DRM (design carefully; document limits honestly)

Full DRM (Adobe/Widevine-class) is out of scope, but implement a **strong, layered, practical protection model** and document clearly what it does and does not prevent in `docs/CONTENT_PROTECTION.md`.

1. **Private storage:** original masters and delivery files live in private buckets; never publicly accessible; no direct URLs exposed.
2. **Authorized delivery only:** the API issues **short-lived (≤ 5 min) signed URLs** or streams through an authorized endpoint **only after verifying entitlement** (purchase exists, not refunded, device registered, not exceeding limits).
3. **Per-book encryption at rest and in transit:** each book is encrypted with **AES-256-GCM** using a unique per-book content key (envelope encryption; master key in KMS/Vault or env-based for local). Chunked encryption so partial downloads and seeking work.
4. **Per-user/device license:** on download the server issues a **license token** (signed JWT/JWE) containing book id, user id, device id, expiry, permissions (copy/print/tts), and the wrapped content key. The app stores the encrypted file in app-private storage and the key material in **secure storage** (Keychain / Android Keystore / WebCrypto non-extractable key + IndexedDB for web). Decryption happens in memory only for rendering; never write decrypted files to disk.
5. **License renewal:** licenses need periodic online re-validation (configurable, e.g., every 30 days for offline) so refunds/revocations take effect; grace period handling when offline.
6. **Visible & forensic watermarking (optional per book):** discreet footer watermark with customer email/ID on each page (PDF) or injected into the reader overlay; for EPUB, optional invisible per-user text fingerprint (e.g., zero-width character patterns / whitespace variations) to trace leaks.
7. **Reader-level restrictions:** disable text selection/copy/print according to the policy; block right-click and drag on web for protected books; on Android set `FLAG_SECURE`, on iOS detect screen recording/screenshot events and blur/notify per policy (best effort).
8. **Anti-abuse:** rate-limit downloads, detect abnormal patterns (many devices, many downloads), auto-flag and notify admins; device registration with fingerprinting (privacy-conscious).
9. **No sharing of accounts:** concurrent-session limits and device caps.
10. **Streaming mode for web (no offline):** deliver chapters/pages progressively rather than the whole file, to reduce full-file exfiltration.

---

## 7. NON-FUNCTIONAL REQUIREMENTS

- **Performance:** API p95 < 300 ms for catalog endpoints; storefront LCP < 2.5 s on 4G; use CDN, HTTP caching/ETags, image optimization, code splitting, DB indexes, N+1 query avoidance.
- **Scalability:** stateless API instances behind a load balancer; horizontal scaling; background workers scale independently; files served via CDN (CloudFront/Cloudflare) with signed URLs.
- **Availability:** graceful degradation, retries with exponential backoff, circuit breakers for third-party calls, zero-downtime migrations.
- **Security (OWASP ASVS L2 as the baseline):** input validation on every endpoint (Zod/class-validator), output encoding, parameterized queries (Prisma), CSRF protection for cookie flows, strict CORS, secure headers (Helmet, CSP, HSTS), rate limiting, brute-force protection, SSRF protection on any URL fetch, safe file handling (no path traversal, zip-bomb protection with size/entry limits during EPUB/ZIP processing), HTML sanitization (DOMPurify/sanitize-html) for descriptions and **sandboxed rendering of EPUB content** (iframe with sandbox, disabled scripts by default), dependency scanning (npm audit/Dependabot/Snyk), secrets scanning, encrypted backups, least-privilege IAM.
- **Privacy & compliance:** GDPR + India DPDP Act readiness: consent management (cookie banner), data minimization, data export/deletion, DPA/Privacy docs templates, PCI-DSS scope minimized (never touch raw card data; use provider-hosted fields/checkout).
- **Internationalization:** i18n from day one (i18next); ship English + Hindi as examples; RTL support; locale-aware dates, numbers, currency; all strings externalized; admin can edit translations.
- **Accessibility:** WCAG 2.2 AA for storefront and reader.
- **Browser/OS support:** latest 2 versions of Chrome, Edge, Firefox, Safari; Android 8+ (API 26+); iOS 15+.
- **Responsive design:** mobile-first; breakpoints for phone, tablet (two-page spread in reader on landscape tablets), desktop.
- **Offline & PWA:** service worker (Workbox), installable, offline shell, offline library, background sync for queued progress/notes.
- **Observability:** correlation IDs across requests, structured logs, metrics (Prometheus format), error tracking, uptime health checks, dashboards documented.
- **Backups & DR:** automated daily Postgres backups with point-in-time recovery, object storage versioning, documented restore drill; RPO ≤ 15 min, RTO ≤ 2 h targets documented.
- **Code quality:** ESLint + Prettier, strict TS, Husky + lint-staged, Conventional Commits, ≥ 80% unit-test coverage on business logic (auth, orders, payments, entitlements, licensing), E2E tests for the critical journeys.

---

## 8. OPTIONAL / "NICE-TO-HAVE" MODULES (implement after core; keep behind feature flags)

- Subscription / "unlimited reading" plan (monthly/yearly) with catalog flagged as subscription-eligible; revenue share reports for authors.
- Library lending/family sharing (share purchases with up to N family members; time-limited loans).
- **Audiobook support** (MP3/M4B streaming with chapters, speed, sleep timer, background playback, sync with e-book position).
- Comics/manga reader (CBZ) with panel-by-panel view.
- Author/publisher self-service portal (upload their own books, see sales, payouts, commission settings) – a multi-vendor marketplace mode.
- Social features: public profile, reading lists, follow friends, book clubs.
- Send-to-device via email, Goodreads-style import/export of shelves.
- AI features (behind provider interface): book summaries, "ask this book" Q&A limited to owned content, smart recommendations.
- Public API + API keys for partners.

---

## 9. KEY BUSINESS RULES & DECISIONS TO IMPLEMENT AND DOCUMENT

### 9.1 Entitlements
A customer **owns** a book if there is a `LibraryItem` linking user→book created by a PAID order, a gift redemption, an admin grant, a free claim, or a subscription entitlement. Refund/revoke removes or flags the item. All reader/download endpoints must check entitlement server-side.

### 9.2 Order state machine
`PENDING → PAID → (FULFILLED) → [PARTIALLY_REFUNDED | REFUNDED]`, plus `FAILED`, `CANCELLED`, `EXPIRED`, `DISPUTED`. Transitions are validated in one service; illegal transitions throw. Every transition is logged.

### 9.3 Pricing/tax calculation
Centralized, unit-tested `PricingService`. Money stored as **integer minor units** with currency code (never floats). Discount order: item discount → coupon → tax. Support tax-inclusive pricing (India B2C default). Rounding rules documented.

### 9.4 App-store payment policy (IMPORTANT – read and implement a configurable strategy)
Apple App Store and Google Play have rules about selling digital goods inside apps (in-app purchase requirements / commissions), and "reader-app"-style exceptions. Implement a **`PURCHASE_MODE` config per platform**:
- `WEB_ONLY_PURCHASE` (default for iOS/Android apps): mobile apps are library + reader only; users buy on the website; the app shows the owned library after login (this is the Kindle-style approach). Link-out behavior must follow current store guidelines for the target regions.
- `IN_APP_PURCHASE`: use native IAP (StoreKit / Google Play Billing, e.g., via RevenueCat or the Capacitor purchases plugin) with server-side receipt validation, mapping store products to catalog books.
- `HYBRID`: web checkout + IAP where required.
Document the trade-offs in `docs/STORE_POLICY.md` and tell me clearly that I must verify the latest Apple/Google policies before publishing the apps.

### 9.5 Other rules
- Free books require login to claim (to build the library) but samples do not.
- A book can't be hard-deleted if any order references it; it can only be archived (existing owners keep access unless admin explicitly revokes).
- Price changes never affect past orders (store price snapshot on order lines).
- Email must be verified before first purchase.
- Reviews only by verified owners; one per book.
- Refund eligibility rules are configurable and enforced server-side.

---

## 10. DATABASE DESIGN (PostgreSQL via Prisma)

Design a normalized schema with proper indexes, FKs, constraints, enums, soft-delete where appropriate (`deletedAt`), and timestamps (`createdAt`, `updatedAt`). Use UUID v7 (or cuid2) primary keys. At minimum, model these entities (add whatever else is needed and provide an ER diagram in `docs/ERD.md` using Mermaid):

`User`, `UserProfile`, `Role`, `Permission`, `UserRole`, `Session`, `Device`, `RefreshToken`, `PasswordResetToken`, `EmailVerificationToken`, `TwoFactorSecret`, `OAuthAccount`, `AuditLog`,
`Book`, `BookFile` (version, format, storageKey, checksum, size, encryptionMeta, status), `BookSample`, `BookCover`, `BookMetadata`, `Author`, `BookAuthor`, `Publisher`, `Series`, `Category`, `BookCategory`, `Tag`, `BookTag`, `BookPrice` (per currency), `Discount`, `TerritoryRule`, `ProtectionPolicy`,
`Cart`, `CartItem`, `Wishlist`, `Order`, `OrderItem`, `Payment`, `PaymentEvent` (webhooks), `Refund`, `Invoice`, `CreditNote`, `Coupon`, `CouponRedemption`, `Gift`, `Bundle`, `BundleItem`, `Subscription` (optional),
`LibraryItem`, `Shelf`, `ShelfItem`, `ReadingProgress`, `Bookmark`, `Highlight`, `Note`, `ReadingSession`, `ReadingGoal`, `DownloadLicense`, `DeviceDownload`,
`Review`, `ReviewVote`, `ReviewReport`, `Follow` (author), `Notification`, `NotificationPreference`, `PushToken`, `EmailLog`, `Banner`, `HomeSection`, `SupportTicket`, `TicketMessage`, `Setting` (key-value, encrypted values flagged), `FeatureFlag`, `UploadJob`, `ProcessingJob`.

Requirements: composite unique constraints (e.g., one `LibraryItem` per user+book; one `Review` per user+book), partial indexes for active records, GIN index for full-text search, and a seed script producing: 1 Super Admin, sample admin roles, 30+ sample books across categories (use public-domain titles from Project Gutenberg with real EPUBs for realistic testing), authors, coupons, and 10 sample customers with orders.

---

## 11. API DESIGN

- RESTful, versioned (`/api/v1`), JSON, consistent response envelope and **RFC 7807 problem+json** errors with machine-readable codes.
- Auto-generated **OpenAPI 3.1** spec served at `/api/docs`; generate the typed client into `packages/api-client`.
- Pagination (cursor-based for lists that grow, offset for admin tables), filtering, sorting, field selection where useful.
- Idempotency keys for payment/order creation endpoints.
- Webhook endpoints for Razorpay & Stripe with signature verification, raw-body handling, retry-safe processing and storage of all events.
- Rate limits per route group (auth, search, downloads, admin).
- Provide a **Postman/Bruno collection** and `docs/API.md` listing every endpoint with request/response examples.

**Endpoint groups (implement all):**
`/auth` (register, login, refresh, logout, verify-email, forgot/reset, oauth, 2fa setup/verify, sessions), `/me` (profile, devices, preferences, data-export, delete), `/catalog` (books, categories, authors, series, search, suggestions, home-sections), `/books/:id` (detail, reviews, sample), `/cart`, `/wishlist`, `/checkout` (create order, apply coupon, create payment, confirm), `/orders`, `/invoices`, `/refunds`, `/library` (list, shelves, status), `/reader` (license, content stream/chunks, manifest), `/sync` (progress, bookmarks, highlights, notes, settings, delta-sync with `since` cursor), `/downloads`, `/gifts`, `/notifications`, `/webhooks/*`, `/admin/*` (all management modules incl. uploads, processing status, dashboards, reports, settings, audit logs), `/health`.

---

## 12. FRONTEND REQUIREMENTS (Customer web/mobile)

- **Design system:** consistent tokens (colors, spacing, radius, typography), light/dark, built from shared `packages/ui`. Provide a Storybook for components.
- **Visual style:** clean, modern, book-focused; large covers, ample whitespace; calm reading palette. Brand colors configurable.
- **Navigation:** web – top nav with search, categories mega-menu, cart, account; mobile – bottom tab bar (Home, Browse/Search, Library, Account) and native-feeling transitions.
- **Pages/screens:** Home, Category/Browse, Search results, Book detail, Author page, Series page, Collection page, Cart, Checkout, Order success, Orders, Order detail/invoice, Wishlist, Library, Shelf detail, Reader, Annotations (all highlights/notes), Reading stats, Notifications, Profile & Settings, Devices, Login/Register/Reset/Verify, 2FA, Gift redeem, Help/FAQ/Contact, static legal pages, 404/500/offline pages.
- **UX details:** skeleton loaders, optimistic updates (wishlist, bookmarks), toasts, empty states with illustrations, error boundaries with retry, form validation messages, confirmation dialogs for destructive actions, pull-to-refresh on mobile, deep links (`readsphere://book/:id`, universal links/app links), share sheet integration.
- **Mobile specifics via Capacitor:** splash screen, app icon sets, status-bar theming, safe-area insets, hardware back button handling, biometric unlock for the app (optional), native file storage for offline books, background download support, push notification registration and handling, secure screen flag, in-app review prompt, app update prompt.
- **Performance:** route-level code splitting, image lazy-loading with blurhash/LQIP placeholders, virtualized lists, prefetch on hover/intent.

## 13. ADMIN FRONTEND REQUIREMENTS

- Data-dense, keyboard-friendly UI: sortable/filterable/paginated tables (TanStack Table), saved filters, column visibility, bulk selection, CSV/XLSX export.
- Rich-text editor (TipTap) for descriptions with sanitization.
- Drag-and-drop for upload, category tree, banner order, section order.
- Real-time upload/processing status via **WebSocket/SSE**.
- Charts with Recharts/ECharts; date-range pickers; comparison to previous period.
- Role-aware UI: hide/disable what the role can't do (but always enforce on the backend).
- Dirty-form warnings, undo toasts for destructive actions, confirmation with typed-name for irreversible actions.

---

## 14. EMAILS & NOTIFICATIONS (templates required)

Welcome/verify email, password reset, login from new device, purchase receipt (with invoice PDF), gift received/sent, pre-order released, refund processed, wishlist price drop, new release from followed author, abandoned cart, reading goal reminder, admin invite, admin alerts (processing failure, refund spike, webhook failures), weekly digest (optional). All templates responsive, branded, localized, with plain-text fallback and unsubscribe/preferences link where legally required. Provide a preview/test-send utility in admin.

---

## 15. ANALYTICS & EVENTS

Define a typed event schema (e.g., `book_viewed`, `search_performed`, `add_to_cart`, `checkout_started`, `purchase_completed`, `sample_opened`, `book_opened`, `reading_session_ended`, `highlight_created`, `download_started/completed`, `refund_requested`). Store first-party events in Postgres (partitioned table) or ClickHouse-ready interface; optional Google Analytics/PostHog hook with consent gating. Power admin dashboards from these events and orders.

---

## 16. DEVOPS, ENVIRONMENTS & DEPLOYMENT

- Environments: `local`, `staging`, `production`; config via env vars validated at startup (Zod).
- `docker-compose.yml` with: api, worker, web, admin, postgres, redis, minio, clamav, mailhog (dev email), and optional meilisearch.
- Multi-stage Dockerfiles, non-root users, health checks, resource limits.
- GitHub Actions: PR checks (lint, typecheck, unit, integration with service containers, build), main → staging deploy, tag → production deploy, mobile build workflows (Android AAB/APK, iOS archive via Fastlane) with signing secrets documented.
- Database migrations run automatically on deploy with a rollback plan; seed only for non-prod.
- Document step-by-step deployment for at least one concrete stack (e.g., single VPS with Docker + Nginx + Let's Encrypt, **and** a scalable option such as AWS ECS/EKS or Fly.io/Render) in `docs/DEPLOYMENT.md`.
- Provide a **mobile release guide**: app icons/splash generation, signing, Play Console & App Store Connect steps, privacy labels/data-safety forms, review-notes template for the reviewer (demo credentials).
- Provide `docs/RUNBOOK.md`: common incidents (payments stuck, webhook failures, upload processing failing, storage full, DB failover).

---

## 17. TESTING REQUIREMENTS

- **Unit tests:** pricing/tax, order state machine, entitlement checks, license issuing/verification, encryption helpers, coupon rules, sync conflict resolution.
- **Integration/API tests** against a real Postgres/Redis via Testcontainers: auth flows, catalog, checkout with mocked provider webhooks, refunds, library/entitlement, admin permissions (each role × sensitive endpoints).
- **E2E (Playwright):** register → verify → browse → search → add to cart → pay (provider test mode/mock) → library → open reader → highlight → reload → progress restored; admin login (2FA) → upload book → processing → publish → visible on storefront; refund flow.
- **Security tests:** authorization bypass (IDOR) tests on every resource endpoint, rate-limit tests, upload abuse tests (malformed/zip-bomb/oversized/EICAR file), XSS tests with malicious EPUB content.
- **Reader tests:** a corpus of sample EPUBs (reflowable, fixed-layout, RTL, large, with footnotes, with images, malformed) and PDFs; automated rendering smoke tests.
- **Load tests (k6):** catalog browsing, search, checkout, and concurrent reader sync; document results and bottlenecks.
- Provide test data factories and a `pnpm test:all` command.

---

## 18. DOCUMENTATION DELIVERABLES

`README.md` (quick start in < 10 minutes), `docs/ARCHITECTURE.md` (diagrams in Mermaid: system context, containers, sequence diagrams for purchase, upload pipeline, download/licensing, sync), `docs/ERD.md`, `docs/API.md`, `docs/CONTENT_PROTECTION.md`, `docs/STORE_POLICY.md`, `docs/DEPLOYMENT.md`, `docs/RUNBOOK.md`, `docs/SECURITY.md` (threat model STRIDE summary), `docs/ASSUMPTIONS.md`, `docs/ADMIN_GUIDE.md` (non-technical, screenshot-friendly, for the business owner), `docs/USER_GUIDE.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and ADRs (`docs/adr/0001-*.md`) for major decisions (monorepo, Capacitor vs Flutter/RN, payment abstraction, encryption design, sync strategy).

---

## 19. LEGAL & POLICY PAGES (generate templates; mark as "review with a lawyer")

Terms of Service, Privacy Policy, Refund & Cancellation Policy, Cookie Policy, Copyright/DMCA (takedown) policy with a takedown request form, Acceptable Use, Content Guidelines for uploaded books, Gift terms. Include GST/tax invoice requirements and e-commerce (India Consumer Protection E-Commerce Rules) disclosures checklist.

---

## 20. EDGE CASES THE IMPLEMENTATION MUST HANDLE

- User pays but the webhook arrives late/never → reconciliation job polls provider for PENDING orders older than N minutes and settles them.
- Double-click on "Pay" / duplicate webhooks → idempotency.
- Price changes while item in cart → show notice and re-price at checkout.
- Book unpublished/removed after purchase → owners retain access; new buyers blocked.
- Book file updated → owners get updated version; reading position remapped (CFI/percentage fallback) and annotations best-effort re-anchored (store text-quote selectors so highlights can re-anchor).
- Upload interrupted/resumed; duplicate upload detection by checksum/ISBN; very large or malformed EPUBs; DRM-locked EPUB/PDF uploaded by admin (detect and reject with message).
- Device clock skew affecting license expiry → rely on server time for validation and allow a small tolerance.
- User downloads on too many devices → friendly message with option to remove a device.
- Offline for a long time → license expiry grace policy and clear UX.
- Two devices editing highlights/progress simultaneously → deterministic conflict resolution.
- Refund after the user has highlights → keep annotations (soft-hidden) in case of repurchase.
- Timezone/DST in scheduled publishing and reading streaks (use user's timezone).
- Email bounces/complaints → suppress list handling.
- Account takeover mitigation: new-device login alerts, session revocation on password change.
- Currency/locale mismatch, unsupported country, tax-ID validation (GSTIN format check).
- Extremely long titles, missing covers (generate default cover with title/author), non-Latin scripts in titles/slugs (transliterate slugs).
- Storage cost control: lifecycle rules for old versions, orphaned file cleanup job.

---

## 21. ACCEPTANCE CRITERIA (definition of done for the whole project)

1. `docker compose up` + `pnpm seed` yields a fully working local system with sample books.
2. An admin can: log in with 2FA, upload an EPUB and a PDF, see processing complete, edit metadata and price, publish, and see it on the storefront within seconds.
3. A customer can: register/verify, find the book via search, read the sample, buy it with a test payment (Razorpay/Stripe test mode), receive email + invoice, see it in the library, open it in the reader, change font/theme, highlight text, add notes, close and reopen on a second device/browser and continue exactly where they left off.
4. Mobile: the Android app (and iOS build instructions) installs, logs in, downloads a book for offline use, and reads it in airplane mode; progress syncs on reconnect.
5. Unauthorized access attempts (no purchase, other user's book, revoked license, expired signed URL) are blocked and tested.
6. Refund by admin immediately revokes access (after license re-validation window for offline copies) and generates a credit note.
7. All automated tests pass in CI; coverage thresholds met; no critical/high vulnerabilities in dependency scan.
8. All documentation deliverables exist and are accurate.
9. Lighthouse (mobile): Performance ≥ 85, Accessibility ≥ 95, Best Practices ≥ 95, SEO ≥ 95 on storefront pages.

---

## 22. CODING STANDARDS

- Strict TypeScript, no `any` without a comment justifying it; shared Zod schemas as the single source of truth for validation and types.
- Layered backend architecture per module: `controller → service → repository`, DTOs for I/O, domain errors mapped to HTTP problems; no business logic in controllers.
- Feature-based folder structure in frontend; presentational vs container separation; hooks for data access.
- Small, pure, testable functions; dependency injection; no global mutable state.
- Meaningful commit history (Conventional Commits), small PR-sized changes, each phase on its own branch.
- Comments explain *why*, not *what*. Public functions documented with TSDoc.
- Accessibility and i18n are part of "done" for every UI component.

---

## 23. SECURITY CHECKLIST (verify before each phase sign-off)

- [ ] Every endpoint has authentication + authorization (deny by default)
- [ ] IDOR checks on all `:id` resources
- [ ] Input validation and size limits everywhere
- [ ] File upload hardening (magic bytes, AV, size, zip limits)
- [ ] Secrets only via env/secret manager; none in repo or logs
- [ ] Passwords Argon2id; tokens hashed at rest; refresh token rotation + reuse detection
- [ ] Payment webhooks verified; amounts re-validated server-side against the order
- [ ] CSP, HSTS, secure cookies (`HttpOnly`, `Secure`, `SameSite`)
- [ ] Rate limiting + brute-force protection
- [ ] PII minimized and encrypted where needed; logs scrubbed
- [ ] Audit logging for admin actions
- [ ] Dependency & container image scanning in CI
- [ ] Backups tested

---

## 24. DELIVERY PLAN (PHASES) — complete each fully, then summarize and continue

**Phase 0 – Foundations:** repo scaffolding, monorepo tooling, linting, CI skeleton, Docker Compose infra, env validation, shared packages, base design system, docs skeleton, ADRs, ERD draft.

**Phase 1 – Identity & Admin Core:** DB schema + migrations, auth (email, OAuth, 2FA, sessions, devices), RBAC, audit log, admin shell, user/admin management, system settings, email service.

**Phase 2 – Catalog & Upload Pipeline:** authors/categories/series/tags, book CRUD, resumable upload, processing pipeline (scan, validate, metadata, cover, sample, encryption), storage abstraction, admin catalog UI, search, seed with public-domain books.

**Phase 3 – Storefront:** home sections, browse/search UI, book detail, wishlist, reviews (read), SEO, i18n base, responsive/PWA shell.

**Phase 4 – Commerce:** cart, pricing/tax, coupons, checkout, Razorpay + Stripe integrations, webhooks, orders, invoices/credit notes, refunds, gifts, admin order management, emails.

**Phase 5 – Library & Reader:** entitlements, licensing/encryption delivery, EPUB + PDF reader, typography/themes, TOC, search, bookmarks, highlights/notes, TTS, dictionary, progress tracking.

**Phase 6 – Sync & Offline:** delta sync API, conflict resolution, IndexedDB/SQLite storage, offline downloads, license renewal, service worker/background sync.

**Phase 7 – Mobile Apps:** Capacitor integration, native plugins (secure storage, filesystem, push, deep links, secure screen), store-policy purchase mode implementation, build pipelines, store-release docs.

**Phase 8 – Engagement & Admin Analytics:** notifications, follow authors, reading stats/goals, recommendations, dashboards/reports, marketing tools, abandoned cart, support tickets.

**Phase 9 – Hardening & Launch:** full E2E suite, load tests, security review (checklist Section 23), accessibility audit, performance tuning, backups/DR drill, final documentation, launch checklist.

**Phase 10 (optional) – Extensions:** subscriptions, audiobooks, comics, lending, multi-vendor portal, AI features (Section 8).

---

## 25. WHAT TO OUTPUT RIGHT NOW

1. Confirm the stack and list any deviations with reasons.
2. List your assumptions and any questions that would materially change the architecture (max 10, each with your default answer so you can proceed without waiting).
3. Present the final folder structure, the data model (Mermaid ERD), and the system architecture diagram.
4. Then begin **Phase 0** and produce all files with complete, runnable code, followed by exact commands to run and verify it, and a short summary of what Phase 1 will deliver.

Be exhaustive and precise. Do not skip features, do not stub critical logic, and do not reduce scope silently — if something must be deferred, say so explicitly, explain why, and record it in `docs/ASSUMPTIONS.md`.

---
*End of master prompt.*
