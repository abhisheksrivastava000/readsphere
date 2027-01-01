# API Reference

## Authentication

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/auth/register` | Register a new user. Body: `{ "email": string, "password": string }`. Returns `{ accessToken, refreshToken, emailVerified: false, message }` and sends a verification email. Unverified accounts cannot start checkout.
| `POST` | `/auth/login` | Log in an existing user. Same body shape as register. Returns `{ accessToken, refreshToken, emailVerified }`, or `{ twoFactorRequired: true, challengeToken }` when two-factor authentication is on.
| `POST` | `/auth/verify-email` | Confirm an email address. Body: `{ "token": string }` from the verification link.
| `POST` | `/auth/verify-email/resend` | Send a new verification link to the signed-in user. Requires a bearer access token.
| `POST` | `/auth/forgot-password` | Body: `{ "email": string }`. Sends a reset link when the account exists and always returns the same message.
| `POST` | `/auth/reset-password` | Body: `{ "token": string, "password": string }`. Sets a new password and revokes all refresh tokens for the account.
| `POST` | `/auth/2fa/setup` | Start two-factor setup for the signed-in user. Returns `{ secret, otpauthUrl }`.
| `POST` | `/auth/2fa/enable` | Body: `{ "code": string }`. Confirms the authenticator code, turns on two-factor authentication, and returns eight one-time `backupCodes`.
| `POST` | `/auth/2fa/disable` | Body: `{ "code": string }`. Turns off two-factor authentication with a current authenticator or backup code.
| `POST` | `/auth/2fa/verify` | Body: `{ "challengeToken": string, "code": string }`. Completes sign-in with a 6-digit code or backup code and returns `{ accessToken, refreshToken, emailVerified }`.
| `GET` | `/auth/google` | Start Google OAuth sign-in. Accepts an optional `returnTo` path and `client=mobile` for the native app, then redirects to Google.
| `GET` | `/auth/google/callback` | Google OAuth callback. Verifies the Google identity, creates or signs in the user, then redirects to the web login page with session tokens in the URL fragment. When the state has `client=mobile`, it redirects to `MOBILE_DEEP_LINK_URL` (default `readsphere://auth/callback`) instead, with tokens in the fragment or `google_error` in the query.
| `POST` | `/auth/refresh` | Exchange a valid refresh token for a new access/refresh pair. Body: `{ "refreshToken": string }`. Returns `{ accessToken, refreshToken }`.

Auth routes are rate limited per IP and account. After five failed password
attempts (default), the account is locked for 15 minutes. Tune with
`AUTH_RATE_LIMIT_PER_15_MIN`, `LOGIN_RATE_LIMIT_PER_15_MIN`,
`LOGIN_LOCKOUT_ATTEMPTS`, and `LOGIN_LOCKOUT_MINUTES`.

## Health

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Returns `{ status, database, uptime, timestamp }`. Returns 503 when the database is unreachable. |

Google sign-in requires `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and
`GOOGLE_CALLBACK_URL` in the API environment. Register the callback URL as an
authorized redirect URI for the Google OAuth client. `WEB_BASE_URL` controls
where the API redirects after web sign-in. `MOBILE_DEEP_LINK_URL` controls the
deep link for native app sign-in and defaults to `readsphere://auth/callback`.

