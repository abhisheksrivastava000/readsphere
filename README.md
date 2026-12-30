# ReadSphere

ReadSphere is a web-first reading app being built in phases from the Pagewise product specification. The current web preview maps the requested product features into a responsive storefront, reader, writing hub, and overflow navigation. It uses an original sample catalog and browser-local demo data.

## Run the web preview

Requirements: Node.js and pnpm.

```bash
pnpm install
pnpm -C apps/web dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).
This starts only the web app. Its API-backed requests are proxied to
`http://localhost:3000`; start the local API as well (for example with
`./startup.sh`) to avoid Vite `ECONNREFUSED` proxy errors.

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
Android Studio. Set `VITE_API_URL` to your API origin when you build the native
app (for example `VITE_API_URL=https://api.example.com pnpm --filter web mobile:sync`),
so the bundled app calls that API. To preview the mobile shell in a browser, open
`http://localhost:5173/?shell=mobile` at a phone-sized viewport. Use the `com.readsphere.app` application identifier configured
in [apps/web/capacitor.config.ts](./apps/web/capacitor.config.ts) when setting up
store listings and signing. Store submission still requires developer accounts,
signing/provisioning, store metadata, and final app icons/screenshots.

Google sign-in in the native app opens the system browser and returns through the
`readsphere://auth/callback` deep link. The scheme is registered in the iOS and
Android projects. Set `MOBILE_DEEP_LINK_URL=readsphere://auth/callback` on the API
and keep the Google redirect URI as the API callback. The app sells nothing
in-app: buying and renting happen on the web, and the app shows a web-only note on
books and locked articles. See [docs/LAUNCH.md](./docs/LAUNCH.md) for the mobile
sign-in flow, purchase policy, device test checklist, launch settings, backups,
monitoring, support procedures and the staging smoke test.

### Run on an iPhone

1. Install Xcode from the App Store and open it once. Select it with
   `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` and follow
   the prompt to install the iOS platform.
2. In Xcode, open **Settings → Accounts** and add your Apple ID. A free Personal
   Team can install on your own iPhone for 7 days. A paid Apple Developer account
   is needed for TestFlight and the App Store.
3. Connect the iPhone with a USB cable, unlock it, and tap **Trust**. Turn on
   **Developer Mode** in iPhone **Settings → Privacy & Security → Developer Mode**,
   then restart the phone.
4. Start the local API on the Mac. The iPhone must be on the same Wi-Fi network.
   Find the Mac address with `ipconfig getifaddr en0` (for example
   `192.168.1.7`).
5. Put the API URL in `apps/web/.env.production.local` (this file is not committed):

   ```dotenv
   VITE_API_URL=http://192.168.1.7:3000
   ```

   `App/Info.plist` allows local HTTP only for the IP address in
   `NSExceptionDomains`. Update that entry if your Mac address changes. Use an
   HTTPS API URL and remove this exception for release builds.
6. Build and sync the web app into the iOS project, then open it in Xcode:

   ```bash
   pnpm --filter web mobile:sync
   pnpm --filter web mobile:open:ios
   ```
7. In Xcode, select the **App** target, open **Signing & Capabilities**, enable
   **Automatically manage signing**, and choose your Team. Change the bundle
   identifier (`com.readsphere.app`) if Xcode reports that it is already in use.
8. Choose your iPhone as the run destination and press **Run** (⌘R). Allow local
   network access when the phone asks. If the phone blocks the app, trust your
   developer certificate in **Settings → General → VPN & Device Management**.

Google sign-in needs a public callback URL, so use email and password on a phone
that reaches the API over the local network. Hosted payment returns also need a
phone-accessible `WEB_BASE_URL`.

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
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a Google OAuth client.
- In Google Cloud Console, add the exact `GOOGLE_CALLBACK_URL` as an authorized
  redirect URI. For local development, this is
  `http://localhost:3000/auth/google/callback`.
- Set `WEB_BASE_URL` to the customer web app origin (`http://localhost:5173`
  locally). The API redirects back here after Google sign-in.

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
2. Starts PostgreSQL, Redis, and Silo (MinIO-compatible S3 storage) containers, then
   waits for PostgreSQL and the object store.
