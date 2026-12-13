# Reading App: Product & Technical Specification

> Working title: **Pagewise** (placeholder, rename freely)
Platforms: **Web, Android, iOS** (single codebase where possible)
Document version: 1.0 | Status: Draft for build planning
> 

---

## Table of Contents

1. Vision & Goals
2. Target Users
3. Platform & Tech Strategy
4. App Structure & Navigation
5. Feature Specifications
6. Data Model
7. API Design
8. AI Architecture
9. Payments, Subscriptions & Rentals
10. Audio & Accessibility
11. Security & Privacy
12. Content Moderation
13. Non-Functional Requirements
14. Analytics & Metrics
15. Release Roadmap
16. Risks & Open Questions
17. Appendix

---

## 1. Vision & Goals

### Vision

A single place to **buy, read, understand, annotate, and write** books. A reading app where the AI acts as a reading companion, not a gimmick, and where readers can also become writers.

### Core Goals

| # | Goal | Success Signal |
| --- | --- | --- |
| G1 | Frictionless book discovery and purchase | Store → purchase conversion rate |
| G2 | A reading experience that feels natural | Avg. session length, D30 retention |
| G3 | AI that deepens comprehension | % of readers using "Ask AI" per session |
| G4 | Make reading accessible to everyone | Audiobook usage, accessibility audit pass |
| G5 | Turn readers into writers | Published articles / books per month |
| G6 | Sustainable monetisation | Purchases + rental subscription revenue |

### Non-Goals (v1)

- Physical book sales or shipping
- Social features beyond text comments (no DMs, no images/GIFs)
- Offline AI (AI requires network in v1)
- Video content

---

## 2. Target Users

| Persona | Description | Key Needs |
| --- | --- | --- |
| **Casual Reader** | Reads a few books a year | Easy store, recommendations, reading goals |
| **Student / Researcher** | Reads to learn | Highlights, dictionary, AI explanations, saved quotes |
| **Avid Reader** | Reads weekly | Shelf organisation, read-list, rentals, stats |
| **Visually Impaired / Print-Disabled** | Needs audio or assistive tech | Audiobook conversion, screen reader support, large text |
| **Writer / Blogger** | Wants to publish | Markdown editor, Space, book publishing |

---

## 3. Platform & Tech Strategy

### 3.1 Recommended Approach: One Codebase, Three Targets

| Option | Pros | Cons |
| --- | --- | --- |
| **Flutter** (Dart) | One codebase for web, Android, iOS; excellent custom rendering for a reader | Web SEO is weaker; larger web bundle |
| **React Native + Expo + React Native Web** | Shared TypeScript with backend; strong ecosystem | Web experience can need extra tuning |
| **Next.js (web) + React Native (mobile), shared packages** | Best web SEO (store pages indexed), best native feel | Two UI layers to maintain |

**Recommendation:** **Expo (React Native) for Android/iOS + Next.js for web**, sharing a TypeScript monorepo (types, API client, validation, business logic). The store pages benefit from SEO, and the reader benefits from native text rendering on mobile.

> If the team is small and web SEO is not a priority, choose **Flutter** for the lowest maintenance cost.
> 

### 3.2 Proposed Stack

| Layer | Technology |
| --- | --- |
| Monorepo | Turborepo / Nx, pnpm |
| Mobile | Expo (React Native), TypeScript |
| Web | Next.js (App Router), TypeScript, Tailwind |
| Backend API | Node.js (NestJS) or Python (FastAPI) |
| Database | PostgreSQL (primary), Redis (cache, rate limits, queues) |
| Search | Meilisearch / Elasticsearch (keyword) + pgvector or Qdrant (semantic/story search) |
| Object storage | S3-compatible (books, covers, audio, exports) |
| CDN | CloudFront / Cloudflare |
| Auth | Auth provider (Firebase Auth / Supabase Auth / Auth0) or self-hosted with OAuth 2.0 |
| Payments | Razorpay / Stripe (web), Google Play Billing, Apple StoreKit (see §9) |
| AI | LLM API (e.g. Claude API) + embeddings model |
| TTS | Cloud neural TTS (Google / Azure / ElevenLabs / Polly) |
| Background jobs | BullMQ / Celery (audiobook generation, embeddings, emails) |
| Ebook format | **EPUB** (primary); PDF supported later |
| Reader engine | epub.js (web), Readium / custom renderer (mobile) |
| Push notifications | FCM + APNs |
| Observability | Sentry, OpenTelemetry, Grafana/Prometheus |
| CI/CD | GitHub Actions, EAS Build, Vercel / container hosting |

### 3.3 High-Level Architecture

```
┌──────────────────────────── Clients ────────────────────────────┐
│   Web (Next.js)      Android (Expo)        iOS (Expo)           │
└───────────────┬───────────────┬───────────────┬─────────────────┘
                │               │               │
                └───────────────┼───────────────┘
                                │ HTTPS / REST (+ WebSocket for streaming AI)
                      ┌─────────▼─────────┐
                      │    API Gateway    │  rate limiting, auth, WAF
                      └─────────┬─────────┘
   ┌──────────┬────────────┬────┴─────┬────────────┬─────────────┐
   ▼          ▼            ▼          ▼            ▼             ▼
 Auth     Catalog &     Library &   Social/     Payments &    AI Service
 Service  Search        Reading     Comments    Entitlements  (chat, define,
          Service       Service     Service     Service       search, recs)
   │          │            │          │            │             │
   └──────────┴────────────┴────┬─────┴────────────┴─────────────┘
                                ▼
        PostgreSQL · Redis · Object Storage · Vector DB · Queue
                                ▲
                       Workers (TTS, embeddings,
                       EPUB processing, email)
```

