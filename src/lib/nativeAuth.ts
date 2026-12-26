import { signInWithPopup, type UserCredential } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { isNativeAndroid } from './native';

export type NativeGoogleSignInHandler = () => Promise<UserCredential>;

let registeredNativeHandler: NativeGoogleSignInHandler | null = null;

/**
 * Registers a native Capacitor Google Sign-In handler once the Android project
 * is configured with google-services.json, SHA-1/SHA-256 fingerprints, and a
 * native auth plugin (e.g., @capacitor-firebase/authentication).
 */
export function registerNativeGoogleSignIn(handler: NativeGoogleSignInHandler): void {
  registeredNativeHandler = handler;
}

export function isNativeGoogleSignInAvailable(): boolean {
  if (!isNativeAndroid()) return true;
  return registeredNativeHandler !== null;
}

/**
 * Platform-aware Google Sign-In:
 * - On web/PWA: uses standard Firebase signInWithPopup.
 * - On Capacitor Android: uses the registered native plugin handler when configured,
 *   or throws a clear message directing the user to Email/Password login (because
 *   embedded Android WebViews block OAuth popup login with disallowed_useragent).
 */
export async function signInWithGooglePlatform(): Promise<UserCredential> {
  if (!isNativeAndroid()) {
    return signInWithPopup(auth, googleProvider);
  }
  if (registeredNativeHandler) {
    return registeredNativeHandler();
  }
  throw new Error(
    'Google Sign-In inside the Android app requires native setup (google-services.json and SHA-1/SHA-256). Please sign in using Email and Password for now.'
  );
}
