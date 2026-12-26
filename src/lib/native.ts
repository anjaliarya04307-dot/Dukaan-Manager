import { useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function initNativeChrome(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (isNativeAndroid()) {
      await StatusBar.setBackgroundColor({ color: '#08090c' });
    }
  } catch {
    // Ignore unsupported status bar methods on older devices
  }
  try {
    await SplashScreen.hide({ fadeOutDuration: 220 });
  } catch {
    // Ignore splash hide errors if already dismissed
  }
}

/**
 * Handles the Android hardware/gesture Back button so users return to the
 * Dashboard before exiting the app.
 */
export function useAndroidBackButton(onBack: () => boolean): void {
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let active = true;
    const listenerPromise = App.addListener('backButton', ({ canGoBack }) => {
      if (!active) return;
      const handled = onBack();
      if (handled) return;
      if (canGoBack) {
        window.history.back();
      } else {
        void App.exitApp();
      }
    });

    return () => {
      active = false;
      void listenerPromise.then((handle) => handle.remove());
    };
  }, [onBack]);
}

/**
 * Tracks online/offline status across both web browsers and Capacitor Android.
 */
export function useNetworkStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    let mounted = true;
    const handleOnline = () => mounted && setIsOnline(true);
    const handleOffline = () => mounted && setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let removeNative: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      void Network.getStatus()
        .then((status) => {
          if (mounted) setIsOnline(status.connected);
        })
        .catch(() => {});

      const subPromise = Network.addListener('networkStatusChange', (status) => {
        if (mounted) setIsOnline(status.connected);
      });
      removeNative = () => {
        void subPromise.then((h) => h.remove());
      };
    }

    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      removeNative?.();
    };
  }, []);

  return isOnline;
}