Start as a **modular monolith** and split services only when scale demands it.

---

## 4. App Structure & Navigation

### 4.1 Primary Navigation (Bottom Bar on mobile / Sidebar or Top Nav on web)

| Tab | Purpose |
| --- | --- |
| **Store** | Discover and buy or rent new books |
| **Shelf** | All owned and rented books; continue reading |
| **Space** | Write and read articles, personal notepad |
| **More (⋯ Overflow)** | Everything else, extensible for future versions |

### 4.2 Overflow Menu Contents (v1)

- Profile (view and edit)
- Highlights
- Saved (quotes)
- Read-list (wishlist)
- Reading Goals
- Book Studio (write your own books)
- Requests (book requests)
- Subscription / Billing
- Settings (theme, fonts, security, 2FA, language)
- Help & Feedback
- *(Reserved slots for future features)*

> **Design note:** Overflow is built from a **config-driven registry** (a JSON list of menu items with icon, label, route, feature flag) so new entries can be added without redesigning navigation.
> 

### 4.3 Responsive Behaviour

| Breakpoint | Layout |
| --- | --- |
| Mobile (<640px) | Bottom tab bar, full-screen reader |
| Tablet (640–1024px) | Bottom bar or rail, two-page reader spread optional |
| Desktop (>1024px) | Left sidebar, reader with optional side panel (AI chat / notes / highlights) |

---

## 5. Feature Specifications

### 5.1 Authentication & Account

**Requirements**

- Sign up / log in with **Google** (OAuth 2.0 / Sign in with Google) and **Email + password**.
- Email verification (link or OTP) before purchases are allowed.
- Password reset via email.
- **Apple Sign-In** is mandatory on iOS if any third-party social login is offered (App Store rule).
- **2FA**: TOTP authenticator app (primary), email OTP (fallback), backup codes. Optional SMS later.
- Session management: view and revoke active devices.
- Account deletion and data export (required by Apple, Google, and GDPR/DPDP).

**Acceptance Criteria**

- A user can enable 2FA from Settings → Security; the next login requires a code.
- Losing the authenticator device is recoverable with backup codes.
- Rate-limit login attempts (e.g. 5/min/IP and per account) with lockout and notification email.

---

### 5.2 Book Store

**Screens:** Store Home, Category/Genre Page, Book Detail, Cart/Checkout, Order History.

**Store Home**

- Hero carousel (featured), "Trending", "New Releases", "Top Rated", "Because you read X", "Genres".
- Search bar pinned at top.

**Book Detail Page**

- Cover, title, author(s), genre tags, language, page count, estimated reading time, publication date.
- **Description** (rich text, "read more" expand).
- **Rating** summary (average, distribution histogram) and the user's own rating control.
- **Comments** section (see §5.8).
- Sample preview (first N% of the book, free).
- Price, **Buy** button, **Rent** button (with price by duration), **Add to Read-list**.
- "More by this author", "Similar books".
- Audiobook available badge.

---

### 5.3 Search

Four modes, unified in one search UI with a mode switcher or smart auto-detection.

| Mode | Behaviour | Tech |
| --- | --- | --- |
| **Title / Keyword** | Fuzzy, typo-tolerant, instant results | Meilisearch/Elastic |
| **Author-based** | Author profile + all books | Indexed author entity |
| **Genre-based** | Filter by genre, sub-genre, mood, length, rating, price | Facets |
| **AI Story Search** | User describes plot ("a boy discovers he can talk to dragons in a post-apocalyptic world") and gets matches | Embeddings + vector search + LLM re-ranker |

**AI Story Search Flow**

1. User types a free-text description.
2. Backend embeds the query → vector search over book-description/summary embeddings → top 30 candidates.
3. LLM re-ranks and generates a one-line "why this matches" for the top 5–10.
4. Results shown with match explanations.

**Filters:** price range, rating, language, page count, free/paid, rentable, has audiobook.

---

### 5.4 Book Request

- User submits: title, author, optional ISBN/link, optional note.
- System checks whether the book already exists; if so, redirects to it.
- Duplicate requests merge and increase the **request count** (upvote); users can "+1" an existing request.
- Status: `Submitted → Under Review → Acquiring → Available / Declined`.
- Notification when a requested book becomes available.
- Admin dashboard lists requests sorted by demand.

---

### 5.5 Reader (Core Experience)

**Rendering**

- EPUB reflowable text; paginated and continuous-scroll modes.
- Customisation: font family (incl. a dyslexia-friendly font such as OpenDyslexic/Lexend), size, line spacing, margins, alignment, themes (Light, Sepia, Dark, True Black, custom), brightness.
- Progress: page / % / time left in chapter and book.
- Table of contents, in-book search, jump to chapter.
- Bookmarks.
- **Reading position sync** across devices (CFI-based position for EPUB).
- Offline reading for downloaded books (encrypted local storage).
- "Natural layout": book-like page margins, subtle page-turn animation (optional), typographic quality (hyphenation, widow/orphan control, proper ligatures).

**Text Interaction (long-press)**

