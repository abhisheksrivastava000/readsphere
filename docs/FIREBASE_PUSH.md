# Native app push notifications (Firebase)

This guide sets up Firebase Cloud Messaging (FCM) for the ReadSphere apps on Android and iOS.
The API sends daily reading reminders and test reminders through FCM. The apps save their
device token with `POST /me/reminder/devices`.

Status: the app code, Android manifest permission and iOS `AppDelegate` hooks are done.
The Firebase project, `google-services.json`, APNs key and real device tests are still open.
They need your Google account, Apple Developer account, Xcode and an Android build machine.

What you need:

- A Google account for the Firebase console.
- The bundle ID / package name: `com.readsphere.app` (Android) and `com.readsphere.app` (iOS).
- An Apple Developer account (paid) for the APNs key.
- The app ID `com.readsphere.app` registered in the Apple Developer portal.
- For device tests: a full Xcode install, Android Studio with the Android SDK, a physical
  Android phone and a physical iPhone (push does not work in the iOS Simulator).
- The API running at a public HTTPS URL. Device push needs a reachable API; `localhost` on the
  phone is not the API.

---

## 1. Create the Firebase project

1. Open <https://console.firebase.google.com/> and sign in.
2. Click **Create a project** (or **Add project**). Enter a name such as `ReadSphere`.
3. Optional: turn Google Analytics off or on. Click **Continue**, then **Create project**.
4. When the project is ready, click **Continue**.

Keep **Project settings** open. You will add an Android app and an iOS app there.

### 1a. Add the Android app and get `google-services.json`

1. In **Project settings → General → Your apps**, click the Android icon.
2. **Android package name**: `com.readsphere.app`. Use this exact value; it must match
   `applicationId` in `apps/web/android/app/build.gradle`.
3. **App nickname**: `ReadSphere Android` (any name works).
4. **Debug signing certificate SHA-1**: not required for FCM delivery. Leave it empty for now.
5. Click **Register app**.
6. Click **Download google-services.json**.
7. Move the file to `apps/web/android/app/google-services.json`.
   The Android Gradle script applies the Google services plugin automatically when this file
   exists. The file is in `.gitignore`; do not commit it.
8. Check that `apps/web/android/app/build.gradle` still has the `google-services.json` check at
   the bottom (it comes from `cap sync`).

Then build the Android app with a public API URL:

```bash
VITE_API_URL=https://<your-api-host> pnpm --filter web mobile:sync
pnpm --filter web mobile:open:android
```

Run the app on a real phone from Android Studio.

### 1b. Add the iOS app and upload the APNs key

The iOS app uses Apple Push Notification service (APNs) directly through the Capacitor push
plugin. It does **not** need `GoogleService-Info.plist`. Firebase only needs your APNs key so the
API can deliver FCM messages to APNs.

In the Apple Developer portal:

1. Open <https://developer.apple.com/account/> and sign in.
2. Open **Certificates, Identifiers & Profiles → Identifiers**.
3. Find the App ID for `com.readsphere.app`. If it does not exist, click **+**, select
   **App IDs → App**, enter the bundle ID, and click **Continue**.
4. In the App ID capabilities list, turn on **Push Notifications**. Click **Continue**, then
   **Register** (or **Save**).
5. Open **Keys → +** (Create a new key).
6. Enter a name such as `ReadSphere APNs`. Turn on **Apple Push Notifications service (APNs)**.
   Click **Continue**, then **Register**.
7. Click **Download** now. The `.p8` key file can be downloaded only once. Save it in a safe
   place (it is ignored by git as `*.p8`).
8. Write down the **Key ID** (10 characters) and your **Team ID** (top right of the portal).

In the Firebase console:

1. Open **Project settings → General → Your apps → Add app → iOS**.
2. **Apple bundle ID**: `com.readsphere.app`. **App nickname**: `ReadSphere iOS`. Click
   **Register app**.
3. Skip the SDK steps (the app does not embed the Firebase iOS SDK). Click **Next**, then
   **Continue to console**.
4. Open **Project settings → Cloud Messaging → Apple app configuration**.
5. Under **APNs Authentication Key**, click **Upload**. Choose the `.p8` file. Enter the
   **Key ID** and **Team ID** from the Apple portal. Click **Upload**.

In Xcode:

1. Open the iOS project: `pnpm --filter web mobile:open:ios` (uses `pnpm --filter web mobile:sync`
   first, which also copies the latest web build).
