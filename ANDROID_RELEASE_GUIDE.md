# Dukaan Manager — Android APK & AAB Release Guide

The Capacitor 8 Android project (`android/`) is configured with your approved branding:

- **App Name:** `Dukaan Manager`
- **Application ID (permanent):** `in.dukaanmanager.app`
- **Version:** `1.0.0` (`versionCode 1`)
- **Min / Target SDK:** Android 7.0 (`minSdk 24`) / Android 16 (`compileSdk 36`, `targetSdk 36`)
- **Assets:** DM + AI mic adaptive icons, round icons, and `#08090c` splash screens
- **Security:** `allowBackup="false"`, `usesCleartextTraffic="false"`, `webContentsDebuggingEnabled: false`, strict HTTPS CORS allowlist on the backend, and zero private API keys inside the APK.

> **Why no `.apk` file was generated inside AI Studio:** This build environment does not have Java/JDK, Android SDK, or Gradle installed. Run the commands below on a machine with **Android Studio** (or in CI/GitHub Actions) to compile the real binaries.

---

## 1. Prerequisites

1. Install **Android Studio** (latest stable) — includes JDK 21, Android SDK 36, and Gradle support.
2. Install **Node.js 22+** and run `npm install`.
3. Set your deployed HTTPS backend URL before syncing so the Android APK can reach **BETU AI**:

```bash
export VITE_API_BASE_URL="https://YOUR_DEPLOYED_BACKEND_URL"
npm run build
npx cap sync android
```

> Make sure your backend server's `ALLOWED_ORIGINS` (or `APP_URL`) includes your production HTTPS origin; `https://localhost` (Capacitor Android) is already allowed by default.

---

## 2. Build the Debug APK (Initial Testing)

Option A — Command Line:

```bash
cd android
./gradlew assembleDebug
```

Option B — Android Studio:
1. Run `npm run cap:open:android`.
2. Choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

**Output path:**
`android/app/build/outputs/apk/debug/app-debug.apk`

Install on a connected Android phone via USB debugging:
```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

---

## 3. Secure Release Signing Setup (Do BEFORE Building Release APK/AAB)

Never commit keystores or passwords to Git. `android/keystore.properties`, `*.jks`, `*.keystore`, `*.apk`, and `*.aab` are already excluded in `.gitignore`.

1. Generate a permanent release/upload keystore (back this file and its passwords up safely in a password manager — if lost, you cannot update the same app):

```bash
keytool -genkey -v \
  -keystore ~/dukaan-manager-release.jks \
  -alias dukaan-manager \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```

2. Copy `android/keystore.properties.example` to `android/keystore.properties` and fill in your local path and passwords (or supply `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` as CI secrets).

3. Verify your SHA-1 / SHA-256 fingerprint for Firebase Console (needed if you later enable native Google Sign-In):

```bash
keytool -list -v -keystore ~/dukaan-manager-release.jks -alias dukaan-manager
```

---

## 4. Build the Signed Release APK & Play Store AAB

```bash
cd android
# Signed Release APK (direct website download)
./gradlew assembleRelease

# Signed Android App Bundle (Google Play Store)
./gradlew bundleRelease
```

**Output paths:**
- Signed Release APK: `android/app/build/outputs/apk/release/app-release.apk`
- Signed App Bundle: `android/app/build/outputs/bundle/release/app-release.aab`

Verify APK signature before sharing:
```bash
apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
```

---

## 5. Pre-Release Device Checklist (Important Blockers)

1. **Google Sign-In in WebView:** Firebase `signInWithPopup` is blocked by Google inside embedded Android WebViews (`disallowed_useragent`). Email/Password sign-in, registration, and password reset work directly in the APK. To enable **Continue with Google** inside the native APK, add `@capacitor-firebase/authentication` (or native Credential Manager), place `google-services.json` in `android/app/`, and register your release SHA-1 and SHA-256 fingerprints in Firebase Console.
2. **BETU AI Voice Input:** `RECORD_AUDIO` is declared in `AndroidManifest.xml`, and typing always works. Test `SpeechRecognition` on target Android phones (devices without Google Speech Services may only support typed input).
3. **Firebase API Key Restrictions:** In Google Cloud Console, restrict the public Firebase Web API key to your web domain(s) and Android app (`in.dukaanmanager.app` + SHA-1) before public distribution.
4. **Subscriptions / Payments:** No paid subscription checkout or payment gateway exists yet (the Settings *Standard / Premium* switch is a local visual preview only). For Google Play Store distribution of digital subscriptions, use **Google Play Billing** with server-side purchase verification.

---

## 6. Direct APK Distribution Plan

1. Host the signed `app-release.apk` on HTTPS storage (e.g., Cloud Storage / Firebase Hosting / GitHub Releases) with a clean download page.
2. Publish the APK SHA-256 checksum (`sha256sum app-release.apk`) and version number (`v1.0.0`) on the download page so users can verify integrity.
3. On Android phones, users tap the link, allow **"Install unknown apps"** for their browser once, and install `Dukaan Manager`.
4. To release updates, bump `versionCode` (integer +1) and `versionName` in `android/app/build.gradle`, sign with the **exact same keystore**, and replace the download link.

---

## 7. Google Play Store Publishing Requirements

- Google Play Console developer account + identity verification.
- Upload the signed **`.aab`** (`app-release.aab`) with Play App Signing enabled.
- Privacy Policy URL (covering Firebase Auth, Firestore business records, microphone usage for BETU AI voice queries, and Gemini processing).
- **Data Safety** declaration form + **Account Deletion** flow/URL (mandatory for apps with account creation).
- Store assets: 512×512 PNG icon, 1024×500 feature graphic, and phone screenshots.
- Content rating questionnaire + target audience declaration.
- Closed testing requirement for new personal Play Console accounts (12+ testers opted in for 14 continuous days before production access).