| Gesture | Result |
| --- | --- |
| **Long-press a word** | Dictionary popover (definition, part of speech, pronunciation, example, synonyms, "Ask AI to explain in context") |
| **Long-press and drag to select** (word → sentence → paragraph) | Floating toolbar: **Highlight · Note · Save Quote · Ask AI · Copy · Listen** |

**Dictionary**

- Source: licensed or open dictionary API (e.g. Wiktionary / Free Dictionary API / Oxford / Merriam-Webster license) with cached local lookups.
- Pronunciation audio (TTS or dictionary audio).
- Offline mini-dictionary for common words (optional, later).
- Multi-language dictionary support (later).
- Tap "Save word" to add to a personal **Vocabulary** list (future-ready).

**Ask AI About Selection**

- Opens a side panel (desktop) or bottom sheet (mobile) with the selected passage pinned as context.
- Preset chips: *Explain simply · Summarise · What does this mean here? · Why did the author write this? · Translate · Give an example*.
- Free-form follow-up questions; streaming responses.
- Conversation is saved per book and visible later.

---

### 5.6 Book AI Chat

- A **chat with the book**: ask questions about plot, characters, themes, or ideas.
- **Spoiler-safe mode (default ON):** the AI only uses content up to the reader's current position and never reveals later content. Toggle to allow full-book context.
- Grounded answers via retrieval (RAG) over the book's text, with **citations** (chapter and passage link that jumps to the reader location).
- Modes: *Companion* (discuss), *Tutor* (quiz me), *Summary* (recap so far / "previously in this book").
- Rate limits and fair-use quotas per plan.
- Users can only chat with books they own, rent, or are sampling (sample limited to sample text).

**Copyright note:** AI answers must paraphrase, not reproduce long verbatim stretches beyond a small quote limit, to protect publisher/author rights.

---

### 5.7 Ratings

- 1–5 stars (half-stars optional), one rating per user per book, editable.
- Only users who own or have rented the book may rate (reduces abuse); optionally allow "verified reader" badge.
- Aggregates: average, count, distribution; cached and recalculated asynchronously.

---

### 5.8 Comments (Text-Only)

**Rules**

- **Plain text only**: no images, GIFs, videos, file attachments, or embedded media.
- Server-side validation strips HTML/markdown media syntax and rejects attachment payloads; the client doesn't render image tags or auto-embed links.
- Max length (e.g. 2,000 chars); links shown as plain, non-previewed text (or disabled in v1).
- Features: post, reply (one level of threading), edit within a window, delete own, like/upvote, report.
- Sort: Top / Newest.
- **Spoiler tag**: author can mark a comment as spoiler (collapsed by default).
- Rate limits: e.g. 5 comments/minute, 50/day.
- Moderation: see §12.

---

### 5.9 Shelf

- The library of everything **owned (purchased)** and **rented (active)**.
- Tabs/filters: *All · Reading · Not started · Finished · Rented · Purchased · Downloaded*.
- Rented books show a **countdown badge** ("3 days left"); expired rentals move to an "Expired" state with a "Rent again / Buy" CTA, while keeping the user's highlights and notes.
- Sort: recent, title, author, progress, purchase date.
- Custom collections ("Sci-fi 2026", "To revisit").
- Grid and list views; "Continue reading" row at the top.
- Download and remove download controls.

---

### 5.10 Highlights (Separate Section)

A dedicated area outside the Shelf (under Overflow, with a quick-link from the Shelf).

- Lists **all highlights across all books**, grouped by book, filterable by color, date, tag.
- Each highlight stores: text, color, optional note, location (CFI), chapter, timestamp.
- Tap a highlight → opens the book at that exact location.
- Edit color, add or edit a note, delete.
- **Export**: Markdown, PDF, or plain text (per book or all).
- Search within highlights.
- Highlights persist even if a rental expires (read-only view of the text snippet; re-opening the book requires access).

---

### 5.11 Saved (Quotes)

- Save any selected passage as a **Quote** (distinct from highlight: curated, shareable).
- Fields: quote text, book, author, optional personal caption, tags.
- Browse by book, author, tag; search.
- **Share as text** (v1) and later as a generated quote card image.
- Respect fair-use limits on share length.

---

### 5.12 Read-list (Wishlist)

- Add any store book to the Read-list from the card or detail page.
- Notifications: **price drop**, **now available for rent**, **audiobook available**.
- Quick actions: Buy, Rent, Remove, Move to a priority.
- Sort by date added / price / priority.

---

### 5.13 Recommendations

| Type | Method |
| --- | --- |
| "Because you read X" | Item-to-item similarity (embeddings + co-reads) |
| "Based on your genres and highlights" | User preference vector |
| "Trending now" | Time-decayed popularity |
| "Readers also bought" | Collaborative filtering |
| "AI picks" | LLM-curated, using reading history, ratings, and goals; includes a short explanation |
| Cold start | Onboarding genre/author picker |

User can mark **"Not interested"** to tune results.

---

### 5.14 Reading Goals (Customisable)

- Goal types: **books per year/month**, **pages per day**, **minutes per day**, **reading streak**, **genre challenge** (e.g. "3 non-fiction books"), **custom** (title + target + unit + period).
- Progress ring/bar, streak calendar, weekly/monthly stats and charts.
- Reminders (push or email) at user-chosen times.
- Gentle nudges and achievements/badges (opt-in).
- Year-in-review summary.

---

### 5.15 Space (Writing & Publishing Hub)

Space is the app's **Substack-style** area. It contains three sub-areas:

