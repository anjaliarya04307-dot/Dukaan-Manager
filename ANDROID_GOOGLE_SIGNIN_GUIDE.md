# Android Native Google Sign-In & Firebase API Key Restriction Guide

This guide prepares **Dukaan Manager** (`in.dukaanmanager.app`) for native Google Sign-In inside the standalone Capacitor Android APK and documents required Firebase API key restrictions. No credentials, SHA fingerprints, or OAuth secrets are hardcoded in this repository.

## Why This Is Needed
- **Web / PWA:** `signInWithPopup` works normally in mobile and desktop browsers.
- **Standalone Android APK (WebView):** Google blocks OAuth popup login inside embedded WebViews (`disallowed_useragent`). Email/Password login already works everywhere.
- **Current App Safeguard:** `src/lib/nativeAuth.ts` detects native Android and shows a clear message guiding APK users to Email/Password until the native plugin below is configured.

## Step 1 — Obtain Your Android Signing Fingerprints (Run Locally)
Never paste keystore passwords or private keys into source code or chat.

- **Debug keystore SHA-1 / SHA-256 (for testing APKs):**
  ```bash
  keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
  ```
- **Release keystore SHA-1 / SHA-256 (for direct signed APK):**
  ```bash
  keytool -list -v -keystore /path/to/your-release.jks -alias <YOUR_ALIAS>
  ```
- **Google Play App Signing SHA-1 / SHA-256 (if publishing on Play Store):**
  Copy from **Play Console → Setup → App integrity → App signing key certificate**.

## Step 2 — Register the Android App in Firebase Console
1. Open **Firebase Console → Project `electric-carving-dtpdm` → Project settings → General**.
2. Click **Add app → Android**.
3. Set Android package name to **`in.dukaanmanager.app`**.
4. Add both your **SHA-1** and **SHA-256** fingerprints (debug + release + Play App Signing).
5. Download **`google-services.json`** and place it at:
   `android/app/google-services.json` (confirm whether you want it gitignored if your repo is public).
6. In **Firebase Console → Authentication → Sign-in method**, confirm **Google** is enabled.

## Step 3 — Install & Wire the Capacitor Native Plugin (When Ready to Build APK)
Run on your local build machine (JDK + Android SDK required):
```bash
npm install @capacitor-firebase/authentication
npx cap sync android
```
Then register the native handler once at app startup (for example, in `src/main.tsx`), passing the credential returned by the plugin to Firebase Auth (`GoogleAuthProvider.credential(idToken)` → `signInWithCredential(auth, credential)`) via:
```ts
import { registerNativeGoogleSignIn } from './lib/nativeAuth';
```
Keep `google-services.json` out of client logs and do **not** embed any OAuth **client secret** in the APK or frontend bundle.

## Step 4 — Firebase Browser API Key Restrictions (Google Cloud Console)
Firebase web `apiKey` values in `firebase-applet-config.json` are public client identifiers, not private server secrets. Still, before public launch you should restrict the Browser API key in **Google Cloud Console → APIs & Services → Credentials**:
1. **Application restrictions → Websites (HTTP referrers):** Allow only your production domains, Firebase Hosting/auth domain (`electric-carving-dtpdm.firebaseapp.com`), and your approved preview URLs.
2. **API restrictions:** Restrict the key strictly to the Firebase APIs the app uses (Firebase Authentication / Identity Toolkit, Token Service, Cloud Firestore, Firebase Installations).
3. **Android Key (if separate key is issued via `google-services.json`):** Restrict by **Android apps** using package `in.dukaanmanager.app` + your SHA-1 fingerprint(s).
4. **Never** put `GEMINI_API_KEY` in the Android app, `VITE_*` variables, or public API-key lists.