3. Applies pending Prisma migrations and generates the Prisma client.
4. Seeds or updates the super-admin account using `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
5. Starts the admin API on port **3001** and the admin UI on port **5174**.

Open **http://localhost:5174** and sign in using the email and password from
`infra/.env`. Keep the terminal open while using the panel; press **Ctrl+C** to stop
the admin UI and admin API. The database, Redis, and object-storage containers remain
running for the customer app.

The admin and customer apps can run at the same time. The admin API uses port **3001**
and the customer API uses port **3000**, with each UI proxying to its matching API.
Both scripts share PostgreSQL, Redis, and object storage; stopping one script does not
stop those shared containers or the other app.

## Run the local API and customer web app

After configuring `infra/.env`, run:

```bash
./startup.sh
```

This starts PostgreSQL, Redis, and Silo (MinIO-compatible object storage) in Docker,
applies migrations, seeds the database, and starts the customer API on port **3000**
and web app on **http://localhost:5173**. Press Ctrl+C to stop those processes. Shared
Docker services stay running so the admin app can use them concurrently.

Set `ELEVENLABS_API_KEY` in `infra/.env` to enable stored article narration. Set `OPENROUTER_API_KEY` in `infra/.env` to enable AI story search, book chat and book companion questions. The optional `OPENROUTER_MODEL` setting defaults to `openai/gpt-4o-mini`. Keep both settings server-side. AI and audio endpoints have per-user usage limits; adjust them with `AI_RATE_LIMIT_PER_MINUTE`, `AI_DAILY_LIMIT`, `AUDIO_RATE_LIMIT_PER_MINUTE` and `AUDIO_DAILY_LIMIT`. Dictionary lookup uses the free Dictionary API by default and can be changed with `DICTIONARY_API_URL`. Reading reminders use the existing SMTP settings; the reminder worker checks every `REMINDER_CHECK_INTERVAL_MS` (default 10 minutes). Native app push reminders use Firebase Cloud Messaging when `FCM_SERVICE_ACCOUNT_JSON` is set; browser push uses the `WEB_PUSH_*` keys.

The preview includes:

- **Store:** book discovery, title/author/genre search, AI story search with local fallback, server-backed recommendations with reasons, book descriptions, and read-list actions.
- **Book details:** sample reading, ratings, text-only comments, persisted book chat with citations and a spoiler-safe reading-position limit, ebook/audio buy and rental choices, and length-based example rental quotes.
- **Dictionary:** web definitions when you search a word or select one in the reader, with source links, a "Search on Google" link, web lookup (Google Custom Search or OpenRouter web search when configured), an online dictionary fallback, and a small cache.
- **Reader:** original sample passages, adjustable type size, typeface, line spacing and theme, bookmarks, word lookup, passage selection, and actions for highlights, notes, quotes, and asking the book companion.
- **Shelf and overflow:** local sample shelf, read-list, highlights, saved quotes, goals, dictionary, private Markdown notepad, Book Studio drafts, book requests, membership, profile, settings, sign-in, and 2FA setup preview.
- **Space:** Read, Listen, Chat, and My writing sections; open full articles with image uploads, browser-voice narration, Markdown article composition, and server-backed direct messages with block and report controls.
- **Podcasts:** audio and video podcast shows with a podcast list, episode uploads up to 25 MB (MP3, M4A, OGG, WAV, WebM, MP4, MOV), and built-in audio and video players.
- **Stories:** 24-hour stories with text, image, audio or video. The story rail sits on the Space Read tab on the web and at the top of the Home tab in the mobile app. You see your own stories and stories from writers you follow. The viewer has progress bars, next and previous controls, and delete for your own stories.
- **Reading reminders:** a Settings switch with a local hour choice and a test email button. The API emails one nudge per day when you have not logged any reading.
- **Responsive navigation:** desktop sidebar and mobile tabs with the requested overflow menu.

Books added through the admin catalog are published to the public `/books` API and
appear in the storefront's **New in the library** section and search after the web app
loads. Admins can set the ebook price and an optional audiobook price in USD or INR.
Uploaded ebooks can be purchased with Razorpay or Stripe after the payment credentials
below are configured. Razorpay webhook configuration is recommended for payment-event
reconciliation but is not required for checkout: the API verifies the signed checkout
callback against Razorpay before granting the ebook. Audiobook prices are displayed as upcoming;
audio files and audiobook checkout are not implemented yet.

### Configure card and UPI checkout

Add these values to the local `infra/.env`; never commit provider credentials:

```dotenv
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
WEB_BASE_URL=http://localhost:5173
```

The Razorpay key ID and key secret are required to enable checkout. In Razorpay, enable
card and UPI methods and configure a webhook pointing to
`https://<your-api-host>/payments/razorpay/webhook` with the `payment.captured`
event. Put that webhook's secret in `RAZORPAY_WEBHOOK_SECRET`; it enables webhook-based
reconciliation but is not required to start checkout.