| Sub-tab | Description |
| --- | --- |
| **Explore** | Read articles published by other users; follow authors; like and comment (text-only) |
| **My Writing** | Drafts and published articles by the user |
| **Notepad** | Private, never-public personal notes (see §5.16) |

**Article Editor**

- Markdown-first, distraction-free, Substack-style writing setup: large title, subtitle, clean body, floating formatting toolbar, slash (`/`) commands, live preview or WYSIWYG toggle.
- Supports: headings, bold/italic, lists, block quotes, code blocks, dividers, links, **book embed cards** (reference a book from the store), and images if allowed (decide policy; see §16).
- Autosave drafts; version history (last N versions).
- Publish settings: visibility (Public / Followers / Unlisted link), tags, cover, reading time auto-calculated.
- Published articles appear on the author's public profile page and in Explore.
- Engagement: likes, text-only comments, follows.
- **Convert to Audio:** every published article gets an auto-generated audio version (see §10).
- Import/Export `.md`.

---

### 5.16 Personal Notepad

- A **private** writing space (never published, never indexed).
- Files stored as **`.md`**; Substack-style clean editor.
- Folders / tags, search, pinned notes, daily-note template.
- Link a note to a book or highlight (e.g. "From *Atomic Habits*").
- **"Promote to Space"**: one tap converts a private note into an article draft.
- Sync across devices; offline editing with conflict resolution (see §13).
- Optional end-to-end encryption of notes (stretch goal).
- Export all notes as a `.zip` of `.md` files.

---

### 5.17 Book Studio (Write Your Own Books)

A personal space to **write and publish books** inside the app.

**Authoring**

- Project = a book with metadata (title, subtitle, description, genre, language, cover, price, rental eligibility).
- **Chapter-based** structure: create, reorder (drag and drop), rename, split/merge chapters.
- Markdown editor with the same Substack-style experience; word count, daily writing goal, focus mode.
- Auto-save, version history, restore points ("snapshots").
- Import `.md` / `.docx` / `.txt`; export `.md`, `.epub`.
- Front matter and back matter pages (dedication, about the author, acknowledgements).

**Publishing Workflow**

```
Draft → Self-check (metadata, cover, minimum length)
      → Submit for Review (automated + manual checks)
      → Approved → Published in Store (EPUB generated)
      → (or) Rejected with reasons
```

- Automated checks: plagiarism / duplicate-content detection, prohibited content, formatting validation.
- Author sets price (or free), rental eligibility; platform takes a commission (configurable).
- Author dashboard: sales, rentals, reads, ratings, comments, earnings, payout status.
- **Payouts**: KYC and bank/UPI details, payout schedule, tax documents.
- Published books automatically get an audiobook version.
- Authors can publish updates (new edition); readers who own the book are notified.

---

### 5.18 Profile

- Avatar, display name, bio, links.
- Public profile (optional): published articles, published books, favourite quotes (opt-in), followers/following counts.
- Private data (library, highlights, notes) is never public unless explicitly shared.
- Edit email, password, linked accounts, 2FA, devices, notification preferences, language.

---

### 5.19 Notifications

| Channel | Examples |
| --- | --- |
| Push | Rental expiring, wishlist price drop, requested book available, goal reminder, new follower |
| Email | Receipts, security alerts, weekly reading digest |
| In-app | Comment replies, likes, system messages |

All categories are individually toggleable.

---

## 6. Data Model

### 6.1 Entity Overview

```
User ──< Session
User ──< Purchase >── Book
User ──< Rental   >── Book
User ──< Subscription
User ──< ReadingProgress >── Book
User ──< Highlight >── Book
User ──< SavedQuote >── Book
User ──< WishlistItem >── Book
User ──< Rating >── Book
User ──< Comment >── (Book | Article)
User ──< Article ──< ArticleAudio
User ──< Note
User ──< BookProject ──< Chapter   (publishes to) Book
User ──< ReadingGoal ──< GoalProgress
User ──< BookRequest
Book ──< BookAudio
Book >──< Author
Book >──< Genre
Book ──< BookEmbedding
User ──< AIConversation ──< AIMessage
```

### 6.2 Key Tables (PostgreSQL, simplified)

