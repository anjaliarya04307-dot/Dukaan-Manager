import { Capacitor } from '@capacitor/core';

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';

function normalizeApiBase(raw: string): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const isLocalDev =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '10.0.2.2';
    if (parsed.protocol !== 'https:' && !(isLocalDev && parsed.protocol === 'http:')) {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export const API_BASE_URL = normalizeApiBase(RAW_API_BASE);

/**
 * Resolves relative `/api/...` routes so they work both on the hosted web app
 * and inside the packaged Capacitor Android APK (which runs on `https://localhost`).
 */
export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) {
    throw new Error('API path must start with "/".');
  }
  if (API_BASE_URL) {
    return `${API_BASE_URL}${path}`;
  }
  if (Capacitor.isNativePlatform()) {
    throw new Error(
      'BETU AI server URL is not configured in this Android build. Set VITE_API_BASE_URL to your deployed Dukaan Manager HTTPS server before building the APK.'
    );
  }
  return path;
}