## User

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/me/profile` | Returns the authenticated user's profile (`id`, `email`, `role`, `emailVerified`, `twoFactorEnabled`). Requires `Authorization: Bearer <accessToken>`. |
| `GET` | `/me/library` | List owned books with `hasEbook` and `hasAudio` flags. |
| `GET` | `/me/rentals` | List the user's rentals with `active`, `expiresAt`, `kind` (`EBOOK` or `AUDIO`) and book details. |
| `GET` | `/me/subscription` | Return the user's subscription (or `null`), the available membership plans, and `aiTokenPacks` (extra AI token packs with price and token amount). |
| `GET` | `/me/progress/:bookId` | Return the saved reading position for a book. |
| `PUT` | `/me/progress/:bookId` | Save `{ "position": "page:2", "percent": 40 }` for sample books, or an EPUB CFI for uploaded books. |
| `GET` | `/me/stats` | Reading stats from logged sessions: `{ totals: { minutes, pages, books }, daily (last 30 days), activeDays, streak, week, booksStarted, booksFinished, libraryCount, recentSessions }`. |
| `GET` | `/me/goals` | Get the reading goal. Returns `{ target, unit, period, completed, streak, week }`. |
| `PUT` | `/me/goals` | Set target, unit (`books`, `minutes`, `pages`) and period (`year`, `month`, `day`). Returns the goal with `completed`, `streak`, and `week`. |
| `POST` | `/me/goals/sessions` | Log a reading session. Body `{ "amount"?: number (1-100), "unit"?: "books"\|"minutes"\|"pages" }`. Returns the updated goal. |
| `GET` | `/me/search?q=word` | Search your saved items. Returns `{ query, books, passages, notes }`: owned and actively rented library books, highlights and quotes, and notes that match the query. Blank queries return empty lists. |
| `GET` | `/me/notifications` | List your in-app notifications newest first and an `unreadCount`. Items have `type` (`COMMENT`, `FOLLOW`, `REPORT`, `REFUND`, `PAYOUT`), `title`, `body`, `link`, `readAt` and `createdAt`. |
| `POST` | `/me/notifications/:id/read` | Mark one notification as read. Returns `{ success, unreadCount }`. |
| `POST` | `/me/notifications/read-all` | Mark all your notifications as read. Returns `{ success, updated, unreadCount }`.

New notifications are also sent to saved browser push subscriptions (`WEB_PUSH_*`) and native app push devices (`FCM_SERVICE_ACCOUNT_JSON`). A push failure does not block the notification row.

`streak` is the number of consecutive days with a reading session, counted from today (or from yesterday when today has no session yet). `week` has 7 days from Monday to Sunday: `{ date, label, read, today }`. `completed` sums the logged amounts for the current goal unit and period.
| `GET` | `/books/:id/rental-quote?kind=EBOOK&days=7` | Length-based rental price for an uploaded book. `kind` is `EBOOK` or `AUDIO`; `days` is 7, 14 or 30. |

## Books

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/books/:id` | Publicly retrieve a book by UUID, including public file format metadata and prices. Storage keys are not returned. |
| `GET` | `/books` | Publicly list catalog books with author, genre, formats, and prices. Supports optional pagination query params `skip` and `take` (maximum 100). |
| `GET` | `/books/:id/download` | Download the purchased EPUB. Requires an owned ebook entitlement. PDF downloads stay disabled. |
| `GET` | `/books/:id/read` | Stream the PDF or EPUB for an owned book, an active rental, an active subscription, or an owned audiobook. |

### Example Request (single book)
```bash
curl http://localhost:3000/books/123e4567-e89b-12d3-a456-426614174000
```

### Example Response (single book)
```json
{
  "id": "123e4567-e89b-12d3-a456-426614174000",
  "title": "Sample Book",
  "subtitle": null,
  "description": "A sample e‑book for development testing.",
  "isbn": null,
  "publishedAt": null,
  "createdAt": "2026-11-01T12:00:00.000Z",
  "updatedAt": "2026-11-01T12:00:00.000Z",
  "files": []
}
```

### Example Request (list)
```bash
curl "http://localhost:3000/books?skip=0&take=10"
```

### Example Response (list)
```json
[
  {
    "id": "...",
    "title": "Sample Book",
    "author": "..."
  }
]
```

## Space (Protected)