```sql
users (
  id uuid pk, email citext unique, email_verified bool,
  display_name text, avatar_url text, bio text,
  auth_provider text, password_hash text null,
  twofa_enabled bool, twofa_secret_enc text null,
  locale text, created_at timestamptz, deleted_at timestamptz null
);

books (
  id uuid pk, title text, subtitle text, description text,
  language text, page_count int, word_count int,
  isbn text null, publisher text null, published_at date,
  cover_url text, epub_url text, sample_epub_url text,
  price_minor int, currency text,
  rentable bool, rental_base_price_minor int,
  source text,              -- 'catalog' | 'user_published'
  author_user_id uuid null, -- for user-published
  status text,              -- draft|in_review|published|delisted
  avg_rating numeric(3,2), rating_count int,
  created_at timestamptz
);

authors (id, name, bio, photo_url);
book_authors (book_id, author_id);
genres (id, name, parent_id);
book_genres (book_id, genre_id);

purchases (
  id uuid pk, user_id, book_id, amount_minor int, currency text,
  provider text, provider_txn_id text, status text, created_at
);

rentals (
  id uuid pk, user_id, book_id, starts_at, expires_at,
  price_minor int, duration_days int, status text   -- active|expired|cancelled
);

subscriptions (
  id uuid pk, user_id, plan_id, provider, provider_sub_id,
  status text, current_period_end timestamptz, cancel_at_period_end bool
);

reading_progress (
  user_id, book_id, location_cfi text, percent numeric,
  last_read_at timestamptz, finished_at timestamptz null,
  primary key (user_id, book_id)
);

highlights (
  id uuid pk, user_id, book_id, cfi_range text, text text,
  color text, note text null, chapter text, created_at, updated_at
);

saved_quotes (
  id uuid pk, user_id, book_id, text text, caption text null,
  tags text[], cfi_range text, created_at
);

wishlist_items (user_id, book_id, added_at, priority int);

ratings (user_id, book_id, stars smallint, updated_at,
         primary key (user_id, book_id));

comments (
  id uuid pk, user_id, target_type text,  -- 'book' | 'article'
  target_id uuid, parent_id uuid null,
  body text,                              -- plain text only
  is_spoiler bool, like_count int, status text, created_at, edited_at
);

articles (
  id uuid pk, user_id, title text, subtitle text, body_md text,
  cover_url text null, status text,       -- draft|published|unlisted
  visibility text, published_at, audio_status text
);

notes (id, user_id, title, body_md, folder_id, linked_book_id null,
       pinned bool, updated_at, version int);

book_projects (id, user_id, title, metadata jsonb, status, updated_at);
chapters (id, project_id, title, body_md, position int, updated_at);
chapter_snapshots (id, chapter_id, body_md, created_at);

reading_goals (
  id, user_id, type text, target numeric, unit text,
  period text, starts_on, ends_on null, active bool
);

book_requests (
  id, user_id, title, author, isbn null, note, status, created_at
);
book_request_votes (request_id, user_id);

book_embeddings (book_id, chunk_idx, chunk_text, embedding vector(1536));

ai_conversations (id, user_id, book_id, context_type, created_at);
ai_messages (id, conversation_id, role, content, citations jsonb, created_at);

audio_assets (
  id, source_type text, source_id uuid, voice text, language text,
  status text, storage_url text, duration_sec int, chapters jsonb
);
```

---

## 7. API Design

REST + JSON over HTTPS (`/v1`), WebSocket/SSE for streaming AI. OpenAPI spec auto-generated.

### 7.1 Representative Endpoints

| Area | Method & Path | Notes |
| --- | --- | --- |
| Auth | `POST /auth/signup`, `/auth/login`, `/auth/google`, `/auth/refresh`, `/auth/logout` | JWT access (short) + rotating refresh |
| 2FA | `POST /auth/2fa/setup`, `/auth/2fa/verify`, `/auth/2fa/disable`, `/auth/2fa/backup-codes` |  |
| Catalog | `GET /books`, `GET /books/{id}`, `GET /books/{id}/sample` |  |
| Search | `GET /search?q=&mode=title|author|genre`, `POST /search/story` | story = AI |
| Request | `POST /requests`, `GET /requests`, `POST /requests/{id}/vote` |  |
| Library | `GET /library`, `GET /library/{bookId}/access` | access check returns signed URL |
| Reading | `PUT /progress/{bookId}`, `GET /progress` | debounced sync |
| Highlights | `GET/POST /highlights`, `PATCH/DELETE /highlights/{id}`, `GET /highlights/export` |  |
| Quotes | `GET/POST /quotes`, `DELETE /quotes/{id}` |  |
| Wishlist | `GET/POST /wishlist`, `DELETE /wishlist/{bookId}` |  |
| Ratings | `PUT /books/{id}/rating` |  |
| Comments | `GET/POST /books/{id}/comments`, `POST /comments/{id}/report` | text-only validation |
| Dictionary | `GET /dictionary?word=&lang=` | cached |
| AI | `POST /ai/explain`, `POST /ai/chat` (stream), `GET /ai/conversations?bookId=` |  |
| Recs | `GET /recommendations?type=` |  |
| Goals | `GET/POST/PATCH/DELETE /goals`, `GET /goals/stats` |  |
| Space | `GET/POST /articles`, `PATCH /articles/{id}`, `POST /articles/{id}/publish` |  |
| Notes | `GET/POST /notes`, `PATCH/DELETE /notes/{id}`, `POST /notes/{id}/promote` |  |
| Studio | `GET/POST /projects`, `/projects/{id}/chapters`, `POST /projects/{id}/submit` |  |
| Audio | `GET /audio/{type}/{id}`, `POST /audio/{type}/{id}/generate` |  |
| Payments | `POST /checkout/session`, `POST /webhooks/{provider}`, `POST /iap/verify` |  |
| Rentals | `GET /rentals/quote?bookId=&days=`, `POST /rentals` |  |
| Profile | `GET/PATCH /me`, `DELETE /me`, `GET /me/export` |  |

### 7.2 Conventions

- Cursor-based pagination, ISO-8601 timestamps, idempotency keys on payment endpoints.
- Consistent error format: `{ "error": { "code": "...", "message": "...", "details": {} } }`.
- Versioned API; deprecation headers.

---

## 8. AI Architecture

### 8.1 Capabilities

| Feature | Approach |
| --- | --- |
| Explain selected passage | Prompt = passage + surrounding context (±N paragraphs) + book metadata + user request |
| Chat with book | RAG: chunk book → embed → retrieve top-k chunks **restricted to ≤ reader position** (spoiler-safe) → LLM answers with citations |
| Story-based search | Embedding similarity over book summaries + LLM re-rank |
| Recommendations explainer | LLM generates a short reason per pick |
| Contextual dictionary | LLM explains a word *as used in this sentence* |
| Article/Book Studio helpers (later) | Grammar, outline, rephrase (opt-in) |

