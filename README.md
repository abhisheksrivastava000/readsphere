# ReadSphere

ReadSphere is a web-first reading app being built in phases from the Pagewise product specification. The current web preview maps the requested product features into a responsive storefront, reader, writing hub, and overflow navigation. It uses an original sample catalog and browser-local demo data.

## Run the web preview

Requirements: Node.js and pnpm.

```bash
pnpm install
pnpm -C apps/web dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

## Build the iOS and Android apps

The mobile apps use Capacitor to package the responsive React app in native iOS
and Android projects.

Requirements: Node.js 20 or newer, pnpm, and the relevant native toolchain:

- iOS: macOS with Xcode installed and configured.
- Android: Android Studio with the Android SDK installed.

Install dependencies and generate each native project once:

```bash
pnpm install
pnpm --filter web build
pnpm --filter web mobile:add:ios
pnpm --filter web mobile:add:android
```

Open the native projects in Xcode or Android Studio:

```bash
pnpm --filter web mobile:open:ios
pnpm --filter web mobile:open:android
```

After changing the web app, rebuild and copy the updated app into the native
projects with `pnpm --filter web mobile:sync`, then run/build it from Xcode or
Android Studio. Use the `com.readsphere.app` application identifier configured
in [apps/web/capacitor.config.ts](./apps/web/capacitor.config.ts) when setting up
store listings and signing. Store submission still requires developer accounts,
signing/provisioning, store metadata, and final app icons/screenshots.

## Configure local environment

Requirements: Docker Desktop, Node.js 20 or newer, and pnpm. Create the local
environment file from the example:

```bash
cp .env.example infra/.env
```

Edit `infra/.env` and set:

- `ADMIN_EMAIL` to the email address you will use to sign in.
- `ADMIN_PASSWORD` to a unique password of at least 12 characters.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` to unique random values.

The `.env` file is local and git-ignored; do not commit it or share its secrets.
The seed script reads the admin credentials from this file, hashes the password,
and creates or updates the super-admin account when the seed runs.

## Start the admin panel

Run this from the repository root:

```bash
./startup-admin.sh
```

The script uses `infra/.env` and:

1. Checks Docker and verifies the admin email and password are configured.
2. Starts PostgreSQL, Redis, and MinIO containers, then waits for PostgreSQL and MinIO.
3. Applies pending Prisma migrations and generates the Prisma client.
4. Seeds or updates the super-admin account using `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
5. Starts the API and admin UI on your computer. It does not start the customer web app.

Open **http://localhost:5174** and sign in using the email and password from
`infra/.env`. The API runs at **http://localhost:3000**. Keep the terminal open while
using the panel; press **Ctrl+C** to stop the API and admin processes. The script stops
only database, Redis, or MinIO containers it started itself; containers that were
already running are left alone.

Use `./startup-admin.sh` instead of `./startup.sh` when you want the admin panel.
Do not run both scripts at the same time because they each start an API on port 3000.

## Run the local API and customer web app

After configuring `infra/.env`, run:

```bash
./startup.sh
```

This starts PostgreSQL and Redis in Docker, applies migrations, seeds the database,
and starts the API and customer web app on the host. The web app is normally at
**http://localhost:5173**. Press Ctrl+C to stop the processes and containers.

Set `ELEVENLABS_API_KEY` in `infra/.env` to enable the authenticated audiobook-generation API.

The preview includes:

- **Store:** book discovery, title/author/genre search, local story-description matching, curated recommendations, book descriptions, and read-list actions.
- **Book details:** sample reading, ratings, text-only comments, book chat entry, ebook/audio buy and rental choices, and length-based example rental quotes.
- **Reader:** original sample passages, adjustable type size, typeface, line spacing and theme, bookmarks, word lookup, passage selection, and actions for highlights, notes, quotes, and asking the book companion.
- **Shelf and overflow:** local sample shelf, read-list, highlights, saved quotes, goals, dictionary, private Markdown notepad, Book Studio drafts, book requests, membership, profile, settings, sign-in, and 2FA setup preview.
- **Space:** Read, Listen, Chat, and My writing sections; open full articles with local image/audio/video attachments, browser-voice narration, Markdown article composition, and local demo conversations.
- **Responsive navigation:** desktop sidebar and mobile tabs with the requested overflow menu.

### Preview vs. production

This is a product-design prototype, not a production reading/publishing service. Local sample content, comments, ratings, goals, notes, article drafts, and conversations are saved in this browser only. Article media is held in temporary browser object URLs and is not uploaded or persisted. Article narration uses browser speech synthesis when available; the web preview does not call the audiobook-generation API. The dictionary contains a few demo terms. Story search uses local text matching, not an AI model.

Authentication (Google/email), TOTP/backup-code verification, EPUB rendering, cloud sync, AI chat, publisher catalog, moderation, subscriptions, purchases, and payment processing require backend and third-party integrations that are not connected. Audiobook generation is available through the authenticated API endpoint documented in [docs/API.md](./docs/API.md); source text is sent to ElevenLabs. Purchase and rent controls show preview information only; **no payments are taken**. Comments accept text only; article media attachments are separate from comments.

## Checks

```bash
pnpm -C apps/web type-check
pnpm -C apps/web build
```

## Repository status

- `apps/web`: React, TypeScript, and Vite storefront/reader preview.
- `apps/api`: NestJS and Prisma services, including role-protected admin and moderation endpoints.
- `apps/admin`: React admin panel for catalog, accounts, and community moderation.
- `apps/web/ios` and `apps/web/android`: Capacitor native projects for distributing the customer app.
- `packages/`: reserved workspace directories; shared packages are not implemented yet.

The detailed product requirements are reflected in the web experience, while backend catalog and entitlement APIs, production EPUB reading, authentication, payments, and AI services remain future work.