All `/space` endpoints require a bearer access token. Posts use the `Article` model.
`category` is the post format: `One-liner`, `Two-liner`, `Paragraph`, or `Article`.
Short posts can omit `title`; the API derives one from the text.
Drafts (`status: "DRAFT"`) can be saved with an empty or partial body. Publishing requires text.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/space/articles?scope=all\|mine\|liked\|following` | List posts. Default returns published posts plus the viewer's drafts. |
| `GET` | `/space/articles/:id` | Read one post. |
| `POST` | `/space/articles` | Create a post. Body: `{ "body": string, "title"?: string, "subtitle"?: string, "category"?: string, "status"?: "DRAFT"\|"PUBLISHED" }`. |
| `PATCH` | `/space/articles/:id` | Update an own post. |
| `DELETE` | `/space/articles/:id` | Delete an own post (admins can delete any). |
| `POST` | `/space/media` | Upload a post image, audio or video file as `multipart/form-data` with field `file`. Images: PNG, JPEG, GIF, WebP, or AVIF, max 5 MB. Audio and video: MP3, M4A, OGG, WAV, WebM, MP4, or MOV, max 25 MB. Returns `{ id, url, mimeType, size, createdAt }`; `url` is absolute. |
| `GET` | `/space/media/:id` | Public. Returns the stored media bytes with the validated type. Supports `Range` requests for audio and video seeking. |
| `POST` | `/space/articles/:id/like` | Toggle like. Returns `{ liked, likeCount }`. |
| `GET` | `/space/articles/:id/comments` | List comments. |
| `POST` | `/space/articles/:id/comments` | Add a text-only comment. |
| `DELETE` | `/space/articles/:id/comments/:commentId` | Delete an own comment (admins can delete any). |
| `GET` | `/space/authors` | Suggested writers with post count, follower count, and `following`. |
| `POST` | `/space/authors/:id/follow` | Toggle follow. Returns `{ following, followerCount }`. |
| `GET` | `/space/me/activity` | Own posts, liked posts, comments, followers, and following counts. |

## Whiteboards (Protected)

A whiteboard is a free canvas saved per user. Elements are validated on the server and stored as JSON.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/me/whiteboards` | List your boards and boards shared with you, newest first: `{ id, title, elementCount, shared, isOwner, createdAt, updatedAt }`. |
| `POST` | `/me/whiteboards` | Create a board. Body: `{ "title"?: string, "elements"?: WhiteboardElement[], "appState"?: { "background"?: "#rrggbb", "grid"?: boolean } }`. Returns the full board. |
| `GET` | `/me/whiteboards/:id` | Open one of your boards with `elements`, `appState` and `shareToken`. |
| `PUT` | `/me/whiteboards/:id` | Save the board. Body accepts any of `title`, `elements`, `appState`. A full save replaces `elements`. |
| `DELETE` | `/me/whiteboards/:id` | Delete one of your boards. |
| `GET` | `/me/whiteboards/:id/collaborators` | Owner only. List readers who can edit this board. |
| `POST` | `/me/whiteboards/:id/collaborators` | Owner only. Invite a signed-in reader by `email`. Returns the updated editor list. |
| `DELETE` | `/me/whiteboards/:id/collaborators/:userId` | Owner only. Remove an editor. Returns the updated editor list. |
| `POST` | `/me/whiteboards/:id/share` | Turn on the read-only link and return `{ shareToken, shared: true }`. Calling it again keeps the same token. |
| `DELETE` | `/me/whiteboards/:id/share` | Turn off the read-only link. |
| `GET` | `/whiteboards/shared/:token` | Public. Return the shared board `{ title, elements, appState, updatedAt }` without owner data. |

### Live board editing

Owners and invited editors connect to the WebSocket path `/ws/whiteboards`.
Send `{ "type": "join", "boardId": "...", "token": "<access token>" }` first.
The server replies with `{ "type": "init", "board": ..., "presence": number }` and
sends `presence` messages when readers join or leave. Send
`{ "type": "update", "title"?: string, "elements"?: [], "appState"?: {} }` to
save and copy the change to other editors on the board. Updates use the same
validation rules as `PUT /me/whiteboards/:id`. Only the owner can manage sharing
and editors.