### 8.2 Ingestion Pipeline (per book)

1. Parse EPUB → chapters → paragraphs, preserving CFI locations.
2. Chunk (300–800 tokens, overlap ~50), store `chunk_idx`, chapter, start/end CFI.
3. Generate embeddings; store in vector DB.
4. Generate a book-level summary and per-chapter summaries (used for story search and recaps).

### 8.3 Guardrails

- **Spoiler control:** retrieval filter `chunk.position <= user.position` by default.
- **Copyright control:** system prompt instructs paraphrasing; cap verbatim quotes; no full-chapter reproduction.
- **Access control:** AI endpoints verify entitlement (owned / active rental / sample only).
- **Prompt-injection defence:** book text is treated as untrusted data; never as instructions.
- **Cost control:** per-user daily/monthly token quotas, response caching for repeated "explain" requests, smaller model for simple lookups, larger model for deep chat.
- **Privacy:** user AI conversations are private, not used for training, and deletable.
- Streaming responses (SSE) for perceived speed.

---

## 9. Payments, Subscriptions & Rentals

### 9.1 Payment Channels

| Platform | Mechanism | Notes |
| --- | --- | --- |
| Web | Payment gateway (Razorpay / Stripe) | Cards, UPI, net banking, wallets |
| Android | Google Play Billing **or** permitted alternative | Google Play policy applies to digital goods |
| iOS | Apple In-App Purchase (StoreKit) | Apple requires IAP for digital goods (e-book "reader app" exceptions exist but are narrow; verify current policy) |

> **Important:** Both Apple and Google take a commission (typically 15–30%) on digital goods sold in-app and have strict rules on steering users to external payments. Check current policies before launch and design pricing accordingly. A common strategy: **buy on web**, with apps for reading, while still offering native IAP where required.
> 

### 9.2 Purchase Flow

1. User taps **Buy** → server creates an order.
2. Client completes payment via the platform's channel.
3. Provider webhook / receipt verification → server confirms → creates `purchase` entitlement.
4. Book appears on **Shelf**; download link is signed and short-lived.
5. Receipt emailed; refunds handled per policy (e.g. within X hours if less than Y% read).

### 9.3 Rental / Subscription Model

The requirement: *"subscription based to rent the book for some time, with pricing according to book length."*

**Rental pricing formula (proposal)**

```
base_unit   = word_count / 1000                 // per 1,000 words
rental_price(duration) = max(MIN_PRICE,
        base_unit × RATE_PER_1K_WORDS × duration_multiplier)

duration_multiplier:
   7 days  → 1.0
  14 days  → 1.6
  30 days  → 2.5
  90 days  → 4.5
```

- Price is capped at a percentage of the purchase price (e.g. never above 60%) so buying remains a sensible option for long rentals.
- "Pages" are unreliable in reflowable formats, so **word count** is the pricing basis; show estimated reading time to users.
- Rental can be **upgraded to purchase**, with the rental fee partly credited (e.g. 50%).

**Two commercial models (can coexist)**

| Model | Description |
| --- | --- |
| **Pay-per-rental** | One-off payment, access for N days |
| **Subscription plans** | Monthly/annual plan with a rental credit allowance (e.g. "3 books/month up to 100k words") or an "all-you-can-read" catalog tier |
- Subscriptions auto-renew, can be cancelled any time, with grace period handling and dunning emails.
- On expiry: access revoked server-side; downloaded files become unreadable (DRM license expiry); highlights and notes remain.
- Revenue share with authors/publishers for rental reads (define: per rental, or pooled by pages read).

### 9.4 Entitlement Service

A single source of truth that answers: *"Can user U read book B right now?"* Sources: purchase, active rental, subscription catalog access, free book, sample. All reader and AI endpoints call it.

### 9.5 Taxes & Compliance

- GST/VAT handling by region, invoices/receipts, currency display, refunds policy page.
- PCI compliance is delegated to the gateway (never store card data).

---

## 10. Audio & Accessibility

### 10.1 Audiobook Generation (Every Book)

- Pipeline: EPUB text → clean (remove footnote markers, page numbers, tables handling) → split by chapter → TTS → audio files (AAC/MP3, chunked HLS for streaming) → stored in object storage.
- Done as **background jobs**, generated once per book/voice/language and cached.
- Chapter markers, sleep timer, speed control (0.5×–3×), background playback, lock-screen controls, resume sync with the text position.
- **Read-along highlighting:** sentence-level highlight in the reader while audio plays (store timestamp ↔ CFI map).
- Voice choices (at least 2–3 per language); future premium voices.
- Articles in **Space** are also converted to audio automatically on publish (and re-generated on edit).
- Label clearly as **"AI-narrated"**.
- Cost and rights: confirm publisher licensing allows synthetic narration for catalog books; user-published content requires author consent via publishing terms.

### 10.2 Accessibility (WCAG 2.2 AA target)

- Full **screen reader** support (TalkBack, VoiceOver, NVDA/JAWS) with semantic labels on every control.
- Dynamic type and scalable text up to 200%+, no layout breakage.
- High-contrast themes, colour-blind-safe highlight palette (colour + pattern/label).
- Dyslexia-friendly font and spacing options.
- Keyboard navigation on web with visible focus.
- Reduced motion setting (disable page-turn animation).
- Audiobook available to everyone, but surfaced prominently in accessibility settings.
- Captions/transcripts are inherent (text and audio synced).
- Accessibility audit before each major release.