2. Select the **App** target → **Signing & Capabilities**.
3. Click **+ Capability** and add **Push Notifications**.
4. Optional: add **Background Modes** and turn on **Remote notifications**. The current
   reminder messages are alert notifications, so this is not needed. It only helps data pushes.
5. Set your team under **Signing** and choose a real iPhone as the run target.

The iOS `AppDelegate.swift` already forwards APNs token registration to the Capacitor plugin.
Do not remove the `didRegisterForRemoteNotificationsWithDeviceToken` method.

---

## 2. Create the server service account for `FCM_SERVICE_ACCOUNT_JSON`

1. In the Firebase console, open **Project settings → Service accounts**.
2. Click **Generate new private key**, then **Generate key**. A JSON file downloads.
3. Open the file and make it one line (remove line breaks) or use the output of this command:

   ```bash
   python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1]))))' ~/Downloads/<key>.json
   ```

4. Add this line to the API environment (local `infra/.env` or the production secret store):

   ```env
   FCM_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"readsphere-xxxx",...}
   ```

   Keep `FCM_SERVICE_ACCOUNT_JSON` only on the server. Do not add it to the web build, the
   mobile app or git. Delete the downloaded JSON file after you paste it.

5. Restart the API. The reminder worker reads the value at send time.
6. Send a test reminder as a signed-in reader:

   ```bash
   curl -X POST https://<your-api-host>/me/reminder/test \
     -H "Authorization: Bearer <access-token>"
   ```

   The message lists the channels that were used, for example
   `A test reminder was sent by email to reader@example.com and 1 app notification.`

---

## 3. Test on a real Android phone

1. Make sure the API has `FCM_SERVICE_ACCOUNT_JSON` set and is reachable over HTTPS.
2. Build and sync with `VITE_API_URL=https://<your-api-host> pnpm --filter web mobile:sync`.
3. Open the project in Android Studio and run it on the phone.
4. Sign in with a reader account that has a verified email and reading reminders turned on.
5. Open **Profile → Settings → PHONE NOTIFICATIONS** and turn on **App notifications**.
   Accept the Android notification permission prompt.
6. Check that a row appears in the database:

   ```sql
   SELECT platform, "createdAt" FROM "PushDevice" ORDER BY "createdAt" DESC LIMIT 5;
   ```

7. Tap **Send test reminder**. The phone must show a notification titled
   **"A few pages today?"**. The server test message must include `1 app notification`.
8. Close the app completely and repeat step 7. The notification must still arrive.
9. Sign out in the app. Check that the `PushDevice` row for that token is deleted.
10. Watch the API logs for `App notification failed` warnings. A 404 or `UNREGISTERED` response
    removes the dead token automatically.

Common Android problems:

- No `google-services.json` in `apps/web/android/app/`: the Google services plugin is skipped
  and token registration fails. Put the file in place, then sync and rebuild.
- Package name mismatch: the `package_name` inside `google-services.json` must be
  `com.readsphere.app`.
- The phone blocks notifications for ReadSphere in Android settings. Settings shows a hint when
  permission is denied.

## 4. Test on a real iPhone

1. Upload the APNs key to Firebase (section 1b) and set `FCM_SERVICE_ACCOUNT_JSON` on the API.
2. Build and sync with `VITE_API_URL=https://<your-api-host> pnpm --filter web mobile:sync`.
3. Open the project in Xcode, select the **App** target, and confirm the **Push Notifications**
   capability is present and signing uses your team.
4. Run the app on a real iPhone. Push notifications do not work in the Simulator.
5. Allow notifications when iOS asks after you turn on **App notifications** in
   **Settings → PHONE NOTIFICATIONS**.
6. Tap **Send test reminder**. The iPhone must show **"A few pages today?"**.
7. Close the app and repeat. Then check **Settings → Notifications → ReadSphere** on the phone
   to confirm notifications are allowed.
8. Sign out and confirm the `PushDevice` row is removed.

Common iOS problems:

- The APNs key is missing or has the wrong Key ID / Team ID in Firebase. FCM returns an error for
  the iOS token.
- The App ID does not have **Push Notifications** enabled in the Apple Developer portal.
- The app was built without a provisioning profile that includes the push entitlement.
- You used a Simulator. Use a real device.

## 5. Local checks that do not need a device

- `pnpm --filter api type-check`, `pnpm --filter web type-check`
- `pnpm --filter api exec jest src/reminders/reminders.service.spec.ts`
- `pnpm --filter web mobile:sync`
- With a real account and the API running, `POST /me/reminder/test` shows whether email, browser
  push and app push reported delivery.
