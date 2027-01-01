# ReadSphere feature integration plan

This plan turns the local prototype into a connected app. It covers every open item from `notes.md` (section 8 and 9). Each phase has a small set of models, API endpoints, web changes and a clear "done" check.

Guiding rules:
- The API is the source of truth for user data. The browser keeps only UI preferences (theme, device settings).
- Reuse the current stack: NestJS + Prisma + PostgreSQL, React + Vite, existing JWT auth and `authenticatedFetch`.
- Each phase ships behind its own endpoints. A page moves from `localStorage` to the API only when its endpoint exists.
- Sample books use string IDs (for example `small-hours`). Do not add foreign keys to `Book` on user-data tables. Use plain `bookId` strings.
- Keep changes small: schema + migration, API module, web wiring, typecheck + build + API tests.

Status: `[x]` done, `[~]` started, `[ ]` open.

---

## Phase 0 — Baseline and foundations

- [x] Fix `apps/api/jest.config.js` syntax error so Jest runs.
- [x] Fix Vite proxy entries for `/me`; add `/ai` and `/audiobooks`.
- [x] Remove unused legacy pages (`pages/LoginPage.tsx`, `BooksPage.tsx`, `BookPage.tsx`, `HomePage.tsx`, `components/NavBar.tsx`, `utils/api.ts`).
- [x] Shared web API helper: `apps/web/src/utils/apiClient.ts` (`authenticatedFetch`, `apiJson`, `responseError`).
- [x] Add rate limits on auth, AI and community endpoints.
- [x] Add `GET /health` endpoint.

Done when: API tests execute, web and API typecheck pass, and all screens call one shared API helper.

---

## Phase 1 — Accounts, reading data and book community

Goal: every personal reading item and every book rating/comment is stored in PostgreSQL and belongs to the signed-in user.

### 1.1 Schema

- [x] `UserProfile.bio`.
- [x] `Passage` — highlights and saved quotes (`kind`, `bookId`, `bookTitle`, `author`, `chapter`, `color`, `text`).
- [x] `Note` — personal notepad and reader notes (`title`, `subtitle`, `body`, `authors`, optional book link).
- [x] `ReadingGoal` + `ReadingSession` — goal target and logged reading sessions.
- [x] `BookRequest` — title and author requested by the user.
- [x] `BookRating` — one 1–5 rating per user per book; aggregate average and count.
- [x] `BookComment` — text-only comments, one author, max 2000 chars.
- [x] `ReadingProgress` — last position and percent per user per book.

### 1.2 API endpoints

