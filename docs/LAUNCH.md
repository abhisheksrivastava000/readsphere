# ReadSphere launch guide

This guide covers the Phase 8 launch gates: mobile sign-in, mobile purchase
policy, production configuration, backups, monitoring, support procedures, and
the staging purchase-to-read smoke test.

Status marks: `[x]` done, `[~]` partly done or needs a device or live provider, `[ ]` open.

## 1. Mobile sign-in (Google and email)

- [x] Email and password, including the two-factor code step, work in the mobile login screen.
- [x] Google sign-in opens in the system browser and returns to the app through the `readsphere://auth/callback` deep link.
- [~] Device test on iOS and Android is open. This machine has no Xcode and no Android SDK.

How the Google flow works:

1. The app opens `{API_URL}/auth/google?client=mobile` in the system browser.
2. The API stores `client=mobile` in the signed OAuth state and redirects to Google.
3. Google calls `GOOGLE_CALLBACK_URL` on the API.
4. The API checks the state and sends the tokens to `MOBILE_DEEP_LINK_URL` in the URL fragment, for example `readsphere://auth/callback#accessToken=...&refreshToken=...&returnTo=%2F`.
5. The app listens for `appUrlOpen`, saves the tokens, closes the browser, and signs in.
6. On error, the API redirects to `readsphere://auth/callback?google_error=...` and the app shows a message.

Setup:

- Keep the Google redirect URI as the API callback. Do not add the deep link as a Google redirect URI.
- Set `MOBILE_DEEP_LINK_URL=readsphere://auth/callback` in the API environment.
- The URL scheme `readsphere` is registered in `apps/web/ios/App/App/Info.plist` and `apps/web/android/app/src/main/AndroidManifest.xml`.
- The native app needs an absolute `VITE_API_URL` (HTTPS in production). Set `VITE_API_URL` when you run `pnpm --filter web mobile:sync`.
- The browser preview (`http://localhost:5173/?shell=mobile`) uses the normal web login redirect. The deep link path is used only on a native platform.

Device test steps:

1. Build and sync: `pnpm --filter web mobile:sync`.
2. Run the app on a device or simulator with a public HTTPS API and configured Google OAuth client.
3. Tap **Continue with Google**. The system browser must open. Sign in and return to the app.
4. Check that the app opens signed in and that Google start shows no error after you cancel the browser sheet.
5. Sign out and sign in with email and password, including a 2FA account, on the same build.

## 2. Mobile purchase policy (web-only)

- [x] The native app has no checkout and no in-app purchase buttons.
- [x] Book sheets show the price and a short policy note: buying and renting are web-only.
- [x] Locked articles tell the reader to open ReadSphere on the web.
- [x] The book sheet has a **Buy or rent on the web** button when `VITE_WEB_URL` is set. It opens the web book page in the system browser.
- [x] The API does not sell through the app. All checkout stays on the web app at `WEB_BASE_URL`.

Policy:

- Digital books, rentals, articles, audiobooks and memberships are sold on the web only.
- The native app does not include external links to checkout for digital goods unless the store listing and current App Store and Google Play rules allow it. Review guideline 3.1.1 and 3.1.3 (App Store) and the Payments policy (Google Play) before you set `VITE_WEB_URL` in a store build. Leave `VITE_WEB_URL` empty in the store build to show only the policy text.
- If in-app purchases of digital content are needed later, add App Store and Google Play billing. Do not add in-app purchase links without that work.
- Users buy on the web and sign in on the app. The library, entitlements and reading progress load from the API on every device.

## 3. Build and test the mobile apps

- [~] Web build and `cap sync` run locally. Native simulators and devices were not run on this machine.

Commands:

```bash
pnpm --filter web type-check
pnpm --filter web build
pnpm --filter web mobile:sync
pnpm --filter web mobile:open:ios
pnpm --filter web mobile:open:android
```

Smoke test checklist for each platform:

