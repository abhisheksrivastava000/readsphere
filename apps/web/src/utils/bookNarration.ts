import { useCallback, useEffect, useRef, useState } from 'react';
import { apiJson, authenticatedFetch, responseError } from './apiClient';

export type AudioChapter = { label: string; start: number };

type BookNarrationStatus = {
  status: 'NONE' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';
  ready: boolean;
  configured: boolean;
  audioUrl: string | null;
  chapters?: AudioChapter[] | null;
};

export type LoadedBookNarration = { blob: Blob; chapters: AudioChapter[] };

const POLL_ATTEMPTS = 20;
const POLL_DELAY_MS = 2_000;
const RATES = [0.75, 1, 1.25, 1.5, 2];
const RATE_KEY = 'readsphere-narration-rate';

const positionKey = (bookId: string) => `readsphere-narration-pos-${bookId}`;

function savedRate() {
  const value = Number(window.localStorage.getItem(RATE_KEY)) || 1;
  return RATES.includes(value) ? value : 1;
}

export function formatAudioTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export async function loadBookNarrationAudio(bookId: string, isCancelled: () => boolean): Promise<LoadedBookNarration | null> {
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
    const blob = await response.blob();
    const chapters = (status.chapters ?? []).filter(
      (chapter) => chapter && typeof chapter.label === 'string' && Number.isFinite(chapter.start) && chapter.start >= 0,
    );
    return { blob, chapters };
  } catch {
    // Use the browser voice when stored audio is not available.
    return null;
  }
}

export function useBookNarrationPlayer(bookId: string, onError: (message: string) => void) {
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [chapters, setChapters] = useState<AudioChapter[]>([]);
  const [rate, setRate] = useState(savedRate);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const requestRef = useRef(0);
  const audioBookRef = useRef(bookId);
  const errorRef = useRef(onError);
  errorRef.current = onError;

  const release = useCallback((save: boolean) => {
    const audio = audioRef.current;
    if (save && audio && audioBookRef.current) {
      window.localStorage.setItem(positionKey(audioBookRef.current), String(audio.currentTime));
    }
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      audio.onloadedmetadata = null;
      audio.onplay = null;
      audio.onpause = null;
      audio.pause();
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  useEffect(() => {
    requestRef.current += 1;
    release(true);
    setLoading(false);
    setActive(false);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setChapters([]);
    return () => {
      requestRef.current += 1;
      release(true);
    };
  }, [bookId, release]);

  const start = useCallback(async () => {
    const request = ++requestRef.current;
    release(true);
    setLoading(true);
    const blob = await loadBookNarrationAudio(bookId, () => request !== requestRef.current);
    if (request !== requestRef.current) return true;
    setLoading(false);
    if (!blob) return false;
    audioBookRef.current = bookId;
    setChapters(blob.chapters);
    const url = URL.createObjectURL(blob.blob);
    urlRef.current = url;
    const audio = new Audio(url);
    audioRef.current = audio;
    const nextRate = savedRate();
    audio.playbackRate = nextRate;
    setRate(nextRate);
    setCurrentTime(0);
    setDuration(0);
    audio.onloadedmetadata = () => {
      if (audioRef.current !== audio) return;
      const total = Number.isFinite(audio.duration) ? audio.duration : 0;
      setDuration(total);
      const saved = Number(window.localStorage.getItem(positionKey(bookId))) || 0;
      if (saved > 0 && (!total || saved < total - 2)) {
        audio.currentTime = saved;
        setCurrentTime(saved);
      }
    };
    audio.ontimeupdate = () => {
      if (audioRef.current !== audio) return;
      setCurrentTime(audio.currentTime);
      window.localStorage.setItem(positionKey(bookId), String(audio.currentTime));
    };
    audio.onplay = () => { if (audioRef.current === audio) setPlaying(true); };
    audio.onpause = () => { if (audioRef.current === audio) setPlaying(false); };
    audio.onended = () => {
      if (audioRef.current !== audio) return;
      window.localStorage.removeItem(positionKey(bookId));
      release(false);
      setActive(false);
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setChapters([]);
    };
    audio.onerror = () => {
      if (audioRef.current !== audio) return;
      release(false);
      setActive(false);
      setPlaying(false);
      setChapters([]);
      errorRef.current('Stored narration could not be played.');
    };
    setActive(true);
    setPlaying(true);
    try {
      await audio.play();
    } catch {
      if (audioRef.current === audio) {
        release(false);
        setActive(false);
        setPlaying(false);
        errorRef.current('The browser blocked playback. Press Read aloud again to start.');
      }
    }
    return true;
  }, [bookId, release]);

  const stop = useCallback(() => {
    requestRef.current += 1;
    release(true);
    setLoading(false);
    setActive(false);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setChapters([]);
  }, [release]);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => {
        if (audioRef.current !== audio) return;
        release(false);
        setActive(false);
        setPlaying(false);
        errorRef.current('Playback could not continue. Press Read aloud again to start.');
      });
    } else {
      audio.pause();
    }
  }, [release]);

  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) ? audio.duration : 0;
    const next = Math.min(max, Math.max(0, time));
    audio.currentTime = next;
    setCurrentTime(next);
    window.localStorage.setItem(positionKey(audioBookRef.current), String(next));
  }, []);

  const skip = useCallback((seconds: number) => {
    seek((audioRef.current?.currentTime ?? 0) + seconds);
  }, [seek]);

  const cycleRate = useCallback(() => {
    const next = RATES[(RATES.indexOf(savedRate()) + 1) % RATES.length];
    window.localStorage.setItem(RATE_KEY, String(next));
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }, []);

  return { loading, active, playing, currentTime, duration, chapters, rate, start, stop, toggle, seek, skip, cycleRate };
}
