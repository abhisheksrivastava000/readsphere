import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Book as EpubBook, Rendition } from 'epubjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Icon } from '../components/Icon';
import type { DictionaryEntry } from '../components/DictionaryResult';
import { NarrationPlayer } from '../components/NarrationPlayer';
import { apiJson, authenticatedFetch, responseError } from '../utils/apiClient';
import { useBookNarrationPlayer } from '../utils/bookNarration';
import { flattenEpubToc, getPdfSelectionInStage, getReaderSelection, isEpubCfi, type EpubTocItem, type ReaderSelection } from '../utils/readerSelection';
import { MobilePdfPage, MobilePdfThumb } from './MobileReaderPdf';
import { ReaderSettingsPanel, SelectionSheet } from './MobileReaderSheets';
import { flushPendingProgress, getOfflineBook, getPendingProgress, removeOfflineBook, saveOfflineBook, savePendingProgress } from './offlineBooks';

export type MobileReaderBook = {
  id: string;
  title: string;
  author: string;
  files: { id: string; format: string }[];
};

type ReaderFormat = 'EPUB' | 'PDF';
type ReaderTheme = 'light' | 'sepia' | 'dark';
type ReaderFont = 'serif' | 'sans' | 'dyslexia';
type PageMode = 'single' | 'double';

const EPUB_THEMES: Record<ReaderTheme, { color: string; background: string }> = {
  light: { color: '#343b32', background: '#fdfaf3' },
  sepia: { color: '#433829', background: '#f5ecd8' },
  dark: { color: '#e5e1d8', background: '#171a17' },
};

const FONT_STACKS: Record<ReaderFont, string> = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  dyslexia: 'Verdana, "Atkinson Hyperlegible", Tahoma, sans-serif',
};

function registerEpubThemes(rendition: Rendition, font: ReaderFont, lineSpacing: number) {
  const lineHeight = String(lineSpacing);
  const bodyBase = {
    padding: '16px 18px',
    'line-height': lineHeight,
    'font-family': FONT_STACKS[font],
    'overflow-wrap': 'break-word',
    'letter-spacing': font === 'dyslexia' ? '0.04em' : 'normal',
    'word-spacing': font === 'dyslexia' ? '0.12em' : 'normal',
  };
  (['light', 'sepia', 'dark'] as ReaderTheme[]).forEach((name) => {
    const palette = EPUB_THEMES[name];
    rendition.themes.register(`m-${name}`, {
      body: { ...bodyBase, color: palette.color, background: palette.background },
      p: { 'line-height': lineHeight },
      a: name === 'dark' ? { color: '#9ec7a8' } : { color: '#3f6a4d' },
      img: { 'max-width': '100% !important', 'height': 'auto !important' },
    });
  });
}