- Open the app. The login screen loads and shows email, password, Google, and mode switch.
- Sign in with email and open Home, Library, Search, Chat and Activity. Data loads from the API.
- Google sign-in returns to the app through the deep link (see section 1).
- Sign in with 2FA. The code step works and the app signs in.
- Open a book sheet. The price and web-only note show. No checkout opens in the app.
- Open a locked article. The web-only message shows.
- Sign out and confirm the app returns to the login screen.

## 4. Production secrets and configuration

- [ ] Set every production value before launch. Keep all secrets only in the server environment.

Create random secrets:

```bash
openssl rand -hex 32   # JWT_ACCESS_SECRET
openssl rand -hex 32   # JWT_REFRESH_SECRET
openssl rand -hex 32   # PAYOUT_ENCRYPTION_KEY
```

Required values:

- `DATABASE_URL` points to the production PostgreSQL database with a strong password. Do not expose the database port to the public internet.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are long random values and differ from each other.
- `PAYOUT_ENCRYPTION_KEY` is a long random value. Keep it safe: saved seller credentials cannot be decrypted without it.
- `ADMIN_EMAIL` and `ADMIN_PASSWORD` are unique. Run the seed script once to create the super admin.
- `WEB_BASE_URL` is the HTTPS customer web app origin. `API_BASE_URL` is the HTTPS API origin.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL=https://<api-host>/auth/google/callback` match the Google Cloud OAuth client.
- `MOBILE_DEEP_LINK_URL=readsphere://auth/callback`.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `MAIL_FROM` point to a real mail service. Test verification and reset emails.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET` are live or test values as planned. Point webhooks to the HTTPS API webhook paths. Never use a full `sk_live_...` key for seller credentials; sellers use restricted keys (`rk_...`) or Connect.
- `OPENROUTER_API_KEY` and `ELEVENLABS_API_KEY` are required for AI and stored audio. Check the AI and audio daily limits.
- `FCM_SERVICE_ACCOUNT_JSON` is the Firebase service account JSON (one line) for native app push reminders. Add `google-services.json` to `apps/web/android/app/` and the APNs key to the Firebase project for iOS, then run `pnpm --filter web mobile:sync`. Also set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and `WEB_PUSH_SUBJECT` for browser push. Device push delivery is not tested on a device yet. Exact setup and device test steps: [FIREBASE_PUSH.md](FIREBASE_PUSH.md).
- `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, and `MINIO_BUCKET` point to production object storage with private access.
- `AUTH_RATE_LIMIT_PER_15_MIN`, `LOGIN_RATE_LIMIT_PER_15_MIN`, `LOGIN_LOCKOUT_ATTEMPTS`, and `LOGIN_LOCKOUT_MINUTES` set the login limits.
- Build the web app with `VITE_API_URL=https://<api-host>`. Set `VITE_SUPPORT_EMAIL` to the monitored support inbox shown on the support, privacy and terms pages. Set `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS` and `VITE_GOVERNING_COUNTRY` to the operator's legal name, address and governing-law country; the support and terms pages show these details when set. Set `VITE_WEB_URL` only if your store listing allows the web link (see section 2).

Release checks:

- Use HTTPS everywhere. Remove the local HTTP exception and local IP from the iOS `Info.plist` for release builds.
- Use a unique `com.readsphere.app` identifier or your final reverse-domain identifier.
- Do not commit `infra/.env`, `.env.production.local`, or backup files. Rotate any key that was shared in chat or logs.
- Confirm that no secret appears in the web bundle, API responses, or logs.

## 5. Backups and restore

- [x] Backup script: [scripts/backup.sh](../scripts/backup.sh).
- [ ] Schedule backups and test a restore before launch.

Run a manual backup:

```bash
./scripts/backup.sh
BACKUP_OBJECTS=1 ./scripts/backup.sh   # also archive the Docker MinIO volume
```

Notes:

