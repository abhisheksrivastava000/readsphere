import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';

export const SUPPORT_EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL || 'support@readsphere.app').trim();
const OPERATOR_NAME = (import.meta.env.VITE_OPERATOR_NAME || '').trim();
const OPERATOR_ADDRESS = (import.meta.env.VITE_OPERATOR_ADDRESS || '').trim();
const GOVERNING_COUNTRY = (import.meta.env.VITE_GOVERNING_COUNTRY || '').trim();
const UPDATED = '1 January 2027';

function LegalLayout({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return <main className="legal-page">
    <header className="legal-header">
      <Link className="brand login-brand" to="/" aria-label="ReadSphere home">
        <span className="brand-mark"><Icon name="book" size={22} /></span>
        <span className="brand-name">readsphere<span>.</span></span>
      </Link>
      <Link className="legal-back" to="/">Back to ReadSphere</Link>
    </header>
    <article className="legal-content">
      <span className="eyebrow">READSPHERE</span>
      <h1>{title}</h1>
      {updated && <p className="legal-updated">Last updated: {updated}</p>}
      {children}
    </article>
    <footer className="legal-footer">
      <Link to="/support">Support</Link>
      <Link to="/privacy">Privacy policy</Link>
      <Link to="/terms">Terms of service</Link>
    </footer>
  </main>;
}

export function SupportPage() {
  return <LegalLayout title="Support" updated={UPDATED}>
    <p>Need help with ReadSphere? Email us at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. Write from the email address on your account when you can. We reply within one business day.</p>
    {(OPERATOR_NAME || OPERATOR_ADDRESS) && (
      <p><strong>Operator:</strong> {OPERATOR_NAME || 'ReadSphere'}{OPERATOR_ADDRESS ? `, ${OPERATOR_ADDRESS}` : ''}{GOVERNING_COUNTRY ? ` · Governing law: ${GOVERNING_COUNTRY}` : ''}.</p>
    )}

    <h2>Sign in and account</h2>
    <ul>
      <li>Forgot your password? Use <strong>Forgot password?</strong> on the sign-in screen. We send a reset link to your email.</li>
      <li>Did not get a verification email? Open <strong>Settings &amp; security</strong> and choose <strong>Resend verification email</strong>. You must verify your email before you buy, rent or subscribe.</li>
      <li>Lost your authenticator app? Use one of your backup codes. If you lost the codes too, contact support. We check that you own the account before we turn off two-factor sign-in. Never send us your password.</li>
      <li>To delete your account and its data, open <strong>Settings</strong> and use <strong>Delete account</strong>. If you have published books in the Store, email us from your account address and tell us what you want done with them. We confirm that you own the account, check active rentals and memberships, then remove the account.</li>
    </ul>

    <h2>Payments, rentals and refunds</h2>
    <p>Buy and rent on the ReadSphere website. The mobile app has no checkout. Razorpay and Stripe process payments.</p>
    <ul>
      <li>To ask for a refund, email us with your account email, the item or plan name, and the payment or receipt reference. We check the payment and reply with the result.</li>
      <li>When we refund a payment, we remove the related access. This can end a rental or membership early.</li>
      <li>Your rental access ends at the expiry time shown on the book page and in <strong>Rent &amp; membership</strong>.</li>
      <li>AI features (book chat, AI story search and the book companion) need an active membership. Each membership period includes a set number of AI tokens: 100 on Monthly and 1,500 on Yearly. One AI request uses one token. When your tokens are used up, you cannot use more AI until you extend or renew your membership.</li>
      <li>If your bank shows a payment but the item is still locked, send us the receipt reference and we will check it.</li>
      <li>Writers and sellers can connect or change a payout account or provider keys in <strong>Settings</strong>. Email us if your share does not look right.</li>
    </ul>

    <h2>Reading, notes and narration</h2>
    <ul>
      <li>If a book does not open, check your connection and try again.</li>
      <li>Reading position, highlights, quotes, notes, shelf, read-list and bookmarks sync to your account, so they show on your other devices.</li>
      <li>Stored narration plays when the audio is ready and your account has access to that book or post. If stored audio is not ready, the reader uses your device voice when it is available.</li>
      <li>Reading reminders come by email, and by browser or phone notification when you turn them on in Settings. You can change the hour or turn them off at any time.</li>
    </ul>

    <h2>Space, writing and whiteboards</h2>
    <ul>
      <li>In Space you can publish posts, save drafts, like, comment, follow writers and send private messages. You can delete your own posts and comments.</li>
      <li>To sell a post, add a paid wall with a free preview, or set the post for subscribers only. Readers unlock the full post with a purchase or an active membership.</li>
      <li>In a whiteboard, the owner can invite editors by email and create a read-only share link. The owner can remove editors and turn the link off.</li>
      <li>In Book Studio you can write a book, submit it for review and see its status. A ReadSphere editor sets the final USD and INR price and publishes the book to the Store. You can send a published book through review again or unpublish it from the app. If a reader already bought a book, it stays in their library after it is unpublished.</li>
      <li>Upload limits: post images up to 5 MB; post audio and video and podcast episodes up to 25 MB; story images up to 10 MB and other story files up to 25 MB.</li>
    </ul>

    <h2>Report abuse or a problem</h2>
    <p>Use <strong>Report</strong> in a Space chat thread, on a post, comment, book or shared whiteboard to send a report to our moderators. You can also email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the account name, a link or screenshot, and what happened.</p>
  </LegalLayout>;
}

export function PrivacyPage() {
  return <LegalLayout title="Privacy policy" updated={UPDATED}>
    <p>This policy explains what ReadSphere stores about you, why we store it, and how to contact us. ReadSphere is operated by the ReadSphere team. It covers the ReadSphere website and mobile apps. Contact us about privacy at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>

    <h2>What we collect</h2>
    <ul>
      <li><strong>Account details:</strong> email address, display name, bio, avatar URL and password hash. If you turn on two-factor sign-in, we store an encrypted secret and hashed backup codes. We also keep your email verification status, failed sign-in count and any lockout time. Google sign-in shares your Google email and basic profile with us.</li>
      <li><strong>Sign-in sessions:</strong> session records and refresh tokens.</li>
      <li><strong>Reading data:</strong> shelf items, rentals, memberships, reading position, read-list, wishlist, bookmarks, highlights, saved quotes, notes, reading goals and logged sessions, book requests, ratings and comments.</li>
      <li><strong>Space and writing content:</strong> articles, drafts and version history, stories, podcasts and episode files, likes, follows, comments, direct messages, blocks and reports.</li>
      <li><strong>Notepad and whiteboards:</strong> notes, whiteboard content and images, share links and collaborator lists.</li>
      <li><strong>Payments:</strong> order records, amounts, currency, provider payment IDs, access records and refund records with notes. Razorpay and Stripe handle card, UPI and bank details. We do not store full card numbers.</li>
      <li><strong>Notifications:</strong> in-app notification titles, details, links, read times and times created for comments, follows, report results, refunds and payouts. Membership and rental expiry reminders go by email to your account address.</li>
      <li><strong>Seller payout details:</strong> Razorpay or Stripe account IDs, onboarding status, key IDs, encrypted API keys and webhook secrets, and author earnings records.</li>
      <li><strong>Reminders:</strong> your reminder switch, hour and time zone offset, browser push keys and mobile push tokens.</li>
      <li><strong>Safety and logs:</strong> request logs with a request ID, method, path, status, duration, user ID and time. Admin action logs with admin email, action, target and IP address. We do not log request bodies or tokens.</li>
      <li><strong>AI and audio features:</strong> questions you send to book chat and story search, dictionary words you look up, saved book chat messages and citations, book text used to build answers and audio, and audio job records. Book chat uses book text only when your account has access to the book. With spoiler-safe mode on, it stops at your saved reading position.</li>
    </ul>

    <h2>Data on your device</h2>
    <p>We keep sign-in tokens in browser session storage. Theme, display settings, Settings switches, narration speed and position stay in your browser or device storage. Your shelf, read-list and bookmarks are stored in your account. Clearing site or app data removes the local preferences. The <strong>Share anonymous usage data</strong> switch only saves your choice on your device. We do not send usage data to third parties or use advertising cookies or analytics trackers. The mobile app gets a push token from the phone and sends it to us when you turn on app notifications.</p>

    <h2>How we use data</h2>
    <ul>
      <li>To run your account, library, reader, writing tools, Space community, podcasts and whiteboards.</li>
      <li>To process payments, pay writers and sellers their share, and control access to paid books, rentals, paid posts and memberships.</li>
      <li>To send account emails, verification and reset links, and the daily reading reminder you turned on.</li>
      <li>To keep the community safe: blocks, reports, moderation and admin audit logs.</li>
      <li>To provide optional features you choose: AI search, dictionary lookup, book chat and generated audio.</li>
      <li>To fix problems, prevent fraud and abuse, and keep the service secure.</li>
    </ul>
    <p>We do not sell your personal data.</p>

    <h2>Legal bases</h2>
    <p>Where the law asks for a legal basis, we rely on these: our contract with you (account, purchases and reading tools); our legitimate interests (security, moderation and improving the service); your consent (notifications and the optional AI and audio features you use); and legal duties (such as payment and tax records). You can withdraw consent at any time in Settings or by email.</p>

    <h2>Who processes data for us</h2>
    <p>We share only what each provider needs: hosting and database providers, object storage for uploaded files, Razorpay and Stripe for payments and payouts, Google for sign-in, our email provider for account and reminder emails, OpenRouter and ElevenLabs for AI and audio, the Dictionary API and Google Programmable Search for word lookup, and Firebase Cloud Messaging, Apple Push Notification service and browser push services for reminders and notifications. Apple App Store and Google Play handle app downloads and store data under their own policies. Our admin and support staff can see account, order and moderation data when they need it to help you or keep the community safe.</p>

    <h2>International transfers</h2>
    <p>Some providers process data outside your country. Where the law requires it, we use contract terms or other safeguards for these transfers.</p>

    <h2>How long we keep data</h2>
    <p>We keep account and reading data while your account is open. When we delete an account, we remove the account and the personal records linked to it, such as profile, reading data, library records, posts, messages, notes, whiteboards, push tokens and media records. Copies can remain in backups, logs and stored files for a limited time. We may keep records where the law requires it, such as payment or tax records. Stories are deleted when they expire. You can delete posts, comments, notes and whiteboards in the app.</p>

    <h2>Your choices and rights</h2>
    <ul>
      <li>Download a copy of your personal data in Settings, or ask us for one.</li>
      <li>Correct profile data in the app, or ask us to correct other data.</li>
      <li>Delete your account and data, or ask us to delete some content.</li>
      <li>Turn reading reminders, expiry reminders and browser or app notifications off at any time in Settings.</li>
      <li>Object to or limit some processing.</li>
      <li>Complain to your local data protection authority.</li>
    </ul>
    <p>Send requests to the email above. We may ask you to confirm that you own the account before we act.</p>

    <h2>AI features</h2>
    <p>AI answers, story search and generated narration can be wrong or incomplete. Check important facts. We do not use AI to make decisions that have legal or similarly serious effects on you. When you use these features, the text you submit goes to the provider named above to make the result.</p>

    <h2>Children</h2>
    <p>ReadSphere is not for children under 13, or under the higher age that local law sets. If you believe a child made an account, contact us and we will remove it.</p>

    <h2>Security</h2>
    <p>We hash passwords, encrypt stored seller payment credentials, and use HTTPS in production. No service is completely secure, so use a strong password and keep your two-factor backup codes safe.</p>

    <h2>Changes</h2>
    <p>We will update this page when our data practices change and show the new date at the top.</p>
  </LegalLayout>;
}

export function TermsPage() {
  return <LegalLayout title="Terms of service" updated={UPDATED}>
    <p>These terms set the rules for using ReadSphere. ReadSphere is operated by the ReadSphere team. By creating an account or using the app, you agree to these terms. If you do not agree, do not use ReadSphere. Questions: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>

    <h2>Your account</h2>
    <ul>
      <li>You must be old enough to use ReadSphere: at least 13, or the minimum age for online services in your country.</li>
      <li>Give correct details and keep your password and two-factor codes private. You are responsible for activity on your account. Tell us right away if you think someone else has access to it.</li>
      <li>We may block or close accounts that break these terms or the law.</li>
    </ul>

    <h2>Books, rentals, paid posts and memberships</h2>
    <ul>
      <li>Buying and renting happen on the ReadSphere website only. The mobile app has no checkout.</li>
      <li>Prices are shown in US dollars and Indian rupees before you pay. Razorpay and Stripe process the payment.</li>
      <li>Buying an ebook, audiobook or paid post unlocks it for your account.</li>
      <li>A rental gives access to the ebook or audiobook you chose for the period shown at checkout. Access ends when the period ends.</li>
      <li>A membership unlocks uploaded ebooks and audiobooks and subscriber-only posts while it is active. You can extend a membership from <strong>Rent &amp; membership</strong>.</li>
      <li>Sample preview books are free demos. They are not sold or rented. Uploaded books can show a free preview of the first pages before you buy or rent.</li>
      <li>Refunds follow the process on the <Link to="/support">support page</Link>.</li>
      <li>We may change prices or plans for future purchases. A change does not affect an active rental or the period you already paid for.</li>
    </ul>

    <h2>Using books and audio</h2>
    <p>Your access is for personal reading and listening. Do not copy, share, resell or redistribute books, audio, narration or other paid content, and do not try to bypass access controls or download limits. Stored narration and generated audio are for use inside the app or website.</p>

    <h2>Writing, selling and payouts</h2>
    <ul>
      <li>You can write books in Book Studio and submit them for review. A ReadSphere editor reviews each draft and may reject it or ask for changes. If we publish it, we set the final USD and INR price, build an EPUB file and sell it on the website. You can send a published book through review again or unpublish it. Readers who already bought a book keep access to it after unpublishing.</li>
      <li>When a reader pays for your book, rental or paid post, the author share is 90% of the sale price. ReadSphere keeps the other 10%. Each sale records your share and appears in your Space earnings page, with its payout status.</li>
      <li>To get payouts, connect a Razorpay or Stripe account in Settings, or add your own provider keys there. If no payout method is connected, ReadSphere collects the payment and records your share. ReadSphere sends pending shares and marks each one as sent in your payout history. Contact support to set up or check payouts.</li>
      <li>You are responsible for your own taxes and for keeping your payout details correct and secure.</li>
      <li>You give ReadSphere the rights needed to host, build, preview, sell, deliver and generate audio for the books and posts you choose to publish. We may remove or unpublish content that breaks these terms or that we are asked to remove by law.</li>
    </ul>

    <h2>Community content and whiteboards</h2>
    <ul>
      <li>You own the articles, stories, books, notes, whiteboards and media you create. You give ReadSphere permission to store, show and distribute them to the readers you allow in the app and to build previews and audio for them.</li>
      <li>Only post content you have the right to share. Do not post illegal content, malware, spam, harassment, hate, sexual content involving minors, or content that infringes someone else's rights.</li>
      <li>You control the visibility, comment settings, paid wall and price of your posts where these options exist. Stories expire after 24 hours.</li>
      <li>Podcasts and episodes are public. A podcast owner can delete a podcast and its episodes.</li>
      <li>In a whiteboard, the owner can invite editors by email and create a read-only share link. Anyone with the link can view the board, so do not put private details on a shared board. Invited editors can change the board. The owner can remove editors and turn the link off.</li>
      <li>We may remove content or limit accounts that break these rules. We keep an audit log of moderator actions.</li>
      <li>Direct messages are private between the sender and recipient, but moderators can see reported messages when they review a report.</li>
    </ul>

    <h2>AI and dictionary answers</h2>
    <p>Book chat, story search, dictionary lookup and narration use third-party providers. Answers and definitions can be wrong, incomplete or out of date. Check important facts in the book or another reliable source. Do not rely on AI answers for medical, legal or financial advice. Do not use AI features to break the law or to abuse another person.</p>

    <h2>Acceptable use</h2>
    <ul>
      <li>Do not attack, overload or probe the service, or try to access other readers' data.</li>
      <li>Do not use bots or scrapers to copy the catalog or other people's content.</li>
      <li>Do not reverse engineer the service, bypass access controls, or resell access to content.</li>
      <li>Do not misuse the report, block or moderator tools.</li>
    </ul>

    <h2>Copyright and other complaints</h2>
    <p>If you believe content on ReadSphere infringes your copyright or other rights, email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with your contact details, a link or clear description of the content, and proof that you own the rights. We may remove or disable the content while we review the report.</p>

    <h2>Third-party services</h2>
    <p>ReadSphere uses third-party providers for sign-in, payments, payouts, email, storage, AI, dictionary lookup, audio and notifications. Their own terms and privacy policies apply to their part of the service. When you download the app from the Apple App Store or Google Play, that store's rules also apply. Posts can link to other websites; we are not responsible for their content. The <Link to="/privacy">privacy policy</Link> lists the providers.</p>

    <h2>Service availability and liability</h2>
    <p>We work to keep ReadSphere running and accurate, but the service is provided "as is". Features can change, pause or stop. To the extent the law allows, we are not liable for indirect or consequential loss, or for loss caused by third-party providers or content that readers and writers post. You agree to cover claims caused by content you post or by your breach of these terms, to the extent the law allows.</p>

    <h2>Ending use</h2>
    <p>You can stop using ReadSphere at any time and delete your account in Settings (or ask us through support if you sell published books). We may suspend or close an account for a serious or repeated breach of these terms, or where the law requires it.</p>

    <h2>Changes and law</h2>
    <p>We may update these terms and show the new date at the top. If you keep using ReadSphere after a change, the new terms apply. {GOVERNING_COUNTRY ? `These terms are governed by the laws of ${GOVERNING_COUNTRY}.` : 'These terms are governed by the laws of the country where the ReadSphere operator is established.'}{OPERATOR_NAME ? ` The service is operated by ${OPERATOR_NAME}${OPERATOR_ADDRESS ? `, ${OPERATOR_ADDRESS}` : ''}.` : ''} Contact support for the operator's legal name, address and governing-law country.</p>
  </LegalLayout>;
}
