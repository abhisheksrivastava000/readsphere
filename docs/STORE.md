# App store listing metadata (draft)

Use this draft for the Apple App Store and Google Play listings. Replace `<web-host>`
with the public website address before you submit. Have the owner and a legal reviewer
approve the store text and the legal pages before launch.

## Shared details

- **App name:** ReadSphere
- **Bundle ID / package name:** `com.readsphere.app`
- **Category:** Books (primary), Education (secondary)
- **Support URL:** `https://<web-host>/support`
- **Privacy policy URL:** `https://<web-host>/privacy`
- **Terms of service URL:** `https://<web-host>/terms`
- **Support email:** the value of `VITE_SUPPORT_EMAIL` (default `support@readsphere.app`)
- **Account deletion:** users can delete their account in the app under Settings > Delete account (web and mobile). Writers with books published in the Store ask support by email, as explained at `https://<web-host>/support`.

## Short text

- **Subtitle (Apple, 30 characters):** Read, write and listen
- **Short description (Google, 80 characters):** Read books, listen to narration and write stories with other readers.

## Full description (draft)

ReadSphere is a reading and writing space for people who love books.

- Read sample books and the books in your library. Your reading position, highlights, quotes and notes sync to your account.
- Set a daily reading goal, log your reading and keep a reading streak.
- Listen to narration for books and articles when audio is ready, with speed and chapter controls.
- Write articles, notes and books in the app. Draft, preview and publish posts in Space.
- Follow writers, like and comment on posts, and send private messages. Block or report anyone who breaks the rules.
- Look up words, ask spoiler-safe questions about a book and draw on whiteboards alone or with friends.
- Turn on a daily reading reminder by email or phone notification.
- Get in-app notifications for comments, follows, report results, refunds and payouts, and search your saved notes, highlights and library.

Buying and renting ebooks, audiobooks, articles and memberships happen on the ReadSphere website only. The app has no checkout. Sign in with the same account to open what you own or rent.

## Keywords (Apple, 100 characters)

reading,books,library,audiobook,narration,notes,highlights,writing,stories,goals,whiteboard,book club

## Screenshots and store assets needed

- iPhone 6.7-inch and 6.5-inch screenshots: sign-in screen, Library, Reader with narration player, Space feed, Book Studio.
- iPad 12.9-inch screenshots if the app is offered on iPad.
- Google Play phone screenshots (at least 4), feature graphic (1024 x 500) and app icon (512 x 512).
- Apple app icon (1024 x 1024, no transparency) and marketing screenshots for each required size.

## Purchase policy and store review notes

- The native app has no in-app purchase or external checkout link. Books, rentals, articles, audiobooks and memberships are sold on the website only.
- Do not set `VITE_WEB_URL` in a store build unless the current App Store guideline 3.1.1 / 3.1.3 and Google Play Payments policy allow the link. Review the policy before you turn it on.
- App Review note: "ReadSphere sells digital content on its website only. The app has no checkout or purchase buttons. Reviewers can sign in with the demo account below to see the Library, reader, narration, Space and writing features."

## Data safety and privacy labels

Use `https://<web-host>/privacy` as the source for both stores. Draft answers:

- **Data collected and linked to the user:** email address, name, user ID, reading activity (library, progress, highlights, notes, goals), user content (articles, posts, messages, uploads), purchase history (handled by Razorpay and Stripe).
- **Data used for tracking:** none. The app does not use advertising or analytics trackers.
- **Data encrypted in transit:** yes (HTTPS in production).
- **Users can request deletion:** yes, in the app under Settings > Delete account, or by email through the support page for sellers with published books.
- **Push notifications:** optional, only when the reader turns on app notifications.

## Still open before submission

- Real store assets (icons, screenshots, feature graphic).
- Store developer accounts and signing keys.
- Legal review of the privacy policy and terms text, plus the operator's legal name, address, contact details and governing-law country in the web pages and store listings.
- Device smoke tests and push notification tests on real phones (see `docs/LAUNCH.md` and `docs/FIREBASE_PUSH.md`).
