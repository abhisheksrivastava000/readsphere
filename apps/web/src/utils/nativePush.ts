import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { apiJson } from './apiClient';

export type NativePushStatus = 'unsupported' | 'off' | 'denied' | 'enabled';

let listenersAttached = false;
let token: string | null = null;
let savedToken: string | null = null;
let tokenRequest: Promise<string> | null = null;
let finishRegistration: { resolve: (value: string) => void; reject: (error: Error) => void } | null = null;

export function nativePushSupported() {
  return Capacitor.isNativePlatform();
}

async function ensureListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  await PushNotifications.addListener('registration', (event) => {
    token = event.value;
    finishRegistration?.resolve(event.value);
    finishRegistration = null;
  });
  await PushNotifications.addListener('registrationError', (error) => {
    finishRegistration?.reject(new Error(error.error || 'Could not register for notifications.'));
    finishRegistration = null;
  });
}

async function registerForToken(): Promise<string> {
  await ensureListeners();
  return new Promise<string>((resolve, reject) => {
    finishRegistration = { resolve, reject };
    PushNotifications.register().catch((cause: unknown) => {
      finishRegistration = null;
      reject(cause instanceof Error ? cause : new Error('Could not register for notifications.'));
    });
  });
}

function requestToken(): Promise<string> {
  if (token) return Promise.resolve(token);
  if (!tokenRequest) {
    tokenRequest = registerForToken().finally(() => { tokenRequest = null; });
  }
  return tokenRequest;
}

async function saveToken(value: string) {
  if (savedToken === value) return;
  savedToken = value;
  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
  try {
    await apiJson('/me/reminder/devices', { method: 'POST', body: JSON.stringify({ token: value, platform }) });
  } catch (error) {
    if (savedToken === value) savedToken = null;
    throw error;
  }
}

export async function nativePushStatus(): Promise<NativePushStatus> {
  if (!nativePushSupported()) return 'unsupported';
  try {
    const permission = await PushNotifications.checkPermissions();
    if (permission.receive === 'denied') return 'denied';
    if (permission.receive === 'granted' && token) return 'enabled';
    return 'off';
  } catch {
    return 'off';
  }
}

export async function syncNativePush() {
  if (!nativePushSupported()) return;
  const permission = await PushNotifications.checkPermissions();
  if (permission.receive !== 'granted') return;
  await saveToken(await requestToken());
}

export async function enableNativePush() {
  if (!nativePushSupported()) throw new Error('App notifications are only available in the mobile app.');
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== 'granted') throw new Error('Notification permission was not granted.');
  await saveToken(await requestToken());
}

export function disableNativePush() {
  if (!nativePushSupported()) return Promise.resolve();
  const current = token;
  token = null;
  savedToken = null;
  // Start the server delete first, while the session token is still present.
  const removal = current
    ? apiJson('/me/reminder/devices', { method: 'DELETE', body: JSON.stringify({ token: current }) }).catch(() => undefined)
    : Promise.resolve();
  const unregister = PushNotifications.unregister().catch(() => undefined);
  return Promise.all([removal, unregister]).then(() => undefined);
}
