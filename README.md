# ReadSphere

ReadSphere is a web-first reading app being built in phases from the Pagewise product specification. The current web preview maps the requested product features into a responsive storefront, reader, writing hub, and overflow navigation. It uses an original sample catalog and browser-local demo data.

## Run the web preview

Requirements: Node.js and pnpm.

```bash
pnpm install
pnpm -C apps/web dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

## Run the local API and web app

Requires Docker Desktop, Node.js 20 or newer, pnpm, and a local `infra/.env` file. Run:

```bash
./startup.sh
```

The script starts PostgreSQL and Redis in Docker, applies the Prisma migration, seeds the development database, and starts the API and web app on the host. Press Ctrl+C to stop the processes and containers.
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
- `apps/api`: NestJS and Prisma scaffold; not yet connected to the preview.
- `apps/admin`: Vite scaffold; admin workflows are not implemented.
- `packages/`: reserved workspace directories; shared packages are not implemented yet.
- Mobile clients are not present in this checkout.

The detailed product requirements are reflected in the web experience, while backend catalog and entitlement APIs, production EPUB reading, authentication, payments, AI services, and mobile clients remain future work.
