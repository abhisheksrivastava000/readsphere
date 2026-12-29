import { apiJson } from './apiClient';

const SW_PATH = '/push-sw.js';

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

export function browserSupportsPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function pushRegistration() {
  return navigator.serviceWorker.register(SW_PATH);
}

export async function currentPushSubscription() {
  if (!browserSupportsPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration(SW_PATH);
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function subscribeToPush(publicKey: string) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');
  const registration = await pushRegistration();
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  try {
    await apiJson('/me/reminder/push', {
      method: 'POST',
      body: JSON.stringify(subscription.toJSON()),
    });
  } catch (cause) {
    await subscription.unsubscribe();
    throw cause;
  }
}

export async function unsubscribeFromPush() {
  const subscription = await currentPushSubscription();
  if (!subscription) return;
  await apiJson('/me/reminder/push', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  await subscription.unsubscribe();
}
