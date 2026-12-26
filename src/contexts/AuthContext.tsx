import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, onSnapshot, setDoc, writeBatch } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { signInWithGooglePlatform } from '../lib/nativeAuth';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { AppSettings, Shop, UserProfile } from '../types/models';

interface AuthContextValue {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  shop: Shop | null;
  appSettings: AppSettings | null;
  loading: boolean;
  authError: string | null;
  dataVersion: number;
  bumpDataVersion: () => void;
  signInWithGoogle: () => Promise<void>;
  signUp: (email: string, password: string, ownerName: string, phone: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  createShop: (input: {
    shopName: string;
    ownerName: string;
    phone: string;
    address: string;
    gstEnabled: boolean;
    gstin: string;
    defaultGstPercent: number;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function createInitialUserProfile(
  user: User,
  fallbackName?: string,
  fallbackPhone?: string
): Promise<void> {
  const userRef = doc(db, 'users', user.uid);
  const now = Date.now();
  const profile: UserProfile = {
    id: user.uid,
    email: (user.email || '').slice(0, 200),
    ownerName: (fallbackName || user.displayName || 'Shop Owner').trim().slice(0, 120),
    phone: (fallbackPhone || '').trim().slice(0, 20),
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(userRef, profile);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const activeUidRef = useRef<string | null>(null);
  const creatingProfileRef = useRef<string | null>(null);
  const pendingSignupMetaRef = useRef<{ ownerName?: string; phone?: string }>({});

  const bumpDataVersion = () => setDataVersion((v) => v + 1);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    let unsubShop: (() => void) | null = null;
    let unsubSettings: (() => void) | null = null;
    let activeShopId: string | null = null;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        unsubProfile?.();
        unsubShop?.();
        unsubSettings?.();
        unsubProfile = null;
        unsubShop = null;
        unsubSettings = null;
        activeUidRef.current = null;
        activeShopId = null;
        creatingProfileRef.current = null;
        setUserProfile(null);
        setShop(null);
        setAppSettings(null);
        setLoading(false);
        return;
      }

      // Skip tearing down active listeners on token refresh for the same user
      if (activeUidRef.current === user.uid && unsubProfile) {
        return;
      }

      unsubProfile?.();
      unsubShop?.();
      unsubSettings?.();
      activeShopId = null;
      activeUidRef.current = user.uid;
      setLoading(true);

      const userRef = doc(db, 'users', user.uid);
      unsubProfile = onSnapshot(
        userRef,
        (snap) => {
          if (!snap.exists()) {
            // Avoid double creation on initial empty snapshot
            if (creatingProfileRef.current !== user.uid) {
              creatingProfileRef.current = user.uid;
              const meta = pendingSignupMetaRef.current;
              pendingSignupMetaRef.current = {};
              createInitialUserProfile(user, meta.ownerName, meta.phone).catch((err) => {
                creatingProfileRef.current = null;
                setAuthError(err instanceof Error ? err.message : 'Could not create user profile.');
                setLoading(false);
              });
            }
            return;
          }

          const profile = snap.data() as UserProfile;
          setUserProfile(profile);

          const nextShopId = profile.shopId || null;
          if (!nextShopId) {
            unsubShop?.();
            unsubSettings?.();
            unsubShop = null;
            unsubSettings = null;
            activeShopId = null;
            setShop(null);
            setAppSettings(null);
            setLoading(false);
            return;
          }

          if (activeShopId === nextShopId && unsubShop) {
            return;
          }

          unsubShop?.();
          unsubSettings?.();
          activeShopId = nextShopId;

          const shopRef = doc(db, 'shops', nextShopId);
          unsubShop = onSnapshot(
            shopRef,
            (shopSnap) => {
              setShop(shopSnap.exists() ? (shopSnap.data() as Shop) : null);
              setLoading(false);
            },
            (error) => {
              console.error('Shop listener error:', error);
              setAuthError(error.message);
              setLoading(false);
            }
          );

          const settingsRef = doc(db, 'app_settings', nextShopId);
          unsubSettings = onSnapshot(
            settingsRef,
            (setSnap) => {
              setAppSettings(setSnap.exists() ? (setSnap.data() as AppSettings) : null);
            },
            (error) => {
              console.error('Settings listener error:', error);
            }
          );
        },
        (error) => {
          console.error('Profile listener error:', error);
          setAuthError(error.message);
          setLoading(false);
        }
      );
    });

    return () => {
      unsubAuth();
      unsubProfile?.();
      unsubShop?.();
      unsubSettings?.();
    };
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    await signInWithGooglePlatform();
  };

  const signUp = async (email: string, password: string, ownerName: string, phone: string) => {
    setAuthError(null);
    pendingSignupMetaRef.current = { ownerName, phone };
    await createUserWithEmailAndPassword(auth, email.trim(), password);
  };

  const login = async (email: string, password: string) => {
    setAuthError(null);
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const logout = async () => {
    await signOut(auth);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const createShop: AuthContextValue['createShop'] = async (input) => {
    if (!firebaseUser) throw new Error('Please sign in first.');
    const shopId = `shop_${firebaseUser.uid.slice(0, 16)}_${Date.now()}`;
    const now = Date.now();
    const safeGst = Number.isFinite(input.defaultGstPercent)
      ? Math.min(28, Math.max(0, input.defaultGstPercent))
      : 0;

    const batch = writeBatch(db);

    const newShop: Shop = {
      id: shopId,
      shopId,
      ownerUid: firebaseUser.uid,
      shopName: input.shopName.trim().slice(0, 160),
      ownerName: input.ownerName.trim().slice(0, 120),
      phone: input.phone.trim().slice(0, 20),
      address: input.address.trim().slice(0, 400),
      logoUrl: '',
      gstEnabled: input.gstEnabled,
      gstin: input.gstin.trim().toUpperCase().slice(0, 24),
      defaultGstPercent: input.gstEnabled ? safeGst : 0,
      currencySymbol: '₹',
      billPrefix: 'DM',
      lastBillSequence: 0,
      lastPurchaseSequence: 0,
      createdAtMs: now,
      updatedAtMs: now,
    };

    const defaultSettings: AppSettings = {
      id: shopId,
      shopId,
      ownerUid: firebaseUser.uid,
      theme: 'dark',
      language: 'hinglish',
      voiceName: '',
      voiceRate: 1,
      lowStockNotifications: true,
      allowNegativeStock: false,
      invoiceFooterNote: 'Thank you for shopping with us!',
      createdAtMs: now,
      updatedAtMs: now,
    };

    batch.set(doc(db, 'shops', shopId), newShop);
    batch.set(doc(db, 'app_settings', shopId), defaultSettings);
    batch.update(doc(db, 'users', firebaseUser.uid), {
      shopId,
      ownerName: newShop.ownerName,
      phone: newShop.phone,
      updatedAtMs: now,
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}`);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        userProfile,
        shop,
        appSettings,
        loading,
        authError,
        dataVersion,
        bumpDataVersion,
        signInWithGoogle,
        signUp,
        login,
        logout,
        resetPassword,
        createShop,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
