import { useCallback, useEffect, useRef, useState } from 'react';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export function useAutoSave(key: string, enabled: boolean, save: () => Promise<void>, delay = 900) {
  const saveRef = useRef(save);
  saveRef.current = save;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const initial = useRef(true);
  const timer = useRef<number | null>(null);
  const dirty = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const generation = useRef(0);
  const mounted = useRef(true);

  const setSafeStatus = useCallback((next: AutoSaveStatus) => {
    if (mounted.current) setStatus(next);
  }, []);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const run = useCallback(() => {
    if (!enabledRef.current || !dirty.current) return chain.current;
    dirty.current = false;
    const gen = generation.current;
    const saveFn = saveRef.current;
    chain.current = chain.current.then(async () => {
      if (!enabledRef.current || gen !== generation.current) return;
      setSafeStatus('saving');
      try {
        await saveFn();
        setSafeStatus('saved');
      } catch {
        dirty.current = true;
        setSafeStatus('error');
      }
    });
    return chain.current;
  }, [setSafeStatus]);

  useEffect(() => {
    if (!enabled) return;
    if (initial.current) {
      initial.current = false;
      return;
    }
    dirty.current = true;
    setStatus('idle');
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void run();
    }, delay);
    return clearTimer;
  }, [key, enabled, delay, run, clearTimer]);

  useEffect(() => {
    if (enabled) return;
    clearTimer();
    dirty.current = false;
    initial.current = true;
    generation.current += 1;
    setStatus('idle');
  }, [enabled, clearTimer]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimer();
      if (enabledRef.current && dirty.current) {
        dirty.current = false;
        void saveRef.current().catch(() => undefined);
      }
      generation.current += 1;
    };
  }, [clearTimer]);

  const flush = useCallback(async () => {
    clearTimer();
    if (!enabledRef.current) {
      await chain.current;
      return !dirty.current;
    }
    if (dirty.current) await run();
    else await chain.current;
    return !dirty.current;
  }, [clearTimer, run]);

  const cancel = useCallback(() => {
    clearTimer();
    dirty.current = false;
    generation.current += 1;
  }, [clearTimer]);

  return { status, flush, cancel };
}