Supported element types: `rect`, `diamond`, `ellipse`, `arrow`, `line`, `draw`, `text`, `image`. A board holds up to 2000 elements and 2 MB of JSON. Each element keeps a known set of fields (`id`, `type`, `x`, `y`, `width`, `height`, `angle`, `strokeColor`, `backgroundColor`, `fillStyle`, `strokeWidth`, `strokeStyle`, `opacity`, `roughness`, `seed`, plus `text`/`fontSize`/`fontFamily` for text, normalized `points` for lines and free draw, and `src`/`name` for images). Unknown fields are removed. Image sources must be files uploaded through `POST /space/media`. Angles are radians and points are in the 0–1 range.

## Book Studio (Protected)

All `/me/studio` endpoints require a bearer access token. Projects store private book drafts.
Submitting sends the project to admin review. An admin approves it with a final USD and INR price;
the API then builds the EPUB, stores it in the book bucket, and creates or updates the catalog book.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/me/studio/projects` | List own writing projects, newest first. |
| `POST` | `/me/studio/projects` | Create or update a draft project. Body: `{ "id"?: string, "title"?: string, "subtitle"?: string, "body"?: string, "authors"?: string[], "genre"?: string, "description"?: string }`. |
| `DELETE` | `/me/studio/projects/:id` | Delete an unpublished project. Published projects stay linked to the store book. |
| `POST` | `/me/studio/projects/:id/submit` | Send the project for admin review. Requires a title, body, author, genre, description, and USD and INR prices. Returns the project with `status: "IN_REVIEW"`. |
| `GET` | `/me/studio/projects/:id/versions` | List saved versions, newest first: `{ id, title, wordCount, reason, createdAt }`. |
| `POST` | `/me/studio/projects/:id/versions` | Save the current draft as a manual version. Returns the version list. |
| `POST` | `/me/studio/projects/:id/versions/:versionId/restore` | Save the current draft as a version, restore the chosen version, and return the updated project. |

Studio responses include `status` (`DRAFT`, `IN_REVIEW`, `PUBLISHED`), `bookId`, `reviewNote`, `submittedAt`, and `reviewedAt`.

## Discovery and AI (Protected)

All `/search`, `/dictionary` and `/ai` endpoints require a bearer access token.
AI and audio requests use per-user usage caps and return `429` when a limit is reached.
`/search/story`, `/ai/ask` and the book chat send route need an active membership and use one AI token per request. Monthly includes 100 AI tokens per period; Yearly includes 1,500. Without an active membership the API returns `402` with a membership message. When the tokens are used up it returns `429` with the message: "You have used all your subscription tokens for this membership period. Extend or renew your membership to use AI again."

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/search/story` | Body `{ "query": string }`. Uses one AI token. Sends the catalog and query to OpenRouter and returns `{ mode, items: [{ bookId, reason }], message? }`. Falls back to local catalog matching when OpenRouter is not configured or fails. |
| `GET` | `/search/recommendations` | Returns up to four `{ mode, items: [{ bookId, reason }] }` recommendations from the reader's library, rentals, reading progress, ratings and genres. Unread readers get catalog picks. |
| `GET` | `/dictionary/:word` | Looks up one English word on the web. Returns `{ word, pronunciation, part, meaning, example, synonyms, source, sources, searchUrl }`. `source` is `google` when `GOOGLE_SEARCH_API_KEY` and `GOOGLE_SEARCH_CX` are set, `web` when `OPENROUTER_API_KEY` is set (OpenRouter web search), `provider` from `DICTIONARY_API_URL`, or `fallback` for the built-in demo words. Results are cached in memory for 24 hours. |
| `GET` | `/ai/usage` | Returns `{ active, plan, limit, used, remaining, periodEnd }` for the signed-in reader. |
| `POST` | `/ai/ask` | Book companion answer for a selected passage. Uses one AI token. Body `{ "context": string (max 6000), "question": string (max 1000) }`. Returns `{ answer }`. Requires `OPENROUTER_API_KEY`. |
| `GET` | `/ai/books/:bookId/chat` | Returns the reader's saved chat for one book and their saved reading progress. Each message has `role`, `body`, `citations` and `createdAt`. |
| `POST` | `/ai/books/:bookId/chat` | Body `{ "message": string (max 2000), "spoilerSafe"?: boolean }`. Uses one AI token. Saves the question and answer, and returns the two new messages. Spoiler-safe mode (default) limits the context to the saved reading position. Citations list the source page, section, saved passage or book details used. Full book text is used only when the reader has access to the book. |
| `DELETE` | `/ai/books/:bookId/chat` | Clear the reader's saved chat for one book. |