In Stripe, enable cards and (for INR books) UPI in the Dashboard's payment-method
settings. Stripe UPI requires an eligible Stripe account and is only offered for INR
checkout. Configure webhooks for `checkout.session.completed` and
`checkout.session.async_payment_succeeded` at
`https://<your-api-host>/payments/stripe/webhook`, then set the signing secret as
`STRIPE_WEBHOOK_SECRET`. For local Stripe testing, Stripe CLI can forward events:

```bash
stripe listen --forward-to localhost:3000/payments/stripe/webhook
```

Set `WEB_BASE_URL` to the browser-facing customer app URL so hosted Stripe checkout
returns to the right site. Restart the API after changing `infra/.env` so the running
process loads the new provider credentials. The checkout
requires a customer account; readers can sign in or register from a book's checkout
dialog. Prices are read from the database, payment confirmation is verified
server-side, and purchased ebook files are available to that account from **My shelf**.
The API does not store card or UPI details.

### Seller payouts and Connect

Writers can receive sales directly in **Settings → Get paid directly**. They can connect a
Razorpay or Stripe account, or save their own gateway credentials. Saved secrets are
encrypted with AES-256-GCM on the server and are never returned by the API.

- **Razorpay Connect:** Register a Razorpay Technology Partner app and set
  `RAZORPAY_OAUTH_CLIENT_ID`, `RAZORPAY_OAUTH_CLIENT_SECRET`, and
  `RAZORPAY_OAUTH_REDIRECT_URI` in `infra/.env`. Whitelist that redirect URI in the
  Razorpay partner app. Sellers click **Connect Razorpay** and approve access.
  The app stores their account ID and uses Razorpay Route transfers to send their share.
- **Stripe Connect:** Set `STRIPE_SECRET_KEY` (a platform key with Connect enabled) and
  `API_BASE_URL`. Sellers click **Connect Stripe** to complete Stripe Express onboarding.
  The app stores their connected account ID (`acct_...`) and creates destination charges
  with the app fee.
- **Own credentials:** Sellers can save Razorpay Key ID, Key Secret, and Webhook Secret,
  or Stripe publishable key, restricted key (`rk_...`), and webhook signing secret
  (`whsec_...`). Full Stripe secret keys (`sk_...`) are rejected. With own credentials,
  checkout runs on the seller's gateway account, so the seller receives the full sale.
  Point seller webhooks to `/payments/razorpay/webhook` or `/payments/stripe/webhook`.
- Set `PAYOUT_ENCRYPTION_KEY` to a long random value in production. If it is missing, the
  server falls back to `JWT_REFRESH_SECRET`. Sellers can disconnect or replace credentials
  at any time in Settings.

### Preview vs. production

This is a product-design prototype, not a production reading/publishing service. Article media is held in temporary browser object URLs and is not uploaded or persisted. Article narration uses browser speech synthesis when available; stored narration needs `ELEVENLABS_API_KEY`.

AI story search, book chat, book companion answers and OpenRouter web definitions require `OPENROUTER_API_KEY`. Google Programmable Search is used for dictionary definitions when `GOOGLE_SEARCH_API_KEY` and `GOOGLE_SEARCH_CX` are set. Without those keys, dictionary lookups use `DICTIONARY_API_URL` (dictionaryapi.dev by default) and demo words only as a last fallback. Without OpenRouter, story search uses local catalog matching and book chat shows a clear setup error. Book chat history is saved per account and book. Spoiler-safe mode limits content to the reader's saved reading position and full book text is used only when the reader has access to the book. Usage limits are kept in memory per API process; use a shared store before running multiple API instances.

Stored audiobook files, podcast feeds, and several launch gates in [docs/LAUNCH.md](./docs/LAUNCH.md) remain open. The native app uses system-browser Google sign-in with a deep link back to the app; email/password and 2FA work there too. Native purchase is web-only by policy. Ebook payments require configured provider credentials; Razorpay checkout additionally verifies each payment server-side, while its webhook is recommended for reconciliation. Stripe requires its webhook signing secret. No payment is taken when a provider is not configured. Audiobook generation is available through the authenticated API endpoint documented in [docs/API.md](./docs/API.md); source text is sent to ElevenLabs. Comments accept text only; article media attachments are separate from comments.

## Launch and operations

See [docs/LAUNCH.md](./docs/LAUNCH.md) for production secrets, backups
(`scripts/backup.sh`), monitoring, support/refund/moderation procedures, the
mobile device test checklist, and the staging smoke test (`scripts/smoke.sh`).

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

The detailed product requirements are reflected in the web experience, with backend catalog, ebook payment, and entitlement APIs. Production EPUB reading and several social, AI, and account features remain future work.