- The script writes a compressed PostgreSQL dump with `pg_dump` to `backups/` (or `BACKUP_DIR`). If `DATABASE_URL` and `pg_dump` are set, it uses them directly. Otherwise it uses the local Docker PostgreSQL container.
- `BACKUP_OBJECTS=1` archives the object-storage Docker volume (`MINIO_VOLUME`, default `infra_miniodata`). For a hosted object store, use the provider's versioning or replication instead.
- Run a daily backup with cron or a scheduler and keep copies off the server. Keep at least 7 daily and 4 weekly copies. Encrypt backup storage and limit access.
- Test a restore into a scratch database at least once before launch:
  `createdb readsphere_restore && pg_restore --no-owner -d readsphere_restore backups/readsphere-<stamp>.dump`.
  Then start the API against the scratch database and check `/health` and `/books`.
- Back up the `.env` secrets separately in a password manager. Database backups do not contain them.

## 6. Monitoring and logs

- [x] `GET /health` checks the database and returns `503` when it is down.
- [x] API request logs are JSON lines with request ID, path, status, duration and user ID. Bodies and tokens are not logged.
- [x] Admin actions write to `AuditLog` and show in the admin panel.
- [ ] Add an uptime probe and alerting before launch.

Launch checks:

- Point an uptime monitor at `https://<api-host>/health` every minute. Alert on non-200 and on response time above 2 seconds.
- Ship API stdout/stderr logs to a log service. Keep at least 30 days. Alert on repeated 5xx errors, repeated 401/429 spikes, and health failures.
- Watch disk space for PostgreSQL, object storage, and log storage. Set alerts at 75% and 90%.
- Watch payment webhook failures and `AuditLog` rows for admin actions.
- Add an error tracker for the web and native apps, and a crash reporter for the apps, before public launch.
- The login, AI, audio and auth rate limits are kept in memory per API process. Use one API process or a shared store before you scale out.

## 7. Support, refunds and moderation procedures

- [~] Support, privacy and terms pages are built at `/support`, `/privacy` and `/terms`, linked from the login screen and Settings. The support email comes from `VITE_SUPPORT_EMAIL` (default `support@readsphere.app`). The text was checked against the current app features on 1 January 2027: paid posts, Book Studio review and author unpublishing, seller payouts (90% author share), refunds, stories, podcasts, whiteboards, AI and dictionary, account deletion, reminders, in-app notifications and saved-item search. Still open: add the operator's legal name and address, set the governing-law country, set a real monitored inbox, have a legal reviewer check the text, and publish the web app.
- [~] Draft store listing metadata is in [STORE.md](STORE.md). Store assets, developer accounts and legal review are still open.
- [ ] Train the moderator on the procedures below.

Support:

- Publish a support address (for example `support@your-domain`). Reply within one business day.
- For sign-in help: use the password reset link first. For 2FA loss, verify the account owner, then use a backup code or the admin disable process. Never ask for a password or a full card number.
- For account deletion: readers and writers without published books use Settings > Delete account in the web or mobile app. That needs the typed account email, plus the current password when the account has one and a 2FA code when 2FA is on. It removes the account rows and stored media, story, podcast and article-audio files. Admin accounts and writers with books in the Store cannot self-delete. A later admin delete follows the same file cleanup and also refuses while Store books exist. For those requests, confirm ownership in writing, check active rentals and subscriptions, then remove the account with the admin tooling and handle published books first.
- For blocked accounts: review the reason and the audit log before you unblock.

Refunds:

1. Find the payment in the Razorpay or Stripe dashboard with the customer email or payment ID.
2. Confirm the charge and the related order in the API database or admin view.
3. Issue the refund in the provider dashboard. The provider returns the money and updates its own records.
4. Record the refund in the admin panel at `/admin/refunds` (or `POST /admin/orders/:id/refund` with an optional note). This marks the order refunded, removes the related ebook, audiobook, rental, article or membership access, writes an audit row, and sends the buyer an in-app notification. If the admin panel is not available, remove the entitlement manually and tell the buyer by email.
5. If the purchase used a seller's own gateway credentials, coordinate with the seller. The seller receives the full sale.

