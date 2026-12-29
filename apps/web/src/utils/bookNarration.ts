import { apiJson, authenticatedFetch, responseError } from './apiClient';

type BookNarrationStatus = {
  status: 'NONE' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';
  ready: boolean;
  configured: boolean;
  audioUrl: string | null;
};

const POLL_ATTEMPTS = 20;
const POLL_DELAY_MS = 2_000;
const RATES = [0.75, 1, 1.25, 1.5, 2];

export type StoredAudioHandle = {
  stop: () => void;
  play: () => Promise<boolean>;
};

export async function loadBookNarrationAudio(bookId: string, isCancelled: () => boolean): Promise<Blob | null> {
  try {
    const path = `/narration/books/${encodeURIComponent(bookId)}`;
    let status = await apiJson<BookNarrationStatus>(path);
    if (!status.ready && status.configured) {
      status = await apiJson<BookNarrationStatus>(path, { method: 'POST' });
      for (let attempt = 0; attempt < POLL_ATTEMPTS && (status.status === 'QUEUED' || status.status === 'PROCESSING'); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_DELAY_MS));
        if (isCancelled()) return null;
        status = await apiJson<BookNarrationStatus>(path);
      }
    }
    if (isCancelled() || !status.ready || !status.audioUrl) return null;
    const response = await authenticatedFetch(status.audioUrl);
    if (!response.ok) throw new Error(await responseError(response));
    return await response.blob();
  } catch {
    // Use the browser voice when stored audio is not available.
    return null;
  }
}

export function startStoredAudio(blob: Blob, handlers: { onEnded: () => void; onError: () => void }): StoredAudioHandle {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  const savedRate = Number(window.localStorage.getItem('readsphere-narration-rate')) || 1;
  audio.playbackRate = RATES.includes(savedRate) ? savedRate : 1;
  let released = false;
  const stop = () => {
    if (released) return;
    released = true;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    URL.revokeObjectURL(url);
  };
  audio.onended = () => { if (!released) handlers.onEnded(); };
  audio.onerror = () => { if (!released) handlers.onError(); };
  return {
    stop,
    play: async () => {
      try {
        await audio.play();
        return true;
      } catch {
        stop();
        return false;
      }
    },
  };
}