Set `AI_RATE_LIMIT_PER_MINUTE`, `AI_DAILY_LIMIT`, `AUDIO_RATE_LIMIT_PER_MINUTE` and
`AUDIO_DAILY_LIMIT` to change the usage limits. Limits are tracked in memory per API
process. Book chat context size can be adjusted with `BOOK_CHAT_CONTEXT_CHARS`.

## Audiobooks (Protected)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/audiobooks/generate` | Sends supplied book text to ElevenLabs and returns an MP3 attachment. Requires JWT auth and an `ELEVENLABS_API_KEY` configured on the API server. Uses the audio per-minute and daily usage limits. |

### Generate an audiobook

The request body requires the source `text` and an ElevenLabs `voiceId`. Text up to 500,000 characters is split into provider-sized requests. The text is sent to ElevenLabs for synthesis; the API key is never sent to the browser.

```bash
curl -X POST http://localhost:3000/audiobooks/generate \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"The book text to narrate.","voiceId":"YOUR_ELEVENLABS_VOICE_ID"}' \
  --output audiobook.mp3
```

---

## Administration (Admin and Super Admin)

All `/admin` endpoints require a bearer access token and an `ADMIN` or `SUPER_ADMIN` role.
Book uploads accept one PDF or EPUB file, up to 50 MB. Files are stored in the configured
S3-compatible bucket; the upload must have the matching file extension and file signature.
Set a unique `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `infra/.env` before running the seed
script to create or rotate the super-admin account.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/admin/stats` | Counts books, users, posts, and comments. |
| `GET` | `/admin/overview` | Admin dashboard totals: users, books, active memberships, active rentals, paid orders, revenue by currency, AI tokens used, open reports, studio books in review and pending payouts. |
| `GET` | `/admin/books` | List catalog books and file formats. |
| `POST` | `/admin/books` | Create a book with multipart fields `title`, `author`, `genre`, `price`, optional `currency` (`USD` or `INR`), optional `audiobookPrice`, optional `subtitle`, `tagline`, `description`, `isbn`, `publishedAt`, and required `file`. Prices are decimal major-unit amounts (for example `9.99`). |
| `DELETE` | `/admin/books/:id` | Remove a book, its file metadata, stored files, and library entries. |
| `GET` | `/admin/users` | List users without password or token data. |
| `PATCH` | `/admin/users/:id/block` | Block an account. Blocked users cannot sign in or use protected API routes. |
| `PATCH` | `/admin/users/:id/unblock` | Restore an account. |
| `GET` | `/admin/posts` | List the latest 100 posts with author and comment count. |
| `DELETE` | `/admin/posts/:id` | Delete a post and its comments. |
| `GET` | `/admin/comments` | List the latest 100 comments with author and post. |
| `DELETE` | `/admin/comments/:id` | Delete a comment. |
| `GET` | `/admin/requests` | List book requests sent by readers, newest first, with reader email and name. |
| `DELETE` | `/admin/requests/:id` | Delete a book request. |
| `GET` | `/admin/studio` | List Studio projects in review and in the store, with author email and name. |
| `POST` | `/admin/studio/:id/approve` | Approve a submitted project and publish it. Optional body `{ "priceCents"?, "priceInrCents"?, "audiobookPriceCents"?, "audiobookPriceInrCents"? }` overrides the author price. USD and INR must be sent as a pair. Approving a project already in the store rebuilds its EPUB and updates the prices. Writes an audit log row. |
| `POST` | `/admin/studio/:id/reject` | Send a submitted project back with a note. Body `{ "note"?: string }`. A new draft returns to `DRAFT`; changes to a published book stay live with the note. Writes an audit log row. |
| `GET` | `/admin/audit-logs` | List the latest 200 admin audit log rows (actor, action, target, IP, time). |
| `GET` | `/admin/orders?status=paid\|refunded\|all` | List orders with buyer, amount and refund state. |
| `POST` | `/admin/orders/:id/refund` | Record a refund with an optional `{ "note" }`. Removes related ebook, audiobook, rental, article or membership access, writes an `order.refund` audit row, and notifies the buyer. |
| `GET` | `/admin/payouts?status=pending\|sent\|all` | List platform-collected writer sales and payout state. |
| `POST` | `/admin/payouts/:id/sent` | Mark a payout as sent with an optional `{ "note" }`. Writes a `payout.sent` audit row and notifies the seller. |
| `GET` | `/admin/reports?status=OPEN\|RESOLVED\|DISMISSED` | List reports for posts, comments, books, whiteboards and chat messages. |
| `PATCH` | `/admin/reports/:id` | Resolve or dismiss a report (`status`: `RESOLVED` or `DISMISSED`, optional `note`). Notifies the reporter. |
| `POST` | `/me/studio/projects/:id/unpublish` | Author route (in Book Studio, not admin) that hides a published book from the store, search and new checkout. Existing buyers and active rentals keep access. |

