import { Capacitor } from '@capacitor/core';

export const AI_SERVER_REQUIRED_MESSAGE = 'AI features need a server URL';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
// NOTE: Client-embedded app token only deters casual abuse; never treat it as a strong secret.
const APP_TOKEN = (import.meta.env.VITE_APP_TOKEN || '').trim();

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export function apiHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (APP_TOKEN) {
    headers['X-App-Token'] = APP_TOKEN;
  }
  return headers;
}

export function isAiServerUnavailable(): boolean {
  return !API_BASE_URL && Capacitor.isNativePlatform();
}
