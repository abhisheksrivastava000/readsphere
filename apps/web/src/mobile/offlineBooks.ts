import { apiJson } from '../utils/apiClient';

export type OfflineProgress = { position: string; percent: number };

const PENDING_PROGRESS_KEY = 'readsphere-offline-progress';

function readPendingMap(): Record<string, OfflineProgress> {
  try {
    const raw = window.localStorage.getItem(PENDING_PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, OfflineProgress>) : {};
  } catch {
    return {};
  }
}

function writePendingMap(map: Record<string, OfflineProgress>) {
  window.localStorage.setItem(PENDING_PROGRESS_KEY, JSON.stringify(map));
}

export function getPendingProgress(bookId: string): OfflineProgress | null {
  return readPendingMap()[bookId] ?? null;
}

export function savePendingProgress(bookId: string, progress: OfflineProgress) {
  const map = readPendingMap();
  map[bookId] = progress;
  writePendingMap(map);
}

export function clearPendingProgress(bookId: string) {
  const map = readPendingMap();
  delete map[bookId];
  writePendingMap(map);
}

export async function flushPendingProgress(): Promise<void> {
  const map = readPendingMap();
  for (const [bookId, progress] of Object.entries(map)) {
    try {
      await apiJson(`/me/progress/${encodeURIComponent(bookId)}`, {
        method: 'PUT',
        body: JSON.stringify(progress),
      });
      clearPendingProgress(bookId);
    } catch {
      return;
    }
  }
}

export type OfflineBook = {
  bookId: string;
  title: string;
  format: string;
  data: ArrayBuffer;
  savedAt: string;
};

const DB_NAME = 'readsphere-offline';
const STORE = 'books';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline storage is not available on this device.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'bookId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open offline storage.'));
  });
}

function runRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline storage request failed.'));
  });
}

export async function getOfflineBook(bookId: string): Promise<OfflineBook | null> {
  const db = await openDb();
  try {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const record = await runRequest(store.get(bookId));
    return (record as OfflineBook | undefined) ?? null;
  } finally {
    db.close();
  }
}

export async function saveOfflineBook(input: { bookId: string; title: string; format: string; data: ArrayBuffer }): Promise<void> {
  const db = await openDb();
  try {
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    const record: OfflineBook = { ...input, data: input.data.slice(0), savedAt: new Date().toISOString() };
    await runRequest(store.put(record));
  } finally {
    db.close();
  }
}

export async function listOfflineBookIds(): Promise<string[]> {
  const db = await openDb();
  try {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const keys = await runRequest(store.getAllKeys());
    return keys.map((key) => String(key));
  } finally {
    db.close();
  }
}

export async function removeOfflineBook(bookId: string): Promise<void> {
  const db = await openDb();
  try {
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    await runRequest(store.delete(bookId));
  } finally {
    db.close();
  }
}