Payouts:

- Writers see each sale and its payout state in Space earnings. When you send a platform-collected writer payout, mark it as sent at `/admin/payouts` (or `POST /admin/payouts/:id/sent` with an optional note). The seller gets an in-app notification.
- You can also choose a seller's connected or own-credential sales in the same page. Those sales pay the seller directly and need no platform payout.

Moderation:
- Review reports at `/admin/reports`. Reports cover posts, comments, books, whiteboards and chat messages. Resolve or dismiss each report with an optional note; the reporter gets an in-app notification of the result. Each admin action is written to the audit log.
- Remove posts, comments, or profiles with the admin panel. Each admin action is written to the audit log.
- Authors can unpublish their own book in Book Studio. Buyers keep access to books they already bought, but the book leaves the store, search and new checkout. An admin approval of a resubmitted book publishes it again.
- Deleting a profile in the admin panel also removes its stored media, story, podcast episode and article-audio files. If the writer has books published in the Store, the panel refuses the delete: delete or unpublish those books first, then delete the profile.
- Use the lightest action that fixes the problem: comment removal, post removal, account block, then profile deletion. Keep a note for every action.
- Escalate threats, illegal content, or payment fraud to the site owner at once.
- Check `GET /admin/audit-logs` or the admin audit view for recent actions during an incident.

## 8. Staging purchase-to-read smoke test

- [x] Read-only smoke script: [scripts/smoke.sh](../scripts/smoke.sh).
- [~] Full purchase-to-read run needs staging API, a test provider account, and a test card. It was not run locally because Stripe and Razorpay keys are empty.

Steps:

1. Deploy the API and web app to staging with HTTPS and test provider credentials. Use a test Google OAuth client with the staging callback URL.
2. Run the read-only checks:

   ```bash
   API_URL=https://staging-api.example.com \
   SMOKE_EMAIL=reader@example.com SMOKE_PASSWORD='...' \
   SMOKE_BOOK_ID=<owned-book-id> \
   ./scripts/smoke.sh
   ```

3. Confirm the health check, catalog, payment options, profile, library, rentals, subscription, notifications and account search pass. `SMOKE_BOOK_ID` verifies that an owned book file streams.
4. On the staging web app, sign in with a test reader and buy a low-priced book with a provider test card or test UPI flow.
5. Wait for the confirmation page and check that the book appears in **My shelf** and the API library.
6. Open the reader, turn at least one page, close the reader, and reopen it. Check that the reading position resumes.
7. Repeat for a rental and check the expiry date in **Rentals and membership**.
8. Check that the provider webhook was delivered and accepted, and that no card or UPI data appears in logs.
9. Run the same sign-in and library check on the mobile build.
10. Record the test date, build, provider mode and result in the launch ticket.

## 9. Launch gates

Local checks pass for all Phase 10 work (API type-check, API tests, API build, web type-check, web build). The CI workflow at `.github/workflows/ci.yml` runs the same checks on pushes to `main` and on pull requests. The open gates below need the owner, live accounts, devices, legal review or production services.

- [ ] Web type-check, API type-check and API tests pass in CI. (CI is green on `main`; recheck after the next push.)
- [ ] Production env is complete, secrets are unique, and HTTPS is on all origins.
- [ ] Database and object-storage backups run and a restore test passed.
- [ ] Uptime and log alerts are live.
- [ ] Staging purchase-to-read smoke test passed for card and UPI where offered.
- [ ] Google sign-in works on web and on an iOS and an Android device.
- [ ] Email verification and password reset emails arrive from the production mail service.
- [ ] Native apps pass the device smoke checklist on iOS and Android.
- [ ] Store listings show the correct purchase policy. No external digital checkout links are in store builds unless store rules allow them.
- [~] Support, privacy and terms pages are built; open: real support inbox, legal review and publication. Draft store metadata is in [STORE.md](STORE.md); open: store assets and accounts.
- [ ] Support, refund and moderation procedures are trained with the moderator.