---

## 11. Security & Privacy

| Area | Measure |
| --- | --- |
| Transport | TLS 1.2+ everywhere, HSTS |
| Auth | Short-lived JWT access tokens, rotating refresh tokens, secure storage (Keychain/Keystore, httpOnly cookies on web) |
| 2FA | TOTP, backup codes, secrets encrypted at rest |
| Passwords | Argon2id/bcrypt, breached-password check |
| Authorization | Entitlement checks server-side on every content request |
| Content protection (DRM) | Encrypted EPUB at rest and on device; per-user, per-device keys; short-lived signed URLs; license expiry for rentals. Consider **Readium LCP** or a lightweight custom scheme. No DRM is unbreakable; combine with watermarking (invisible user ID) for deterrence. |
| Copy limits | Limit copy/share/export to fair-use thresholds; disable screenshots on sensitive screens (Android `FLAG_SECURE`) where policy requires |
| API | Rate limiting, WAF, input validation, CSRF protection (web), CORS allowlist |
| Data | Encryption at rest, backups, least-privilege IAM, secrets in a vault |
| Privacy | Privacy policy, consent management, data minimisation, export/delete (GDPR, India's DPDP Act, CCPA), minors' handling (COPPA/age gate) |
| Notes privacy | Notepad content never exposed to staff by default; optional E2EE |
| Logging | No sensitive data in logs; audit log for admin actions |
| Dependencies | Automated vulnerability scanning, SAST, periodic pen-test |

---

## 12. Content Moderation

**Scope:** comments, articles, user-published books, profiles, book requests.

- **Automated:** profanity/hate/spam classifiers; link/spam detection; plagiarism and duplicate-content detection for books and articles; text-only enforcement on comments.
- **User reports:** report button on every user-generated item with reason categories.
- **Admin console:** review queue, actions (hide, delete, warn, suspend, ban), appeal flow, audit log.
- **Policies:** published Content Guidelines and a DMCA / copyright takedown process (required for user-published books and articles).
- **Publishing review:** user-published books go through review before listing.
- Shadow-limit and rate-limit new accounts.

---

## 13. Non-Functional Requirements

| Category | Target |
| --- | --- |
| **Performance** | Reader opens a book in < 2 s (cached) / < 4 s (cold); API p95 < 300 ms (excluding AI); AI first token < 2 s |
| **Availability** | 99.9% for core API and reading |
| **Scalability** | Horizontal scaling of stateless API; CDN for assets; queues for heavy work |
| **Offline** | Downloaded books readable offline; highlights, notes, progress queued and synced later |
| **Sync & Conflicts** | Last-write-wins with timestamps for progress; for notes/articles use versioning + merge or "conflict copy" |
| **Localisation** | i18n-ready from day one (UI strings externalised), RTL support; start with English, plan for Hindi and others |
| **Device support** | Android 8+, iOS 15+, latest 2 versions of Chrome/Safari/Edge/Firefox |
| **Storage** | Download manager with storage settings and auto-cleanup |
| **Testing** | Unit, integration, e2e (Playwright for web, Detox/Maestro for mobile), reader rendering regression tests, load tests |
| **Observability** | Error tracking, performance traces, product analytics (privacy-respecting) |
| **Backups & DR** | Daily DB backups, point-in-time recovery, tested restore, RPO ≤ 15 min, RTO ≤ 4 h |

---

## 14. Analytics & Metrics

**North Star:** *Weekly active readers (≥ 30 min read time/week).*

| Funnel / Area | Metrics |
| --- | --- |
| Acquisition | Signups, source, activation (first book opened) |
| Store | Search → detail → purchase/rent conversion, wishlist-to-purchase |
| Engagement | Sessions/week, minutes read, books finished, streaks |
| AI | Queries/user, helpfulness rating (👍/👎), cost per active user |
| Audio | Listening minutes, audio vs text split |
| Space | Articles published, reads, follows |
| Studio | Projects started → submitted → published |
| Revenue | ARPU, rental vs purchase mix, subscription churn, refund rate |
| Quality | Crash-free sessions, ANR rate, p95 latency |

Events are tracked with consent; an opt-out is available in Settings.

---

## 15. Release Roadmap

### Phase 0: Foundations (Weeks 1–3)

- Monorepo, CI/CD, design system, auth (email + Google), user profile, base navigation shell (Store / Shelf / Space / Overflow).

### Phase 1: MVP Reading + Store (Weeks 4–12)

- Catalog ingestion, Store, Book Detail, search (title/author/genre), cart + payment gateway (web first), Shelf, EPUB reader (customisation, progress sync, offline), highlights, dictionary, ratings, text-only comments, read-list.
- **Exit criteria:** a user can sign up, buy a book, read it on web and mobile, and keep their highlights.

### Phase 2: AI + Retention (Weeks 13–20)

- Select-and-ask AI, book chat (spoiler-safe), AI story search, recommendations, saved quotes, reading goals, notifications, 2FA, mobile IAP (Play Billing / StoreKit), book requests.

### Phase 3: Rentals + Audio (Weeks 21–28)

- Rental pricing engine, subscription plans, DRM/licence expiry, audiobook generation for the catalog, read-along, audio player.

### Phase 4: Space + Notepad (Weeks 29–36)

- Markdown editor, articles, publishing, follows, article audio, private notepad, promote-to-Space.

### Phase 5: Book Studio (Weeks 37–46)

- Chapter editor, versioning, EPUB export, review workflow, author dashboard, payouts.

### Phase 6: Polish & Scale

- Accessibility audit, performance tuning, localisation, advanced moderation, quote cards, vocabulary builder, social reading features.

> Timelines assume a team of ~6–8 (2 mobile, 1–2 web, 2 backend, 1 designer, 1 QA/PM). Adjust to your actual team.
> 

---

## 16. Risks & Open Questions

### Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| **Content licensing**: getting rights to sell/rent catalog books and generate AI audio/summaries | Critical | Start with public-domain + indie/self-published authors; negotiate publisher deals; separate rights for ebook / audio / AI use |
| **App store payment rules** (30% fee, steering restrictions) | High | Web-first purchase flow, model IAP fees into pricing |
| **AI cost** at scale | High | Quotas, caching, tiered models, premium AI add-on |
| **Piracy / DRM leakage** | High | Encryption, signed URLs, watermarking, takedown process |
| **AI spoilers / hallucinations / copyright regurgitation** | Medium | Position-limited RAG, citations, paraphrase policy, feedback loop |
| **User-published content abuse** (plagiarism, illegal content) | High | Review queue, plagiarism detection, DMCA process |
| **TTS quality for long-form** | Medium | Voice selection, text normalisation, user feedback, human narration upgrades for top titles |
| **Scope size** | High | Strict phase gating; ship MVP before Space and Studio |

### Open Questions (decide before build)

1. **Catalog source:** public domain only, publisher distribution agreements, self-publishing only, or a mix?
2. **Target market and currency:** India-first (UPI, INR, Razorpay) or global (Stripe, multi-currency)?
3. **Pricing:** exact rental rate per 1,000 words, subscription tiers, and author revenue share %.
4. **Images in articles and books:** the comment ban on images is clear; are images allowed in **Space articles** and **Book Studio** (cover and inline illustrations)?
5. **Is the Notepad end-to-end encrypted** (more privacy, harder search/sync) or standard encrypted-at-rest?
6. **AI on user-published books and articles:** automatic or author opt-in?
7. **Audiobook for user-published content:** automatic, or paid add-on to control TTS cost?
8. **Age policy:** minimum age, and a kids' mode?
9. **Comment threading depth** and whether links are allowed.
10. **Offline AI / dictionary** expectations.
11. **Single-codebase framework final choice** (Flutter vs Expo + Next.js).

---

## 17. Appendix

### A. Screen Inventory (v1)

| Area | Screens |
| --- | --- |
| Onboarding | Welcome, Sign up / Log in, Genre picker, Goal setup |
| Store | Home, Search, Search results (4 modes), Genre list, Book detail, Author page, Checkout, Rent picker, Order history, Book request form |
| Shelf | Shelf grid/list, Collections, Book options sheet |
| Reader | Reader, TOC, In-book search, Display settings, Selection toolbar, Dictionary popover, AI panel, Audio player |
| Highlights | Highlights home, By-book view, Export |
| Saved | Quotes list, Quote detail |
| Read-list | Wishlist |
| Goals | Goals dashboard, Create/edit goal |
| Space | Explore, Article view, My Writing, Article editor, Publish settings, Author page |
| Notepad | Notes list, Note editor |
| Book Studio | Projects list, Project overview, Chapter editor, Metadata & cover, Submit for review, Author dashboard |
| Profile & Settings | Profile, Edit profile, Security & 2FA, Devices, Notifications, Subscription & billing, Appearance, Language, Help |

### B. Reader Selection Toolbar (Spec)

```
┌────────────────────────────────────────────────────┐
│  🖍 Highlight   📝 Note   ❝ Save Quote   ✨ Ask AI  │
│  📋 Copy        🔊 Listen        ⋯ More             │
└────────────────────────────────────────────────────┘
Long-press word      → Dictionary popover first, with "Select more" handles
Long-press & drag    → Selection (word → sentence → paragraph) → toolbar
```

### C. Rental Price Example (illustrative, not final)

| Book | Words | 7 days | 14 days | 30 days |
| --- | --- | --- | --- | --- |
| Short novella | 30,000 | ₹39 | ₹62 | ₹98 |
| Average novel | 90,000 | ₹99 | ₹158 | ₹248 |
| Epic fantasy | 250,000 | ₹199 | ₹318 | ₹498 |

*(Assuming a floor price, per-1k-word rate, and cap of 60% of purchase price. Tune with real data.)*

### D. Suggested Repository Layout

```
/apps
  /web          (Next.js)
  /mobile       (Expo / React Native)
  /admin        (moderation & catalog admin)
/packages
  /ui           (shared design tokens/components)
  /api-client   (typed SDK from OpenAPI)
  /core         (shared types, validation, reading-position utils)
  /reader       (EPUB parsing & selection utilities)
/services
  /api          (backend)
  /workers      (TTS, embeddings, EPUB processing)
/infra          (IaC: Terraform, Docker, CI)
/docs           (this spec, ADRs, runbooks)
```

### E. Definition of Done (per feature)

- Acceptance criteria met on **web, Android, iOS**
- Accessibility checks passed (screen reader + contrast)
- Analytics events and error tracking added
- Unit + e2e tests written and passing
- Feature flag in place for staged rollout
- Docs and changelog updated

---

*End of document.*