Post and comment records are persisted in the API database. The current web preview's
community content is stored locally in the browser and is not included in API moderation.

Configure `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, and `MINIO_BUCKET`
for file uploads. Local development uses Silo, a MinIO-compatible S3 object store.
The web storefront loads the public book catalog from `/books`.

## Payments

Payment endpoints require a customer access token, except for provider configuration
and signed webhook endpoints. Checkout creation (`POST /payments/razorpay/orders` and
`POST /payments/stripe/sessions`) also requires a verified email address. Unverified
accounts get `403`. Order amounts and currency are loaded from the database; clients
cannot set the purchase price.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/payments/options?currency=INR` | Publicly reports which configured providers can be offered for the currency. |
| `POST` | `/payments/razorpay/orders` | Create or resume a Razorpay order. Body: `{ "bookId": "<UUID>", "kind": "EBOOK" }`. Optional `kind`: `EBOOK`, `RENT_EBOOK`, `RENT_AUDIO`, `AUDIOBOOK`, `SUBSCRIPTION`, `ARTICLE`, `AI_TOKENS`. Rentals add `days` (7, 14 or 30); subscriptions add `plan` (`MONTHLY` or `YEARLY`) and need no `bookId`. AI token packs add `tokenPack` (`TOKENS_50` or `TOKENS_250`) and need an active membership. A paid token pack adds its AI tokens to the current membership period. |
| `POST` | `/payments/razorpay/verify` | Verify a captured payment signature and provider-side payment details. Body: `{ "orderId", "paymentId", "signature" }`. |
| `POST` | `/payments/razorpay/webhook` | Verify Razorpay `payment.captured` webhooks using `RAZORPAY_WEBHOOK_SECRET`. |
| `POST` | `/payments/stripe/sessions` | Create or resume a Stripe Checkout session. Uses the same body as Razorpay orders. Returns a hosted checkout URL. |
| `GET` | `/payments/stripe/sessions/:sessionId` | Verify an authenticated user's Checkout session and grant the library entitlement only after payment. |
| `POST` | `/payments/stripe/webhook` | Verify Stripe `checkout.session.completed` and `checkout.session.async_payment_succeeded` webhooks. |
| `GET` | `/payments/payout/settings` | Authenticated seller payout status. Shows connected accounts and whether saved credentials exist, without returning secrets. |
| `PUT` | `/payments/payout/credentials/razorpay` | Save seller Razorpay Key ID, Key Secret and Webhook Secret (encrypted). Body: `{ "keyId", "keySecret", "webhookSecret" }`. |
| `PUT` | `/payments/payout/credentials/stripe` | Save seller Stripe publishable key, restricted key (`rk_...`) and webhook signing secret (encrypted). Body: `{ "publishableKey", "restrictedKey", "webhookSecret" }`. Full `sk_...` keys are rejected. |
| `DELETE` | `/payments/payout/:provider` | Disconnect Razorpay or Stripe and remove its saved credentials. |
| `POST` | `/payments/payout/connect/:provider/start` | Start account connection. Returns `{ "url" }` for Razorpay Partner OAuth or Stripe Connect onboarding. |
| `GET` | `/payments/payout/connect/razorpay/callback` | Razorpay OAuth redirect. Verifies state, exchanges the code on the server, and stores the seller account ID. |
| `GET` | `/payments/payout/connect/stripe/return` | Stripe Connect onboarding return. Marks the seller account active after onboarding is submitted. |
| `GET` | `/payments/payout/connect/stripe/refresh` | Creates a fresh Stripe onboarding link when the previous link expires. |

