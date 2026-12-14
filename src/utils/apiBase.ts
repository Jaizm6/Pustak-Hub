import { Capacitor } from '@capacitor/core';

export const AI_SERVER_REQUIRED_MESSAGE = 'AI features need a server URL';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export function isAiServerUnavailable(): boolean {
  return !API_BASE_URL && Capacitor.isNativePlatform();
}