Protected with `JwtAuthGuard` unless stated.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/me/profile` | Account + profile (`name`, `bio`, `avatarUrl`). |
| `PATCH` | `/me/profile` | Update display name, bio, avatar URL. |
| `GET` | `/me/passages?kind=HIGHLIGHT\|QUOTE` | List own passages, newest first. |
| `POST` | `/me/passages` | Add a highlight or quote. |
| `DELETE` | `/me/passages/:id` | Remove own passage. |
| `GET` | `/me/notes` | List own notes, newest updated first. |
| `POST` | `/me/notes` | Create a note, or update it when `id` is sent. |
| `DELETE` | `/me/notes/:id` | Remove own note. |
| `GET` | `/me/goals` | Goal + completed count in the current period. |
| `PUT` | `/me/goals` | Set target, unit (`books`, `minutes`, `pages`), period (`year`, `month`, `day`). |
| `POST` | `/me/goals/sessions` | Log a reading session; returns the updated goal. |
| `GET` | `/me/requests` | List own book requests. |
| `POST` | `/me/requests` | Send a book request. |
| `GET` | `/me/progress` | All saved reading positions. |
| `GET` | `/me/progress/:bookId` | Reading position for one book. |
| `PUT` | `/me/progress/:bookId` | Save position and percent. |
| `GET` | `/books/:id/ratings` | Average, count, and own rating. |
| `PUT` | `/books/:id/ratings` | Create or replace own rating. |
| `GET` | `/books/:id/comments` | Comments for a book, newest first, with author name. |
| `POST` | `/books/:id/comments` | Add a text-only comment. |
| `DELETE` | `/books/:id/comments/:commentId` | Remove own comment (admins can remove any). |

Validation rules:
- Comment text is non-empty, max 2000 chars, and rejects `<img>`, `<video>`, `<audio>`, `<iframe>`, Markdown image syntax, and `data:image` (same rule as the UI).
- Ratings are integers 1–5.
- Deleting a user cascades to all owned rows.

### 1.3 Web screens

- [x] Highlights page (`/highlights`) reads and deletes from `/me/passages?kind=HIGHLIGHT`.
- [x] Saved quotes page (`/saved`) reads and deletes from `/me/passages?kind=QUOTE`.
- [x] Notepad (`/notepad`) reads, creates and updates notes through `/me/notes`.
- [x] Goals (`/goals`) loads/saves the goal and logs sessions through `/me/goals`.
- [x] Requests (`/requests`) reads and creates through `/me/requests`.
- [x] Book page rating and comments use `/books/:id/ratings` and `/books/:id/comments`.
- [x] Profile page loads name, email and bio from `/me/profile` and saves with `PATCH`.
- [x] Reader selection actions (sample reader and PDF/EPUB reader) write highlights, quotes and notes to `/me/passages` and `/me/notes` instead of `localStorage`.
- [x] Uploaded book reader saves reading position to `/me/progress/:bookId` and resumes on open (PDF page and EPUB CFI).
- [x] Profile "Posts / Likes / Comments" tabs read server data from `/space/me/activity` (articles, likes and comments).

Done when: two browsers signed in as the same user see the same highlights, quotes, notes, goal, requests, ratings, comments and profile. Old local data stays untouched in `localStorage`.

---

## Phase 2 — Reading progress and commerce

- [x] Resume position for sample reader and EPUB/PDF reader (`GET/PUT /me/progress/:bookId`).
- [x] Model rentals and subscriptions: `Rental` (userId, bookId, startsAt, expiresAt, priceCents), `Subscription` (userId, plan, status, periodEnd).
- [x] Rental price quote API (`GET /books/:id/rental-quote`) based on uploaded file size; the web app no longer calculates rental prices.
- [x] Checkout for rentals, audiobooks and subscriptions using existing Razorpay/Stripe verification (`kind` in order/session body).
- [x] Entitlement check reads library item (`hasEbook`, `hasAudio`), active rental, or active subscription.
- [x] Shelf shows owned, rented and membership books with expiry dates (`/me/library`, `/me/rentals`, `/me/subscription`).
- [x] Reader actions: buy ebook / rent ebook / buy audiobook / rent audiobook on uploaded books.
- [x] Audiobook purchase and delivery: purchase creates audio access, and the web and mobile readers play stored book narration when it is ready. They fall back to the browser voice when stored audio is not available.

Done when: a user can rent a book, see the expiry, read it until it expires, and loses access after expiry.

Notes:
- Migration `20261220103308_commerce_rentals` adds `Rental`, `Subscription`, `LibraryItem.hasEbook/hasAudio` and `PaymentOrder.kind/rentalDays/subscriptionPlan`; `PaymentOrder.bookId` is now optional for subscriptions.
- Sample preview books still cannot be bought or rented. Only uploaded catalog books have checkout.

---

## Phase 3 — Space community

- [x] Models: `Article` (title, subtitle, body Markdown, status draft/published, author), `ArticleLike`, `ArticleComment`, `AuthorFollow`, `ArticleMedia`.
- [x] API: CRUD articles for the owner, publish status, list feed (all/mine/liked/following), like toggle, comments list/create/delete, own activity summary.
- [x] API: follow/unfollow endpoints and suggested writers.
- [x] API: media upload to object storage (not data URLs). `POST /space/media` stores PNG, JPEG, GIF, WebP, or AVIF images up to 5 MB in S3/MinIO (`ArticleMedia`), and `GET /space/media/:id` serves them with the checked type.
- [x] Draft management: Space articles auto-save as drafts, show under My writing, and publish from the editor or draft list.
- [x] Space feed: one-liners, two-liners, paragraphs and articles from the API, with a feature card, mixed feed and writers rail.
- [x] Read tab: articles from the API; post images, audio and video upload to S3/MinIO through `/space/media` and render from the stored URL. Images are up to 5 MB; audio and video are up to 25 MB with file signature checks (shared helper `apps/api/src/storage/media-types.ts`). Small documents in the editor (PDF, ZIP, CSV, text) still use embedded data URLs.
- [x] Home feed tab: latest published articles from followed authors and all readers. (Covered by the Space Read tab: "For you" lists published articles and the "Following" filter lists followed authors.)
- [x] Profile tabs: Posts, Likes, Comments come from articles, likes, article comments and book comments.
- [x] Direct messages: `DirectMessage` model, list conversations, send message, unread count.
- [x] Chat safety: block and unblock readers, report a message or profile, and an admin report queue (`GET /admin/reports`, `PATCH /admin/reports/:id`).
- [x] Chat tab uses the API. Message button on each author opens a chat.

Done when: two accounts can publish, read, like, comment, follow and message each other, and the data survives reload.

---

## Phase 4 — Audio and speech

- [x] Article narration ("Listen") uses stored audio when available, else browser speech.
- [x] `AudioJob` model: bookId or articleId, voice, status (queued/processing/ready/failed), storage key, error.
- [~] Queue worker calls ElevenLabs in chunks and saves MP3 to object storage. (Worker polls `AudioJob`, claims jobs and stores MP3 in S3/MinIO for articles and books. Needs `ELEVENLABS_API_KEY` to generate real audio; storage paths: `audio/articles/<jobId>.mp3` and `audio/books/<jobId>.mp3`.)
- [x] Player: play/pause, seek, speed, ±15s skip, chapter skip, resume position. (Works for stored article audio. The web and mobile book readers use the shared audio player with play/pause, seek, ±15s skip, previous/next chapter, speed and resume position.)
- [x] Access control: article audio only for the owner or signed-in readers of a published post. Book audio needs audiobook ownership, an active AUDIO rental, an active subscription, or a free book.
- [x] Podcast and video podcast feeds: `Podcast` and `PodcastEpisode` models, object-storage uploads (25 MB limit), public range streaming, list and play pages at `/podcasts`.

Done when: generated audio is stored once, reused on play, and only served to allowed users.

Notes:
- Migration `20261223000000_audio_jobs` adds `AudioJob`.
- New API module `apps/api/src/narration`: `GET /narration/articles/:id`, `POST /narration/articles/:id`, `GET /narration/articles/:id/audio`.
- When `ELEVENLABS_API_KEY` is empty, `POST /narration/articles/:id` returns 503 and the web app falls back to browser speech.
- Narration position and playback speed are stored in `localStorage` (device preference).
- Migration `20261229120000_podcasts_reminders_chat_safety` adds `Podcast`, `PodcastEpisode`, `UserBlock`, `UserReport` and the `UserProfile` reminder fields.
- New API modules: `apps/api/src/podcast` (`/podcasts`, `/podcasts/:id/episodes`, public `/podcasts/episodes/:id/media`) and `apps/api/src/reminders` (`/me/reminder`, `/me/reminder/test`). Chat safety routes live in `apps/api/src/chat`.
- Reading reminders use the existing SMTP settings and `REMINDER_CHECK_INTERVAL_MS` (default 10 minutes). When SMTP is not configured in development, the email text goes to the server log.
- Web: Podcasts page and sidebar link; Block and Report controls in the Space chat thread; reminder switch, hour choice and test email button in Settings.
- Book narration routes: `GET /narration/books/:id`, `POST /narration/books/:id` and `GET /narration/books/:id/audio`. The worker extracts book text with `BookTextService`, calls ElevenLabs once per chapter, joins the MP3 parts, and saves `audio/books/<jobId>.mp3`. Chapter start times are stored in `AudioJob.chapters` (migration `20261231210000_audio_chapters`) and returned as `chapters` in the book narration status.
- Tests: `apps/api/src/narration/narration.service.spec.ts` covers book audio access, audio delivery and book job generation.

---

## Phase 5 — Discovery and AI

- [x] AI story search: `POST /search/story` sends the query to OpenRouter, returns catalog book IDs with short reasons. Keep current local search as fallback.
- [x] Recommendations: server endpoint using recent shelf books, ratings and genre; replace the local row.
- [x] Dictionary: web lookup when you select a word in a book or search in the Dictionary page. Uses Google Programmable Search (`GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_CX`), then OpenRouter web search (`OPENROUTER_API_KEY`), then `DICTIONARY_API_URL`, with a small cache, source links, a "Search on Google" link and demo words only as a last fallback. The reader shows the definition card inline.
- [x] Book chat: persist chat history per user and book, enforce spoiler-safe context up to the saved reading position, show citations.
- [x] Rate limits and usage caps on `/ai/*` and `/audiobooks/*`; require a valid user.

Done when: each AI feature has a server endpoint, limits, and clear errors when the provider is unavailable.

Notes:
- Migration `20261230000000_discovery_ai_book_chat` adds `BookChatMessage`.
- `apps/api/src/discovery`: story search, recommendations, dictionary lookup and controllers.
- `apps/api/src/ai`: `BookTextService` extracts PDF/EPUB text; `BookChatService` saves history and limits spoiler-safe context to the reader's saved position. Full text is used only when the reader has book access.
- `apps/api/src/usage`: in-memory per-user rate and daily caps for AI and audio calls. Configure with `AI_RATE_LIMIT_PER_MINUTE`, `AI_DAILY_LIMIT`, `AUDIO_RATE_LIMIT_PER_MINUTE` and `AUDIO_DAILY_LIMIT`. Use a shared store before running multiple API instances.
- Dictionary uses `DICTIONARY_API_URL` (free Dictionary API by default), caches results for 24 hours, and falls back to the demo words.
- Web: Store recommendations, AI story search results with reasons, dictionary lookup and persisted book chat with citations.
- AI story search and book chat need `OPENROUTER_API_KEY`. Without it, story search uses local catalog matching and book chat returns a clear configuration error; recommendations and dictionary lookup still work.

---

## Phase 6 — Book Studio and publishing

- [x] Models: `StudioProject` (owner, title, subtitle, authors, body Markdown, genre, description, draft/published, `bookId`) and `StudioProjectVersion`.
- [x] Version history: autosave checkpoints (one per 10-minute window), manual versions, publish and restore checkpoints, list and restore endpoints, and a History dialog in Book Studio.
- [x] API: CRUD drafts and autosave; Markdown export stays in the web editor.
- [x] Publish flow: owner submits a draft for admin review; an admin sets the final USD and INR price and publishes it. The API builds the EPUB, stores it, and creates or updates a catalog `Book`. A rejection returns a note to the author.
- [x] Admin Studio review: `GET /admin/studio`, `POST /admin/studio/:id/approve`, `POST /admin/studio/:id/reject`, with an admin panel section for prices, approve and request changes. Approving a book already in the store rebuilds it with the new prices.
- [x] Reader goals: day streak and week strip from `ReadingSession` data; goal progress sums logged amounts for books, pages, or minutes. The Goals page asks how many books, pages, or minutes you read.
- [x] Reading reminders: a daily nudge by email, browser push and native app push from the API worker when a reader has not logged reading that local day. Settings stores the switch, local hour and time zone offset per account, enables browser push and sends a test reminder. The native app asks for notification permission, saves its device token and turns notifications off on sign out.

Done when: a writer can draft, submit, and track a book, and an admin can publish it to the Store.

Notes:
- Migration `20261231180000_push_reminders` adds `PushSubscription`.
- Migration `20261231220000_native_push_devices` adds `PushDevice` for native app tokens.
- New routes: `GET /me/reminder/push`, `POST /me/reminder/push` and `DELETE /me/reminder/push`. Set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and optional `WEB_PUSH_SUBJECT` to enable browser push. `POST /me/reminder/test` sends both the test email and a push notification when subscriptions exist.
- Native app push routes: `POST /me/reminder/devices` and `DELETE /me/reminder/devices`. The mobile app uses `@capacitor/push-notifications` with the Android `POST_NOTIFICATIONS` permission, the iOS `AppDelegate` token hooks and foreground display options. The API sends through Firebase Cloud Messaging when `FCM_SERVICE_ACCOUNT_JSON` is set. Full setup and device test steps are in `docs/FIREBASE_PUSH.md`. The Firebase project, `google-services.json`, APNs key and real device tests are still open.
- Web: `apps/web/public/push-sw.js` shows notifications and opens `/goals` on click. Settings shows "Enable browser push" when the browser and server support it.
- Tests: `apps/api/src/reminders/reminders.service.spec.ts` covers push subscription storage and delivery.

---

## Phase 7 — Account security and hardening

- [x] Email verification on register; block unverified accounts from paid actions until verified.
- [x] Password reset by email token (SMTP is already configured).
- [x] Two-factor authentication: TOTP secret, verify code, backup codes, sign-in challenge step.
- [x] Rate limiting and lockout on login, register, reset.
- [x] Health endpoint, structured logs, audit log for admin actions.
- [x] Delete unused legacy web files; old localStorage token code is gone. Theme, reader display and narration settings stay as device preferences; read-list and bookmark still use local cache.
- [x] Integration tests for auth, entitlements, community ownership rules and payment webhooks.

Done when: accounts have verified email, reset, and 2FA; protected routes reject wrong owners; CI runs API and web checks.

Notes:
- Migration `20261231000000_account_security` adds user verification and 2FA fields, `EmailToken` and `AuditLog`. Existing password accounts are marked verified.
- New routes: `POST /auth/verify-email`, `POST /auth/verify-email/resend`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/2fa/setup`, `POST /auth/2fa/enable`, `POST /auth/2fa/disable`, `POST /auth/2fa/verify`, and `GET /health`.
- `POST /auth/login` returns `{ twoFactorRequired, challengeToken }` when 2FA is on. Verify with `/auth/2fa/verify` to get tokens.
- Checkout routes (`POST /payments/razorpay/orders`, `POST /payments/stripe/sessions`) reject unverified accounts with 403.
- Email uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`. In development, if SMTP is down the mail text is written to the server log.
- Rate limits: `AUTH_RATE_LIMIT_PER_15_MIN` (default 10), `LOGIN_RATE_LIMIT_PER_15_MIN` (default 15), lockout after `LOGIN_LOCKOUT_ATTEMPTS` (default 5) for `LOGIN_LOCKOUT_MINUTES` (default 15). In-memory per API process.
- Admin actions write to `AuditLog`; view them with `GET /admin/audit-logs`.
- HTTP logs are JSON lines with `requestId`, path, status and duration. No bodies or tokens are logged.
- Tests: `auth.integration.spec.ts`, `totp.spec.ts`, `payments.integration.spec.ts`, `payments.webhook.spec.ts`, `space-ownership.spec.ts`.
- Self-serve account deletion: `DELETE /auth/account` needs the typed account email, the current password when the account has one, and a 2FA or backup code when 2FA is on. Admins and writers with books published in the Store cannot self-delete. The route removes account rows and stored article media, story, podcast episode and article-audio files. `GET /me/profile` now returns `hasPassword`. Settings has a Delete account card in web and mobile.
- Writer earnings (`GET /space/me/earnings`) now includes paid post sales and paid book, audiobook and rental sales for the seller, with the latest five shown in the Space earnings card.
- Admin profile deletion (`DELETE /admin/users/:id`) now refuses accounts with books published in the Store and removes the same stored media, story, podcast episode and article-audio files as self deletion. Tests: `auth.integration.spec.ts` covers self deletion; `admin.service.spec.ts` covers admin deletion; `space.service.spec.ts` covers writer earnings.
- Self-serve data export: `GET /me/export` returns the signed-in user's profile, reading data, writing, messages, purchases and devices as JSON without passwords, two-factor secrets, payout keys or push tokens. Settings has an Export data card on web (`Download my data`). Tests: `library.service.spec.ts` covers export content and secret removal.

---

## Phase 8 — Mobile and launch

- [x] Google and email sign-in in the Capacitor app: Google opens in the system browser and returns through the `readsphere://auth/callback` deep link. Email/password and 2FA work in the mobile login screen.
- [~] Test Google and email sign-in on iOS and Android devices. The deep link scheme is registered in both native projects, but this machine has no Xcode and no Android SDK.
- [x] Mobile checkout policy: web-only purchase. The app has no checkout, shows a web-only note on books and locked articles, and can open the web book page when `VITE_WEB_URL` is set.
- [~] Run `pnpm -C apps/web build` and `cap sync` (done). Device smoke test on iOS and Android is open.
- [x] Production secrets, backups, monitoring, support/refund/moderation procedures: see `docs/LAUNCH.md`, `scripts/backup.sh`.
- [~] Staging smoke test: read-only checks are scripted in `scripts/smoke.sh`; the full purchase-to-read run needs staging provider test keys and a manual test payment.

Done when: the same build passes web, iOS and Android checks and all launch gates are met.

Notes:
- API: `GET /auth/google?client=mobile` stores the client in the signed OAuth state. The callback redirects to `MOBILE_DEEP_LINK_URL` (default `readsphere://auth/callback`) with tokens in the fragment, or `?google_error=...` on failure. Web sign-in is unchanged.
- Web: mobile app uses `@capacitor/app` (deep-link listener) and `@capacitor/browser` (system browser). Native scheme `readsphere` is registered in `Info.plist` and `AndroidManifest.xml`.
- Env: `MOBILE_DEEP_LINK_URL`; optional web build `VITE_WEB_URL` for the web purchase link. Native builds need an absolute `VITE_API_URL`.
- Tests: `auth.integration.spec.ts` covers mobile OAuth state, deep-link token return and deep-link error return.
- `scripts/smoke.sh` checks health, catalog, payment options, profile, library, rentals, subscription and an owned book read. `scripts/backup.sh` backs up PostgreSQL and optionally the object-storage volume.
- Web legal pages: `/support`, `/privacy` and `/terms` are public pages in `apps/web/src/pages/LegalPages.tsx`, linked from the login screen and Settings. The support email comes from `VITE_SUPPORT_EMAIL` (default `support@readsphere.app`). Draft app store listing text and privacy labels are in `docs/STORE.md`. A real support inbox, legal review, store assets and store accounts are still open.
- Still open before launch: device smoke tests, provider test purchase run, production env and HTTPS, backup restore test, uptime alerts, support/privacy/terms pages, store metadata.

---

## Phase 9 — Whiteboards

- [x] Model `Whiteboard` (owner, title, elements JSON, canvas settings, element count, share token) with migration `20261227224233_whiteboards`.
- [x] API: owner list, create, read, update and delete, plus share and unshare; public read-only `GET /whiteboards/shared/:token`. The server validates element types, colors, points, text and image sources.
- [x] Web: Whiteboards gallery (`/whiteboards`), editor (`/whiteboard/:id`) and read-only shared page (`/board/shared/:token`).
- [x] Editor tools: hand, select, rectangle, diamond, ellipse, arrow, line, free draw, text, image and eraser; move, multi-select, resize, rotate, layers, duplicate and delete.
- [x] Creative controls: stroke and background colors, fill styles (solid, hachure, cross-hatch), stroke width and style, hand-drawn sloppiness, opacity, text sizes and fonts, canvas backgrounds, grid, pan and zoom.
- [x] Save and share: auto-save with manual save and retry, undo and redo, export PNG, read-only share link that can be turned off, image upload and paste, keyboard shortcuts and help dialog.
- [x] Personal notepad (`/notepad`) shows notes and whiteboard scribbles together, newest first. "Add new scribble" creates a board and opens the whiteboard editor; "Add new note" opens the note editor.
- [x] Scribble cards show a live preview, element count and update time. Opening a scribble from the notepad returns there with the back arrow. Boards from the Whiteboards gallery also appear in the notepad.
- [x] Real-time collaboration: owners invite signed-in readers by email. Invited editors see the board in their list and edit together over WebSocket with a live presence count. Read-only link sharing stays for viewers. The web editor and native mobile editor both join the live board, and editors cannot manage sharing.
- [x] Tests: `apps/api/src/whiteboard/whiteboard.service.spec.ts` covers ownership, validation, sharing and read-only delivery.

Done when: a signed-in user can draw on a saved board, reopen it later, share a read-only link, and export the result as an image.

Notes:
- Migration `20261227224233_whiteboards` adds `Whiteboard`; board images upload through the existing `POST /space/media`.
- Web: `apps/web/src/whiteboard/engine.ts` draws and edits the canvas; `apps/web/src/pages/WhiteboardPage.tsx` has the gallery, editor and shared page; styles live in `apps/web/src/whiteboard.css`.
- Boards save to `PUT /me/whiteboards/:id` after 900 ms without a change, and on page leave.
- Personal notepad reads `/me/notes` and `/me/whiteboards`, so every saved board appears there as a scribble.
- Migration `20261231200000_whiteboard_collaboration` adds `WhiteboardCollaborator`.
- Live editing uses WebSocket path `/ws/whiteboards` (`apps/api/src/whiteboard/whiteboard.gateway.ts`) and Vite proxies `/ws` to the API. The server checks the access token on join and validates each update before saving and broadcasting it.
- Owner routes: `GET/POST /me/whiteboards/:id/collaborators` and `DELETE /me/whiteboards/:id/collaborators/:userId`.
- Web: Share menu has an "Edit together" invite form and editor list. The board header shows a Live pill and the number of editors. The mobile editor uses the same WebSocket, shows the Live pill, and hides Share and Delete for invited editors.
- Tests: `whiteboard.service.spec.ts` covers collaborator access, invites and shared board lists.

---

## Immediate next work (this change)

Phase 0 + Phase 1 items marked done above:
- Prisma models and migration `library_data`.
- New API module `apps/api/src/library` with `/me/*` and `/books/:id/*` endpoints.
- Web pages wired: highlights, quotes, notepad, goals, requests, book ratings/comments, profile.
- Shared `apiClient.ts`.

After that: finish Phase 1 reader writes and reading progress, then start Phase 3 articles.

---

## Phase 10 — Follow-up ideas (ranked by value)

Each item is a candidate feature. Pick one at a time and write its own done check before starting.

1. [x] **Free preview for uploaded books.** Show the first chapter or a short sample with `BookTextService` before purchase or rental. Raises trust and paid sales. (`GET /books/:id/preview` returns up to 4,000 characters from the first chapter or first two PDF pages; the web book page and mobile book sheet show a Read free preview panel.)
2. [x] **Payout status and payout history.** Add a payout ledger for platform-collected sales and an admin action to mark a payout as sent, so writers can see payout state. (`GET /space/me/earnings` now returns payout totals and history with status PENDING, SENT, DIRECT or SELLER_KEYS. Space earnings shows payout status and history. Admin endpoints: `GET /admin/payouts?status=pending|sent|all` lists platform-collected writer sales, and `POST /admin/payouts/:id/sent` with optional `{ note }` marks one as sent and writes an audit event. New PaymentOrder columns: payoutStatus, payoutMarkedAt, payoutMarkedBy, payoutNote. Admin web page at `/admin/payouts` shows Pending, Sent and All tabs, an optional payment note field and a Mark as sent button; admins also get an Admin payouts link in the More and account menus.)
3. [x] **Report button for more content.** Add report controls to posts, comments, books and whiteboards, and show them in the admin report queue. Covers store moderation rules. (`POST /reports` accepts targetType ARTICLE, COMMENT, BOOK or WHITEBOARD with reason and optional detail; it stores target title and owner on UserReport, blocks self-reports and duplicate open reports. Admin `GET /admin/reports` returns the new target fields. Web Report buttons open a reason/detail dialog on Space posts, Space comments, book comments, book detail pages and shared whiteboard pages. Admin web page at `/admin/reports` shows the report queue with Open, Resolved, Dismissed and All tabs, target details, optional note and Resolve/Dismiss buttons; admins get an Admin reports link in the More and account menus. UserReport now has targetType, targetId, targetTitle and nullable reportedUserId. Tests: reports.service.spec.ts.)
4. [x] **Membership and rental expiry reminders.** Send an email before expiry with an extend link. Keeps readers and brings repeat sales. (`Rental.expiryReminderSentAt` and `Subscription.expiryReminderSentAt` record when the email was sent. `RemindersService.runDueExpiryReminders` runs on the existing reminder timer and emails active memberships that end within 3 days with a `/membership` extend link, and rentals that end within 1 day with a `/book/:id` link. Each membership period or rental gets one email. Renewing a membership clears the marker. Readers can turn expiry reminder emails off in Settings (web and mobile) with `UserProfile.expiryReminderEnabled`. Tests: reminders.service.spec.ts.)
5. [x] **Sync read-list, wishlist and bookmarks.** Move these from local storage to API rows so the library matches across web and mobile. Update the privacy and support text after. (`BookListEntry` rows store SHELF, WISHLIST and BOOKMARK per account. `GET /me/book-lists` returns `{ shelf, wishlist, bookmark }` arrays; `POST /me/book-lists` with `{ kind, bookId }` adds one; `DELETE /me/book-lists/:kind/:bookId` removes one. Web and mobile load these lists from the API, save changes through it, and migrate old local list and bookmark keys once. Web reader and mobile reader share bookmark state. Account export includes bookLists, and privacy/support text now says these lists sync.)
6. [x] **Refund tooling in the admin panel.** Record refunds, remove related access and show order refund state. Cuts support errors and keeps payment records clear. (PaymentOrder now has refundStatus, refundedAt, refundedBy and refundNote. Admin endpoints: `GET /admin/orders?status=paid|refunded|all` lists orders with buyer and refund state, and `POST /admin/orders/:id/refund` records a refund with an optional note, writes an `order.refund` audit event and removes related access: owned ebook or audiobook flag, rental, article purchase or membership. Refunded orders are left out of writer earnings and platform payouts. Admin web page at `/admin/refunds` has Paid orders, Refunded and All tabs, a note field and a Record refund button; admins get an Admin refunds link in the More and account menus. Tests: admin.service.spec.ts.)
7. [x] **Book Studio updates and unpublish requests.** Let authors send a published book through review again, and request removal without email. Today only support can change a published book. (`Book.isPublished` hides unpublished books from the store catalog, search and new checkout or rental. `StudioProject.unpublishedAt` records author unpublishing. Authors use `POST /me/studio/projects/:id/unpublish` from the Book Studio page with a confirmation that buyers keep access; `POST /me/studio/projects/:id/submit` already sends published books back to review. Admin approval sets `Book.isPublished` true and clears `unpublishedAt`. `GetPurchasedFile` still serves library buyers and active rentals when a book is unpublished, but not membership-only or free access. Web shelf and reader merge owned books from `/me/library`. Tests: studio-review.spec.ts, books.service.spec.ts.)
8. [x] **In-app notification centre.** Show comments, follows, report results, refunds and payouts in a simple in-app list. Raises return visits without more email. (`Notification` rows store type COMMENT, FOLLOW, REPORT, REFUND or PAYOUT with title, body, link, readAt and createdAt. New API module `apps/api/src/notifications` with `GET /me/notifications` (items and unreadCount), `POST /me/notifications/:id/read` and `POST /me/notifications/read-all`. Triggers: article and book comments notify the author, a new follow notifies the followed author, admin report resolve/dismiss notifies the reporter, a refund notifies the buyer, and marking a payout sent notifies the seller. Web page `/notifications` lists items with an unread mark, Mark all as read, and opening an item marks it read; the side nav shows an unread count. The mobile app has a Notifications screen in the header bell and More list, with an unread dot. New notifications also go to saved browser push subscriptions and native app devices when push is configured (`PushNotificationsService`), without blocking the notification row. Tests: notifications.service.spec.ts.)
9. [x] **Full-text search for notes, highlights and library.** Search saved passages and notes inside the reader, next to the existing store and story search. (`GET /me/search?q=` returns matching owned and actively rented library books, saved passages (highlights and quotes) and notes for the signed-in user, up to 25 passages and notes each. Web search page has a My library tab with books, highlights and quotes, and notes sections. Both web readers have a Search my notes and highlights button that opens a search panel. The mobile Search tab also shows matching books in your library, highlights and quotes, and notes with taps opening the reader or note. The mobile reader has the same saved-item search button and sheet. Tests: library.service.spec.ts.)
10. [x] **Paid AI with membership tokens.** AI features need an active paid membership and use tokens from the member's plan; stop with a clear message when the tokens run out. (`Subscription.aiTokensUsed` counts AI requests in the current period. `POST /search/story`, `POST /ai/ask` and `POST /ai/books/:id/chat` call `UsageService.consumeAiTokens`: no active membership returns `402` with a membership message; Monthly includes 100 AI tokens per period and Yearly 1,500; one AI request uses one token; when the limit is reached the API returns `429` with "You have used all your subscription tokens for this membership period. Extend or renew your membership to use AI again." Renewing or extending a membership resets the count. `GET /ai/usage` returns the reader's quota. Web story search shows a locked state with a membership link, and web/mobile membership cards list the AI tokens. Web book chat and story search show AI tokens left from `GET /ai/usage`, and book chat disables Ask when tokens run out; membership pages on web and mobile show tokens used and left. Tests: usage.service.spec.ts.)
11. [x] **AI token top-up packs.** Members can buy extra AI tokens when plan tokens run out. (`PaymentOrder.tokenPack` stores `TOKENS_50` (50 tokens, $2.99 / ₹149) or `TOKENS_250` (250 tokens, $9.99 / ₹499); `Subscription.aiTokensBonus` adds bought tokens to the current period limit; `GET /me/subscription` returns `aiTokenPacks`; the API blocks pack checkout without an active membership; paying adds tokens through Razorpay or Stripe; renewing a membership resets the bonus and used count; the web membership page has an Extra AI tokens section; migration `20270101090000_ai_token_packs`; tests in usage.service.spec.ts.)
12. [x] **Reading stats page.** Show reading time, pages, books, streaks and the last 30 days from logged sessions. (`GET /me/stats` returns totals, 30-day daily values, active days, streak, week, books started and finished, library count and recent sessions. Web page `/stats` is in the account menu; mobile has a Reading stats entry in More. `buildReadingStats` lives in `goal-progress.ts`; tests in goal-progress.spec.ts. Vite dev proxy now lets direct `/membership` and `/admin` page loads reach the web app instead of the API.)
13. [x] **Admin dashboard.** One admin page with sales, memberships, AI token use and open queues. (`GET /admin/overview` returns user, book, active membership and rental counts, paid orders, revenue by currency, AI tokens used, open reports, studio books in review and pending payouts. Web page `/admin` has summary cards and links to reports, payouts and refunds; admins get an Admin dashboard link in the account menu, and the mobile More list has an Admin dashboard entry for admins.)
14. [x] **Offline downloads for mobile.** Save a book to the device and read it without a connection. (`apps/web/src/mobile/offlineBooks.ts` stores the book file in IndexedDB on the device. The mobile reader loads the cached copy first when it exists, so the book opens without a network call; otherwise it downloads from `/books/:id/read` as before. The reader toolbar has a Save offline / Remove offline button. Notes, highlights, AI chat and dictionary still need a connection. Reading progress made while offline is kept on the device and uploaded when the reader opens online or the connection returns. The mobile shelf keeps a local copy of your shelf and marks books with an offline copy. Web and native code share the same storage layer; a real device airplane-mode test is still open.)
15. [~] **Launch blockers outside code.** Legal details, real support inbox, store accounts, assets, real phone tests and a staging test purchase. Track these in `docs/LAUNCH.md` and close them before release. (Repo work is done: `docs/LAUNCH.md` and `docs/API.md` list the current features, admin refund, payout, report and studio tools, and expiry reminders; `scripts/smoke.sh` now also checks `/me/notifications` and `/me/search`; CI runs the API and web checks. Still open and only the owner can close: production env and HTTPS, backup schedule and restore test, uptime and log alerts, real support inbox, operator legal details and legal review, store accounts and assets, real iOS and Android device tests, staging test purchase, and moderator training. See `docs/LAUNCH.md` section 9.)