export default function MobileReader({ book, onClose, onOpenWeb, darkMode = false }: {
  book: MobileReaderBook;
  onClose: () => void;
  onOpenWeb?: () => void;
  darkMode?: boolean;
}) {
  const format: ReaderFormat | undefined = book.files.some((file) => file.format === 'EPUB')
    ? 'EPUB'
    : book.files.some((file) => file.format === 'PDF') ? 'PDF' : undefined;
  const readerRootRef = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResult, setSearchResult] = useState<{
    passages: { id: string; kind: 'HIGHLIGHT' | 'QUOTE'; bookTitle: string; text: string }[];
    notes: { id: string; title: string; subtitle: string; bookTitle: string | null }[];
  } | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const epubContainerRef = useRef<HTMLDivElement>(null);
  const pdfStageRef = useRef<HTMLDivElement>(null);
  const pdfDocumentRef = useRef<PDFDocumentProxy | null>(null);
  const epubBookRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const epubCfiRef = useRef('');
  const saveTimerRef = useRef<number | null>(null);
  const pendingProgressRef = useRef<{ position: string; percent: number } | null>(null);
  const speechRunRef = useRef(0);
  const speechCompletionRef = useRef<(() => void) | null>(null);
  const wordLookupRequestRef = useRef(0);
  const assistantRequestRef = useRef(0);

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noAccess, setNoAccess] = useState(false);
  const [bookmarked, setBookmarked] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfCount, setPdfCount] = useState(0);
  const [epubPercent, setEpubPercent] = useState(0);
  const [epubLocation, setEpubLocation] = useState(0);
  const [epubTotal, setEpubTotal] = useState(0);
  const [epubToc, setEpubToc] = useState<EpubTocItem[]>([]);
  const [epubCurrentHref, setEpubCurrentHref] = useState('');
  const [stageWidth, setStageWidth] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [fontSize, setFontSize] = useState(100);
  const [theme, setTheme] = useState<ReaderTheme>(darkMode ? 'dark' : 'light');
  const [font, setFont] = useState<ReaderFont>('serif');
  const [lineSpacing, setLineSpacing] = useState(1.75);
  const [zoom, setZoom] = useState(100);
  const [pageMode, setPageMode] = useState<PageMode>('single');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [selectionMessage, setSelectionMessage] = useState('');
  const [wordEntry, setWordEntry] = useState<DictionaryEntry | null>(null);
  const [wordLoading, setWordLoading] = useState(false);
  const [wordError, setWordError] = useState('');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantQuestion, setAssistantQuestion] = useState('');
  const [assistantAnswer, setAssistantAnswer] = useState('');
  const [assistantError, setAssistantError] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [resizeTick, setResizeTick] = useState(0);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const offlineDataRef = useRef<ArrayBuffer | null>(null);
  const narration = useBookNarrationPlayer(book.id, (message) => setNotice(message));

  const queueProgress = useCallback((position: string, percent: number) => {
    pendingProgressRef.current = { position, percent };
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const pending = pendingProgressRef.current;
      pendingProgressRef.current = null;
      saveTimerRef.current = null;
      if (!pending) return;
      void apiJson(`/me/progress/${encodeURIComponent(book.id)}`, {
        method: 'PUT',
        body: JSON.stringify(pending),
      }).catch(() => savePendingProgress(book.id, pending));
    }, 600);
  }, [book.id]);

  const saveEpubProgress = useCallback((cfi: string, percent: number) => {
    queueProgress(`cfi:${cfi}`, percent);
  }, [queueProgress]);

  const handlePdfError = useCallback((message: string) => setNotice(message), []);

  const toggleOffline = async () => {
    if (!offlineDataRef.current || !format) return;
    setOfflineBusy(true);
    try {
      if (offlineSaved) {
        await removeOfflineBook(book.id);
        setOfflineSaved(false);
        setNotice('Offline copy removed from this device.');
      } else {
        await saveOfflineBook({ bookId: book.id, title: book.title, format, data: offlineDataRef.current });
        setOfflineSaved(true);
        setNotice('Saved for offline reading on this device.');
      }
    } catch {
      setNotice('Could not save this book for offline reading.');
    } finally {
      setOfflineBusy(false);
    }
  };

  const resetWordLookup = useCallback(() => {
    wordLookupRequestRef.current += 1;
    setWordEntry(null);
    setWordError('');
    setWordLoading(false);
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(null);
    setSelectionMessage('');
    setAssistantOpen(false);
    setAssistantQuestion('');
    setAssistantAnswer('');
    setAssistantError('');
    assistantRequestRef.current += 1;
    setAssistantBusy(false);
    resetWordLookup();
    window.getSelection()?.removeAllRanges();
    const contents = renditionRef.current?.getContents() as unknown as { window: Window }[] | undefined;
    contents?.forEach((content) => content.window.getSelection()?.removeAllRanges());
  }, [resetWordLookup]);

  const captureSelection = useCallback((nextSelection: Selection | null, fallbackContext = '', overrideText = '') => {
    const details = getReaderSelection(nextSelection, fallbackContext);
    const text = overrideText || details?.text || '';
    if (!text) return;
    resetWordLookup();
    setSelection({
      text,
      context: fallbackContext || details?.context || text,
      hasParagraphContext: Boolean(fallbackContext) || Boolean(details?.hasParagraphContext),
      isWord: text.split(/\s+/).length === 1 && /^[\p{L}\p{N}'’-]+$/u.test(text),
    });
    setSelectionMessage('');
    setAssistantOpen(false);
    setAssistantQuestion('');
    setAssistantAnswer('');
    setAssistantError('');
    assistantRequestRef.current += 1;
    setAssistantBusy(false);
  }, [resetWordLookup]);

  const capturePdfSelection = useCallback(() => {
    window.setTimeout(() => {
      const active = window.getSelection();
      const details = getPdfSelectionInStage(pdfStageRef.current, active);
      if (!active || !details) return;
      captureSelection(active, details.context, details.text);
    }, 0);
  }, [captureSelection]);

  const lookupWord = async (rawWord: string) => {
    const term = rawWord.replace(/[.,!?;:]/g, '').trim();
    if (!term) return;
    const request = ++wordLookupRequestRef.current;
    setWordEntry(null);
    setWordError('');
    setWordLoading(true);
    try {
      const entry = await apiJson<DictionaryEntry>(`/dictionary/${encodeURIComponent(term)}`);
      if (request === wordLookupRequestRef.current) setWordEntry(entry);
    } catch (cause) {
      if (request === wordLookupRequestRef.current) setWordError(cause instanceof Error ? cause.message : 'Could not look up this word.');
    } finally {
      if (request === wordLookupRequestRef.current) setWordLoading(false);
    }
  };

  const savePassage = async (kind: 'highlight' | 'quote') => {
    if (!selection?.text.trim()) return;
    try {
      await apiJson('/me/passages', {
        method: 'POST',
        body: JSON.stringify({
          kind: kind === 'highlight' ? 'HIGHLIGHT' : 'QUOTE',
          text: selection.text,
          bookId: book.id,
          bookTitle: book.title,
          author: book.author,
          chapter: format === 'PDF' ? `Page ${pdfPage}` : 'Current reading position',
          color: 'sage',
        }),
      });
      setSelectionMessage(kind === 'highlight' ? 'Passage added to Highlights.' : 'Quote saved.');
    } catch (cause) {
      setSelectionMessage(cause instanceof Error ? cause.message : 'The selected passage could not be saved.');
    }
  };

  const askAssistant = async (question: string) => {
    const prompt = question.trim();
    if (!prompt || !selection || assistantBusy) return;
    const request = ++assistantRequestRef.current;
    setAssistantBusy(true);
    setAssistantError('');
    setAssistantAnswer('');
    try {
      const response = await authenticatedFetch('/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: selection.context.slice(0, 6000), question: prompt }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as { answer: string };
      if (request === assistantRequestRef.current) setAssistantAnswer(result.answer);
    } catch (cause) {
      if (request === assistantRequestRef.current) {
        setAssistantError(cause instanceof Error ? cause.message : 'The book companion could not answer right now.');
      }
    } finally {
      if (request === assistantRequestRef.current) setAssistantBusy(false);
    }
  };

  const stopReadAloud = useCallback(() => {
    speechRunRef.current += 1;
    speechCompletionRef.current?.();
    speechCompletionRef.current = null;
    window.speechSynthesis?.cancel();
    narration.stop();
    setIsSpeaking(false);
  }, [narration.stop]);

  useEffect(() => {
    let active = true;
    let locationsReady = false;
    setPhase('loading');
    setError('');
    setNotice('');
    setNoAccess(false);
    setPdfPage(1);
    setPdfCount(0);
    setEpubPercent(0);
    setEpubLocation(0);
    setEpubTotal(0);
    setEpubToc([]);
    setEpubCurrentHref('');
    setSidePanelOpen(false);
    setSelection(null);
    setSelectionMessage('');
    setWordEntry(null);
    setWordError('');
    setAssistantOpen(false);
    setAssistantAnswer('');
    setAssistantError('');
    epubCfiRef.current = '';

    const load = async () => {
      try {
        if (!format) throw new Error('This book has no readable file yet.');
        const pending = getPendingProgress(book.id);
        const saved = pending ?? await apiJson<{ position: string; percent: number } | null>(`/me/progress/${encodeURIComponent(book.id)}`)
          .catch(() => null);
        if (pending) void flushPendingProgress();
        if (!active) return;
        if (saved && typeof saved.percent === 'number') setEpubPercent(Math.min(100, Math.max(0, saved.percent)));
        const offline = await getOfflineBook(book.id).catch(() => null);
        if (!active) return;
        let data: ArrayBuffer;
        if (offline?.data) {
          data = offline.data;
          offlineDataRef.current = data.slice(0);
          setOfflineSaved(true);
        } else {
          setOfflineSaved(false);
          const response = await authenticatedFetch(`/books/${encodeURIComponent(book.id)}/read`);
          if (!active) return;
          if (!response.ok) {
            const message = await responseError(response);
            if (!active) return;
            setNoAccess(response.status === 403 || response.status === 404);
            setError(message);
            setPhase('error');
            return;
          }
          data = await response.arrayBuffer();
          if (!active) return;
          offlineDataRef.current = data.slice(0);
        }

        if (format === 'PDF') {
          const pdfjs = await import('pdfjs-dist');
          pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
          const document = await pdfjs.getDocument({ data }).promise;
          if (!active) {
            await document.destroy();
            return;
          }
          pdfDocumentRef.current = document;
          setPdfCount(document.numPages);
          if (saved?.position.startsWith('page:')) {
            const savedPage = Number(saved.position.slice(5));
            if (Number.isInteger(savedPage) && savedPage >= 1) {
              setPdfPage(Math.min(savedPage, document.numPages));
            }
          }
          setPhase('ready');
          return;
        }

        const { default: createEpub } = await import('epubjs');
        if (!active) return;
        const publication = createEpub(data);
        await publication.loaded.navigation;
        if (!active) {
          publication.destroy();
          return;
        }
        setEpubToc(flattenEpubToc(publication.navigation.toc as EpubTocItem[]));
        const target = epubContainerRef.current;
        if (!target) {
          publication.destroy();
          throw new Error('The reading view could not be initialized.');
        }
        epubBookRef.current = publication;
        const bookRendition = publication.renderTo(target, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'none',
        });
        bookRendition.spread(pageMode === 'double' ? 'always' : 'none', 700);
        registerEpubThemes(bookRendition, font, lineSpacing);
        bookRendition.themes.select(`m-${theme}`);
        bookRendition.themes.fontSize(`${fontSize}%`);
        renditionRef.current = bookRendition;
        const captureFromView = (view: { document: Document; window: Window }) => {
          window.setTimeout(() => {
            if (active) captureSelection(view.window.getSelection());
          }, 50);
        };
        bookRendition.on('rendered', (_section: unknown, view: { document: Document; window: Window }) => {
          view.document.addEventListener('mouseup', () => captureFromView(view));
          view.document.addEventListener('touchend', () => captureFromView(view));
        });
        bookRendition.on('selected', (_range: string, contents: { window: Window }) => {
          captureSelection(contents.window.getSelection());
        });
        bookRendition.on('relocated', (location: { start?: { cfi?: string; href?: string; location?: number; percentage?: number } } | undefined) => {
          const cfi = location?.start?.cfi;
          if (typeof location?.start?.href === 'string') setEpubCurrentHref(location.start.href);
          if (typeof cfi === 'string' && cfi) {
            epubCfiRef.current = cfi;
            const current = location?.start?.location;
            if (!locationsReady) return;
            const total = publication.locations.length();
            setEpubTotal(total);
            if (typeof current === 'number' && total > 0) {
              const percent = Math.min(100, Math.round(((current + 1) / total) * 100));
              setEpubLocation(current);
              setEpubPercent(percent);
              saveEpubProgress(cfi, percent);
            }
          }
        });
        const savedCfi = saved?.position.startsWith('cfi:') ? saved.position.slice(4) : '';
        if (savedCfi && isEpubCfi(savedCfi)) await bookRendition.display(savedCfi);
        else await bookRendition.display();
        if (!active) return;
        setPhase('ready');
        void publication.locations.generate(1_000).then(async () => {
          if (!active) return;
          locationsReady = true;
          const total = publication.locations.length();
          setEpubTotal(total);
          let currentLocation: { start?: { location?: number; percentage?: number; cfi?: string } } | undefined;
          try {
            currentLocation = await bookRendition.currentLocation() as unknown as typeof currentLocation;
          } catch {
            currentLocation = undefined;
          }
          if (!active || !total) return;
          const currentIndex = currentLocation?.start?.location;
          const percent = typeof currentIndex === 'number'
            ? Math.min(100, Math.round(((currentIndex + 1) / total) * 100))
            : Math.min(100, Math.round((currentLocation?.start?.percentage ?? 0) * 100));
          if (typeof currentIndex === 'number') setEpubLocation(currentIndex);
          if (percent > 0) setEpubPercent(percent);
          if (epubCfiRef.current) saveEpubProgress(epubCfiRef.current, percent);
        }).catch(() => undefined);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : 'The book could not be opened.');
        setPhase('error');
      }
    };

    void load();
    return () => {
      active = false;
      speechRunRef.current += 1;
      speechCompletionRef.current?.();
      speechCompletionRef.current = null;
      window.speechSynthesis?.cancel();
      narration.stop();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingProgressRef.current;
      pendingProgressRef.current = null;
      if (pending) {
        void apiJson(`/me/progress/${encodeURIComponent(book.id)}`, {
          method: 'PUT',
          body: JSON.stringify(pending),
        }).catch(() => undefined);
      }
      renditionRef.current?.destroy();
      epubBookRef.current?.destroy();
      void pdfDocumentRef.current?.destroy();
      renditionRef.current = null;
      epubBookRef.current = null;
      pdfDocumentRef.current = null;
      offlineDataRef.current = null;
    };
  // The reader loads once per book. Settings and text size change through effects below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, format, retryTick, narration.stop]);

  useEffect(() => {
    const onOnline = () => { setIsOffline(false); void flushPendingProgress(); };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    void flushPendingProgress();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (format !== 'EPUB' || phase !== 'ready') return;
    const rendition = renditionRef.current;
    if (!rendition) return;
    registerEpubThemes(rendition, font, lineSpacing);
    rendition.themes.select(`m-${theme}`);
  }, [format, phase, theme, font, lineSpacing]);

  useEffect(() => {
    if (format !== 'EPUB' || phase !== 'ready') return;
    renditionRef.current?.themes.fontSize(`${fontSize}%`);
  }, [format, phase, fontSize]);

  useEffect(() => {
    if (format !== 'EPUB' || phase !== 'ready') return;
    renditionRef.current?.spread(pageMode === 'double' ? 'always' : 'none', 700);
  }, [format, phase, pageMode]);

  useEffect(() => {
    if (format !== 'EPUB' || phase !== 'ready') return;
    const onResize = () => window.setTimeout(() => setResizeTick((tick) => tick + 1), 150);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [format, phase]);

  useEffect(() => {
    if (format !== 'EPUB' || phase !== 'ready' || !resizeTick) return;
    const viewer = epubContainerRef.current;
    if (!viewer) return;
    const target = isEpubCfi(epubCfiRef.current) ? epubCfiRef.current : undefined;
    const rendition = renditionRef.current;
    if (!rendition) return;
    rendition.resize(viewer.clientWidth, viewer.clientHeight);
    if (target) void rendition.display(target).catch(() => undefined);
  }, [format, phase, resizeTick]);

  useEffect(() => {
    if (format !== 'PDF' || phase !== 'ready') return;
    const node = pdfStageRef.current;
    if (!node) return;
    const update = () => setStageWidth(node.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setStageWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [format, phase]);

  const doublePageDisabled = stageWidth > 0 && stageWidth < 520;
  useEffect(() => {
    if (doublePageDisabled && pageMode === 'double') setPageMode('single');
  }, [doublePageDisabled, pageMode]);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (format !== 'PDF' || phase !== 'ready' || !pdfCount) return;
    queueProgress(`page:${pdfPage}`, Math.min(100, Math.round((pdfPage / pdfCount) * 100)));
    return () => undefined;
  }, [book.id, format, phase, pdfPage, pdfCount, queueProgress]);

  const visiblePdfPages = useMemo(() => {
    if (format !== 'PDF') return [];
    return pageMode === 'double' && pdfPage < pdfCount ? [pdfPage, pdfPage + 1] : [pdfPage];
  }, [format, pageMode, pdfPage, pdfCount]);

  const pdfPageWidth = useMemo(() => {
    const usable = Math.max(200, (stageWidth || window.innerWidth) - 24);
    const base = pageMode === 'double' ? Math.max(120, (usable - 12) / 2) : usable;
    return Math.max(100, Math.round(base * (zoom / 100)));
  }, [pageMode, stageWidth, zoom]);

  const thumbnailPages = useMemo(() => {
    if (format !== 'PDF' || !pdfCount) return [];
    const start = Math.max(1, Math.min(pdfPage - 4, pdfCount - 8));
    return Array.from({ length: Math.min(9, Math.max(0, pdfCount - start + 1)) }, (_, index) => start + index);
  }, [format, pdfCount, pdfPage]);

  const percent = format === 'PDF'
    ? (pdfCount ? Math.min(100, Math.round((pdfPage / pdfCount) * 100)) : 0)
    : epubPercent;
  const canPrevious = format === 'PDF' ? pdfPage > 1 : phase === 'ready';
  const canNext = format === 'PDF' ? pdfCount > 0 && pdfPage < pdfCount : phase === 'ready';

  const turnPage = (step: -1 | 1) => {
    if (format === 'PDF') {
      const amount = pageMode === 'double' ? 2 : 1;
      setPdfPage((current) => Math.min(Math.max(1, pdfCount || 1), current + step * amount));
      return;
    }
    if (step > 0) void renditionRef.current?.next();
    else void renditionRef.current?.prev();
  };

  const goToEpubLocation = (locationIndex: number) => {
    if (!Number.isInteger(locationIndex) || locationIndex < 0 || locationIndex >= epubTotal) return;
    const target = epubBookRef.current?.locations.cfiFromLocation(locationIndex);
    if (!isEpubCfi(target)) return;
    void renditionRef.current?.display(target).catch((cause: unknown) => {
      setNotice(cause instanceof Error ? cause.message : 'Could not open that EPUB location.');
    });
  };

  const goToEpubHref = (href: string) => {
    if (!href.trim()) return;
    setSidePanelOpen(false);
    void renditionRef.current?.display(href).catch((cause: unknown) => {
      setNotice(cause instanceof Error ? cause.message : 'Could not open this chapter.');
    });
  };

  const handleSlider = (value: number) => {
    if (format === 'PDF') setPdfPage(Math.min(Math.max(1, pdfCount || 1), value));
    else goToEpubLocation(value);
  };

  const changeZoom = (amount: number) => {
    setZoom((value) => Math.min(200, Math.max(50, value + amount)));
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await readerRootRef.current?.requestFullscreen();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Fullscreen mode could not be enabled.');
    }
  };

  const speak = (text: string) => new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    const finish = () => {
      if (speechCompletionRef.current === finish) speechCompletionRef.current = null;
      resolve();
    };
    speechCompletionRef.current = finish;
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  });

  const readAloud = async () => {
    if (isSpeaking || narration.loading || narration.active) {
      stopReadAloud();
      return;
    }
    setNotice('');
    if (await narration.start()) return;
    if (!('speechSynthesis' in window)) {
      setNotice('Read aloud is not supported on this device.');
      return;
    }
    const run = ++speechRunRef.current;
    setIsSpeaking(true);
    setNotice('');
    try {
      if (format === 'EPUB') {
        const contents = renditionRef.current?.getContents() ?? [];
        const text = contents
          .map((content: { document: Document }) => content.document.body.innerText)
          .join('\n')
          .trim();
        if (!text) {
          setIsSpeaking(false);
          setNotice('No readable text is available at the current page.');
          return;
        }
        await speak(text);
        if (run === speechRunRef.current) setIsSpeaking(false);
        return;
      }

      const document = pdfDocumentRef.current;
      if (!document) {
        setIsSpeaking(false);
        setNotice('The PDF is not ready to read aloud.');
        return;
      }
      let foundReadableText = false;
      for (let pageNumber = pdfPage; pageNumber <= pdfCount; pageNumber += 1) {
        if (run !== speechRunRef.current) return;
        const page = await document.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const text = textContent.items
          .filter((item): item is typeof item & { str: string } => 'str' in item)
          .map((item) => item.str)
          .join(' ')
          .trim();
        if (!text) continue;
        foundReadableText = true;
        setPdfPage(pageNumber);
        await speak(text);
      }
      if (run === speechRunRef.current) {
        setIsSpeaking(false);
        if (!foundReadableText) setNotice('This PDF has no extractable text to read aloud.');
      }
    } catch (cause) {
      if (run === speechRunRef.current) {
        setIsSpeaking(false);
        setNotice(cause instanceof Error ? cause.message : 'The book could not be read aloud.');
      }
    }
  };

  const countLabel = format === 'PDF'
    ? (pdfCount ? `Page ${pdfPage} of ${pdfCount}` : '')
    : (epubTotal ? `Page ${epubLocation + 1} of ${epubTotal}` : 'Reading');

  useEffect(() => {
    let active = true;
    const legacy = window.localStorage.getItem(`readsphere-bookmark-${book.id}`) === 'saved';
    apiJson<{ shelf: string[]; wishlist: string[]; bookmark: string[] }>('/me/book-lists').then(async (lists) => {
      if (!active) return;
      let saved = lists.bookmark.includes(book.id);
      if (saved) window.localStorage.removeItem(`readsphere-bookmark-${book.id}`);
      if (legacy && !saved) {
        try {
          await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'BOOKMARK', bookId: book.id }) });
          saved = true;
          window.localStorage.removeItem(`readsphere-bookmark-${book.id}`);
        } catch {
          saved = true;
        }
      }
      if (active) setBookmarked(saved);
    }).catch(() => { if (active) setBookmarked(legacy); });
    return () => { active = false; };
  }, [book.id]);

  const toggleBookmark = async () => {
    const next = !bookmarked;
    setBookmarked(next);
    try {
      if (next) await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'BOOKMARK', bookId: book.id }) });
      else await apiJson(`/me/book-lists/BOOKMARK/${encodeURIComponent(book.id)}`, { method: 'DELETE' });
      window.localStorage.removeItem(`readsphere-bookmark-${book.id}`);
      setNotice(next ? 'Bookmark saved.' : 'Bookmark removed.');
    } catch (cause) {
      setBookmarked(!next);
      setNotice(cause instanceof Error ? cause.message : 'Could not update the bookmark.');
    }
  };

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!searchOpen || !trimmed) {
      setSearchResult(null);
      setSearchLoading(false);
      setSearchError('');
      return;
    }
    let active = true;
    setSearchLoading(true);
    setSearchError('');
    const timer = window.setTimeout(() => {
      apiJson<{ passages: { id: string; kind: 'HIGHLIGHT' | 'QUOTE'; bookTitle: string; text: string }[]; notes: { id: string; title: string; subtitle: string; bookTitle: string | null }[] }>(`/me/search?q=${encodeURIComponent(trimmed)}`)
        .then((result) => { if (active) setSearchResult(result); })
        .catch((cause: unknown) => {
          if (active) setSearchError(cause instanceof Error ? cause.message : 'Could not search your saved items.');
        })
        .finally(() => { if (active) setSearchLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [searchOpen, searchQuery]);

  const searchPassages = searchResult?.passages ?? [];
  const searchNotes = searchResult?.notes ?? [];
  const searchTotal = searchPassages.length + searchNotes.length;

  return (
    <div className={`m-reader m-reader-${theme}`} ref={readerRootRef}>
      <header className="m-reader-header">
        <button type="button" className="m-reader-back" onClick={onClose} aria-label="Close reader">
          <Icon name="arrow" size={22} />
        </button>
        <div className="m-reader-heading">
          <strong>{book.title}</strong>
          <span>{book.author}</span>
        </div>
        <div className="m-reader-head-actions">
          <button type="button" className={`m-reader-tool ${searchOpen ? 'active' : ''}`} onClick={() => setSearchOpen((open) => !open)} aria-label="Search my notes and highlights" aria-expanded={searchOpen}>
            <Icon name="search" size={20} />
          </button>
          <button type="button" className={`m-reader-tool ${bookmarked ? 'active' : ''}`} onClick={() => void toggleBookmark()} aria-label={bookmarked ? 'Remove bookmark' : 'Add bookmark'} aria-pressed={bookmarked}>
            <Icon name="bookmark" size={20} />
          </button>
          {phase === 'ready' && (
            <button type="button" className={`m-reader-tool m-reader-fullscreen ${isFullscreen ? 'active' : ''}`} onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}>
              {isFullscreen ? '⤢' : '⛶'}
            </button>
          )}
          {phase === 'ready' && (
            <button type="button" className={`m-reader-tool ${settingsOpen ? 'active' : ''}`} onClick={() => setSettingsOpen((open) => !open)} aria-label="Reading settings" aria-expanded={settingsOpen}>
              <Icon name="settings" size={20} />
            </button>
          )}
        </div>
      </header>

      {searchOpen && (
        <div className="m-sheet-backdrop" onClick={() => setSearchOpen(false)}>
          <div className="m-sheet m-reader-search-sheet" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Search my notes and highlights">
            <div className="m-sheet-head">
              <span>Search my notes &amp; highlights</span>
              <button type="button" className="m-icon-button" onClick={() => setSearchOpen(false)} aria-label="Close search"><Icon name="close" size={20} /></button>
            </div>
            <div className="m-search-box m-reader-search-box">
              <Icon name="search" size={18} />
              <input autoFocus value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search saved highlights, quotes and notes" aria-label="Search saved highlights, quotes and notes" />
              {searchQuery && <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search"><Icon name="close" size={16} /></button>}
            </div>
            {!searchQuery.trim() && <p className="m-muted">Type a word or phrase. Results come from your saved highlights, quotes and notes.</p>}
            {searchLoading && <p className="m-muted">Searching…</p>}
            {searchError && <p className="m-inline-error" role="alert">{searchError}</p>}
            {searchResult && !searchLoading && searchQuery.trim() && searchTotal === 0 && <p className="m-muted">No saved passages or notes match “{searchQuery.trim()}”.</p>}
            {searchPassages.length > 0 && (
              <section>
                <h3 className="m-list-label">Highlights &amp; quotes</h3>
                <div className="m-account-list">
                  {searchPassages.map((item) => (
                    <article className="m-account-row" key={item.id}>
                      <span className="m-account-copy">
                        <em>{item.kind === 'QUOTE' ? 'Quote' : 'Highlight'} · {item.bookTitle}</em>
                        <strong className="m-account-quote">“{item.text}”</strong>
                      </span>
                    </article>
                  ))}
                </div>
              </section>
            )}
            {searchNotes.length > 0 && (
              <section>
                <h3 className="m-list-label">Notes</h3>
                <div className="m-account-list">
                  {searchNotes.map((note) => (
                    <article className="m-account-row" key={note.id}>
                      <span className="m-account-copy">
                        {note.bookTitle && <em>{note.bookTitle}</em>}
                        <strong>{note.title || 'Untitled note'}</strong>
                        {note.subtitle && <small>{note.subtitle}</small>}
                      </span>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {settingsOpen && phase === 'ready' && (
        <ReaderSettingsPanel
          format={format}
          theme={theme}
          onThemeChange={setTheme}
          fontSize={fontSize}
          onFontSizeChange={setFontSize}
          font={font}
          onFontChange={setFont}
          lineSpacing={lineSpacing}
          onLineSpacingChange={setLineSpacing}
          zoom={zoom}
          onZoomChange={changeZoom}
        />
      )}

      {phase === 'ready' && (
        <div className="m-reader-tools" role="toolbar" aria-label={`${format ?? 'Book'} reading tools`}>
          <button type="button" className={sidePanelOpen ? 'active' : ''} aria-pressed={sidePanelOpen} onClick={() => setSidePanelOpen((open) => !open)}>
            <Icon name="list" size={15} /> {format === 'PDF' ? 'Pages' : 'Contents'}
          </button>
          <button type="button" className={isSpeaking || narration.loading || narration.active ? 'active' : ''} aria-pressed={isSpeaking || narration.active} onClick={() => void readAloud()}>
            <Icon name="headphones" size={15} /> {narration.loading ? 'Preparing…' : isSpeaking || narration.active ? 'Stop reading' : 'Read aloud'}
          </button>
          <button type="button" className={pageMode === 'single' ? 'active' : ''} aria-pressed={pageMode === 'single'} onClick={() => setPageMode('single')}>1 page</button>
          <button type="button" className={pageMode === 'double' ? 'active' : ''} aria-pressed={pageMode === 'double'} disabled={doublePageDisabled} title={doublePageDisabled ? 'Two-page view needs a wider screen' : undefined} onClick={() => setPageMode('double')}>2 pages</button>
          <button type="button" className={offlineSaved ? 'active' : ''} aria-pressed={offlineSaved} disabled={offlineBusy} onClick={() => void toggleOffline()}>
            <Icon name="shelf" size={15} /> {offlineBusy ? 'Saving…' : offlineSaved ? 'Remove offline' : 'Save offline'}
          </button>
        </div>
      )}

      {notice && <p className="m-reader-notice" role="alert">{notice}</p>}
      {isOffline && <p className="m-reader-notice" role="status">You are offline. Reading uses your saved copy; notes, highlights, AI and dictionary need a connection. Progress uploads when you are back online.</p>}
      {narration.active && <NarrationPlayer title={book.title} playing={narration.playing} currentTime={narration.currentTime} duration={narration.duration} rate={narration.rate} chapters={narration.chapters} onToggle={narration.toggle} onSeek={narration.seek} onSkip={narration.skip} onRate={narration.cycleRate} onClose={stopReadAloud} />}

      <div className={`m-reader-body m-reader-body-${theme}`}>
        {phase === 'loading' && (
          <div className="m-reader-message" role="status">
            <span className="m-reader-loader" />
            <p>Opening your book…</p>
          </div>
        )}
        {phase === 'error' && (
          <div className="m-reader-message" role="alert">
            <span className="m-reader-message-icon"><Icon name="book" size={24} /></span>
            <h2>{noAccess ? 'This book is not in your library yet.' : 'This book could not be opened.'}</h2>
            <p>{error}</p>
            {noAccess && onOpenWeb && (
              <button type="button" className="m-primary m-reader-message-button" onClick={onOpenWeb}>Buy or rent on the web</button>
            )}
            {!noAccess && format && (
              <button type="button" className="m-reader-secondary" onClick={() => setRetryTick((tick) => tick + 1)}>Try again</button>
            )}
            {noAccess && format && (
              <button type="button" className="m-reader-secondary" onClick={() => setRetryTick((tick) => tick + 1)}>I have access now</button>
            )}
          </div>
        )}
        {format === 'EPUB' && (
          <div ref={epubContainerRef} className="m-reader-epub" aria-label={`Read ${book.title}`} style={{ visibility: phase === 'ready' ? 'visible' : 'hidden' }} />
        )}
        {format === 'PDF' && (
          <div className="m-reader-pdf-wrap" ref={pdfStageRef} onMouseUp={capturePdfSelection} onTouchEnd={capturePdfSelection}>
            {phase === 'ready' && pdfDocumentRef.current && (
              <div className={`m-reader-pdf-pages ${pageMode === 'double' ? 'spread' : ''}`}>
                {visiblePdfPages.map((pageNumber) => (
                  <MobilePdfPage
                    key={pageNumber}
                    document={pdfDocumentRef.current!}
                    pageNumber={pageNumber}
                    width={pdfPageWidth}
                    onError={handlePdfError}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {phase === 'ready' && (
        <footer className="m-reader-footer">
          <div className="m-reader-progress" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <input
            className="m-reader-slider"
            type="range"
            min={format === 'PDF' ? 1 : 0}
            max={format === 'PDF' ? Math.max(1, pdfCount) : Math.max(0, epubTotal - 1)}
            value={format === 'PDF' ? pdfPage : Math.min(epubLocation, Math.max(0, epubTotal - 1))}
            aria-label={format === 'PDF' ? 'Go to page' : 'Go to reading position'}
            disabled={format === 'PDF' ? !pdfCount : !epubTotal}
            onChange={(event) => handleSlider(Number(event.target.value))}
          />
          <div className="m-reader-nav">
            <button type="button" className="m-reader-navbtn" onClick={() => turnPage(-1)} disabled={!canPrevious} aria-label="Previous page">← Previous</button>
            <span className="m-reader-count">{countLabel} · {percent}%</span>
            <button type="button" className="m-reader-navbtn" onClick={() => turnPage(1)} disabled={!canNext} aria-label="Next page">Next →</button>
          </div>
        </footer>
      )}

      {sidePanelOpen && phase === 'ready' && (
        <div className="m-reader-side-backdrop" onClick={() => setSidePanelOpen(false)}>
          <aside className="m-reader-side" aria-label={format === 'PDF' ? 'Page thumbnails' : 'EPUB contents'} onClick={(event) => event.stopPropagation()}>
            <div className="m-reader-side-head">
              <span>{format === 'PDF' ? 'Pages' : 'Contents'}</span>
              <button type="button" aria-label="Close side panel" onClick={() => setSidePanelOpen(false)}><Icon name="close" size={16} /></button>
            </div>
            <div className="m-reader-side-list">
              {format === 'PDF' ? (
                pdfDocumentRef.current && thumbnailPages.map((pageNumber) => (
                  <button
                    type="button"
                    key={pageNumber}
                    className={`m-reader-thumb ${pageNumber === pdfPage ? 'active' : ''}`}
                    aria-label={`Go to page ${pageNumber}`}
                    aria-current={pageNumber === pdfPage ? 'page' : undefined}
                    onClick={() => { setPdfPage(pageNumber); setSidePanelOpen(false); }}
                  >
                    <MobilePdfThumb document={pdfDocumentRef.current!} pageNumber={pageNumber} />
                    <span>{pageNumber}</span>
                  </button>
                ))
              ) : epubToc.length ? (
                epubToc.map((item, index) => (
                  <button
                    type="button"
                    key={`${item.href}-${index}`}
                    className={`m-reader-toc-row ${epubCurrentHref.split('#')[0] === item.href.split('#')[0] ? 'active' : ''}`}
                    style={{ paddingInlineStart: `${12 + Math.min(item.depth ?? 0, 3) * 12}px` }}
                    onClick={() => goToEpubHref(item.href)}
                  >
                    <small>CHAPTER {index + 1}</small>
                    <strong>{item.label}</strong>
                  </button>
                ))
              ) : (
                <p className="m-reader-side-empty">This EPUB has no table of contents.</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {selection && (
        <SelectionSheet
          selection={selection}
          selectionMessage={selectionMessage}
          wordEntry={wordEntry}
          wordLoading={wordLoading}
          wordError={wordError}
          assistantOpen={assistantOpen}
          assistantQuestion={assistantQuestion}
          assistantAnswer={assistantAnswer}
          assistantError={assistantError}
          assistantBusy={assistantBusy}
          onClear={clearSelection}
          onSavePassage={(kind) => void savePassage(kind)}
          onLookupWord={(word) => void lookupWord(word)}
          onOpenAssistant={() => { setAssistantOpen(true); setAssistantQuestion(''); setAssistantAnswer(''); setAssistantError(''); }}
          onCloseAssistant={() => { setAssistantOpen(false); setAssistantAnswer(''); setAssistantError(''); }}
          onQuestionChange={setAssistantQuestion}
          onAsk={() => void askAssistant(assistantQuestion)}
        />
      )}
    </div>
  );
}
