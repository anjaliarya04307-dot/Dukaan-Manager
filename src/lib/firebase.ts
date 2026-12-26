import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
  type FirestoreLocalCache,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

function createLocalCache(): FirestoreLocalCache {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return memoryLocalCache();
  }
  try {
    return persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    });
  } catch {
    return memoryLocalCache();
  }
}

function createFirestoreInstance(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  try {
    return initializeFirestore(
      app,
      {
        localCache: createLocalCache(),
        ignoreUndefinedProperties: true,
        ...(typeof window !== 'undefined' ? { experimentalForceLongPolling: true } : {}),
      },
      databaseId
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const db = createFirestoreInstance();

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