`GET /payments/options` also accepts optional `bookId` or `articleId` to include providers
configured through the seller's own saved credentials. Seller credential secrets are
encrypted with `PAYOUT_ENCRYPTION_KEY` and are never logged or returned. Direct connected
accounts use platform checkout keys and route the seller share; own-credential checkouts
use the seller's gateway keys and send the full sale to the seller.

Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` to enable
Razorpay. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` to enable Stripe. Both
webhook secrets are required so payments can be confirmed even when a buyer leaves
hosted checkout before returning. Stripe UPI is only available for INR and only when
enabled for the Stripe account; card and UPI availability is controlled in each
provider dashboard. Set `WEB_BASE_URL` to the browser-facing customer app URL for
Stripe return/cancel URLs. See the [checkout setup guide](../README.md#configure-card-and-upi-checkout)
for webhook setup instructions.

Only uploaded PDF/EPUB books with a positive USD or INR price are purchasable or
rentable. Rentals last 7, 14 or 30 days and end access automatically at `expiresAt`.
Subscriptions unlock every uploaded ebook and audiobook while `status` is `ACTIVE`
and `periodEnd` is in the future. Audiobook purchase grants audio access and enables
read-aloud in the reader; stored audio files are planned for Phase 4. Sample preview
books are not in the database and cannot be bought or rented.

Apply database changes before starting the API:

```bash
pnpm --filter api exec prisma migrate deploy
```

## Podcasts, reading reminders and chat safety

All routes need a signed-in user unless marked public.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/podcasts` | List podcasts with owner, episode count and `mine` flag. |
| `POST` | `/podcasts` | Create a podcast (`title`, optional `description`). |
| `GET` | `/podcasts/:id` | Podcast details with episodes and stream URLs. |
| `PATCH` | `/podcasts/:id` | Rename or change the description (owner or admin). |
| `DELETE` | `/podcasts/:id` | Delete a podcast, its episodes and stored files (owner or admin). |
| `POST` | `/podcasts/:id/episodes` | Upload an episode as multipart `file` plus `title` and optional `description` (owner or admin, up to 25 MB). |
| `DELETE` | `/podcasts/:id/episodes/:episodeId` | Delete an episode and its stored file (owner or admin). |
| `GET` | `/podcasts/episodes/:episodeId/media` | Public episode stream. Supports `Range` requests for audio and video seeking. |
| `GET` | `/me/reminder` | Read the daily reading reminder setting (`enabled`, `hour`, `utcOffset`, `lastSentAt`) and `expiryReminders` (default `true`). |
| `PUT` | `/me/reminder` | Save `enabled`, local `hour` (0–23), device `utcOffset` in minutes and optional `expiryReminders` to turn membership and rental expiry emails on or off. |
| `POST` | `/me/reminder/test` | Send one test reminder now by email, browser push subscriptions and saved app devices. |
| `GET` | `/me/reminder/push` | Read the browser push public key (`publicKey`, or `null` when push is not configured). |
| `POST` | `/me/reminder/push` | Save a browser push subscription (`endpoint` and `keys.p256dh` / `keys.auth`). |
| `DELETE` | `/me/reminder/push` | Remove a browser push subscription by `endpoint`. |
| `POST` | `/me/reminder/devices` | Save a native app push token (`token`, `platform`: `ios` or `android`). |
| `DELETE` | `/me/reminder/devices` | Remove a native app push token by `token`. |
| `POST` | `/chat/users/:userId/block` | Block a reader in chat. Blocked readers cannot message you. |
| `DELETE` | `/chat/users/:userId/block` | Unblock a reader. |
| `POST` | `/chat/reports` | Report a reader or a direct message (`reportedUserId`, optional `messageId`, `reason`, optional `detail`). Reasons: `spam`, `harassment`, `abuse`, `impersonation`, `other`. |
| `GET` | `/admin/reports?status=OPEN` | Admin list of chat reports with reporter, reported reader and message. |
| `PATCH` | `/admin/reports/:id` | Admin resolve or dismiss a report (`status`: `RESOLVED` or `DISMISSED`, optional `note`). |

Podcast episodes accept MP3, M4A, OGG, WAV, WebM, MP4 and MOV files. The server
checks the file type and signature and stores the file in object storage. Audio files play
inline; video files play with the browser video player. The reminders worker checks
once every `REMINDER_CHECK_INTERVAL_MS` (default 10 minutes) and emails readers who
enabled reminders, verified their email, passed their chosen local hour, have not
logged reading that local day and have not received a reminder that day. When SMTP is
not configured in development, the email text goes to the server log. When
`WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` are set, the same reminder is also
sent to saved browser push subscriptions. Expired subscriptions (404 or 410) are removed.
When `FCM_SERVICE_ACCOUNT_JSON` is set, the reminder is also sent to saved native app
devices through Firebase Cloud Messaging. Dead device tokens (404 or `UNREGISTERED`)
are removed.

The same worker sends one expiry email to each active membership that ends within 3
days (link `/membership`) and one email to each rental that ends within 1 day (link
`/book/:id`). Renewing a membership clears its reminder mark.

## Stories

All routes need a signed-in user unless marked public. A story is active for 24 hours, then it disappears.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/stories` | List active stories from you and the writers you follow. Returns groups with `userId`, `name`, `avatarUrl`, `mine` and `stories`. Each story has `kind` (`TEXT`, `IMAGE`, `AUDIO` or `VIDEO`), `text`, `mediaUrl`, `createdAt` and `expiresAt`. |
| `POST` | `/stories` | Create a story as multipart `text` (up to 500 characters) and optional `file`. Without a file it makes a text story. With a file it makes an image, audio or video story; `text` becomes the caption. |
| `DELETE` | `/stories/:id` | Delete a story and its stored file (owner or admin). |
| `GET` | `/stories/:id/media` | Public story media stream. Supports `Range` requests for audio and video seeking. Expired stories return 404. |

Images accept PNG, JPEG, GIF, WebP and AVIF up to 10 MB. Audio and video accept MP3, M4A, OGG, WAV, WebM, MP4 and MOV up to 25 MB. The server checks the file type and signature. Expired stories are removed from the database and object storage when the story list or composer runs.

## Error handling

All error responses follow the RFC 7807 *problem+json* format, e.g.:
```json
{
  "type": "https://example.com/problems/invalid-credentials",
  "title": "Invalid credentials",
  "status": 401,
  "detail": "The provided email or password is incorrect."
}
```

---

## Future endpoints (TODO)
- `POST /books` – upload a new book (admin only).
- `PUT /books/:id`, `DELETE /books/:id` – manage books.
