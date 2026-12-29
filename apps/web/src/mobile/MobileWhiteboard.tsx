import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { apiJson } from '../utils/apiClient';
import { useWhiteboardCollab } from '../utils/whiteboardCollab';
import {
  DEFAULT_STYLE,
  STROKE_COLORS,
  createElement,
  defaultShapeSize,
  fitCamera,
  measureTextElement,
  renderBoard,
  type BoardAppState,
  type BoardElement,
  type Camera,
  type ElementStyle,
} from '../whiteboard/engine';

type BoardDetail = {
  id: string;
  title: string;
  elements: BoardElement[];
  appState: BoardAppState | null;
  shareToken?: string | null;
  isOwner?: boolean;
};

type Tool = 'draw' | 'text' | 'rect' | 'ellipse';

export default function MobileWhiteboard({ boardId, onClose, webBase }: {
  boardId: string;
  onClose: () => void;
  webBase?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const elementsRef = useRef<BoardElement[]>([]);
  const appStateRef = useRef<BoardAppState>({ background: '#ffffff', grid: false });
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const draftRef = useRef<{ element: BoardElement; rawPoints?: [number, number][]; start?: { x: number; y: number } } | null>(null);
  const cameraFitRef = useRef(false);
  const [floatTick, setFloatTick] = useState(0);

  const [title, setTitle] = useState('Untitled board');
  const [elements, setElements] = useState<BoardElement[]>([]);
  const [appState, setAppState] = useState<BoardAppState>({ background: '#ffffff', grid: false });
  const [tool, setTool] = useState<Tool>('draw');
  const [color, setColor] = useState(STROKE_COLORS[0]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [textPoint, setTextPoint] = useState<{ x: number; y: number } | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [isOwner, setIsOwner] = useState(true);

  elementsRef.current = elements;
  appStateRef.current = appState;

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError('');
    setShareUrl('');
    cameraFitRef.current = false;
    apiJson<BoardDetail>(`/me/whiteboards/${encodeURIComponent(boardId)}`)
      .then((board) => {
        if (!active) return;
        const loadedElements = board.elements ?? [];
        const loadedAppState = board.appState ?? { background: '#ffffff', grid: false };
        const loadedTitle = board.title || 'Untitled board';
        elementsRef.current = loadedElements;
        appStateRef.current = loadedAppState;
        setTitle(loadedTitle);
        setElements(loadedElements);
        setAppState(loadedAppState);
        setIsOwner(board.isOwner !== false);
        setDirty(false);
        setStatus('ready');
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : 'Could not load this whiteboard.');
        setStatus('error');
      });
    return () => { active = false; };
  }, [boardId]);

  const { live: collabLive, count: collabCount } = useWhiteboardCollab({
    boardId,
    enabled: status === 'ready',
    title,
    elements,
    appState,
    onRemote: (board) => {
      elementsRef.current = board.elements;
      appStateRef.current = board.appState;
      setTitle(board.title);
      setElements(board.elements);
      setAppState(board.appState);
      setDirty(false);
      setFloatTick((tick) => tick + 1);
    },
    onError: (text) => setMessage(text),
  });

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const update = () => setSize({ width: Math.max(1, Math.round(node.clientWidth)), height: Math.max(1, Math.round(node.clientHeight)) });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (status !== 'ready' || !size.width || !size.height || cameraFitRef.current) return;
    cameraFitRef.current = true;
    cameraRef.current = fitCamera(elementsRef.current, size.width, size.height, 40);
    setFloatTick((tick) => tick + 1);
  }, [status, size.width, size.height]);

  const paintList = useCallback((list: BoardElement[]) => {
    const canvas = canvasRef.current;
    const { width, height } = size;
    if (!canvas || !width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const background = appStateRef.current.background === 'transparent' ? '#ffffff' : appStateRef.current.background;
    renderBoard(context, list, cameraRef.current, { width, height, background, grid: appStateRef.current.grid });
  }, [size]);

  useEffect(() => {
    if (!draftRef.current) paintList(elements);
  }, [elements, appState, size, floatTick, paintList]);

  const style = (): ElementStyle => ({ ...DEFAULT_STYLE, strokeColor: color });

  const worldPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - cameraRef.current.x) / cameraRef.current.zoom,
      y: (event.clientY - rect.top - cameraRef.current.y) / cameraRef.current.zoom,
    };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (status !== 'ready') return;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic or cancelled pointer */ }
    const point = worldPoint(event);
    if (tool === 'text') {
      setTextPoint(point);
      setTextDraft('');
      return;
    }
    if (tool === 'draw') {
      const element = createElement('draw', point.x, point.y, 1, 1, style(), { points: [[0, 0]] });
      draftRef.current = { element, rawPoints: [[point.x, point.y]] };
      paintList([...elementsRef.current, element]);
      return;
    }
    const element = createElement(tool, point.x, point.y, 1, 1, style());
    draftRef.current = { element, start: point };
    paintList([...elementsRef.current, element]);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const draft = draftRef.current;
    if (!draft) return;
    const point = worldPoint(event);
    if (draft.rawPoints && draft.element.type === 'draw') {
      draft.rawPoints.push([point.x, point.y]);
      const xs = draft.rawPoints.map(([x]) => x);
      const ys = draft.rawPoints.map(([, y]) => y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const width = Math.max(1, maxX - minX);
      const height = Math.max(1, maxY - minY);
      draft.element.x = minX;
      draft.element.y = minY;
      draft.element.width = width;
      draft.element.height = height;
      draft.element.points = draft.rawPoints.map(([x, y]) => [(x - minX) / width, (y - minY) / height]);
    } else {
      const start = draft.start ?? { x: draft.element.x, y: draft.element.y };
      draft.element.x = Math.min(start.x, point.x);
      draft.element.y = Math.min(start.y, point.y);
      draft.element.width = Math.max(1, Math.abs(point.x - start.x));
      draft.element.height = Math.max(1, Math.abs(point.y - start.y));
    }
    paintList([...elementsRef.current, draft.element]);
  };

  const finishDraft = () => {
    const draft = draftRef.current;
    draftRef.current = null;
    if (!draft) return;
    if (draft.element.type === 'draw' && (draft.rawPoints?.length ?? 0) < 2) {
      paintList(elementsRef.current);
      return;
    }
    if ((draft.element.type === 'rect' || draft.element.type === 'ellipse') && draft.element.width < 4 && draft.element.height < 4) {
      const start = draft.start ?? { x: draft.element.x, y: draft.element.y };
      const size = defaultShapeSize(draft.element.type, start.x, start.y);
      draft.element.x = size.x;
      draft.element.y = size.y;
      draft.element.width = size.width;
      draft.element.height = size.height;
    }
    setElements((current) => [...current, draft.element]);
    setDirty(true);
    setMessage('');
  };

  const addText = (event: FormEvent) => {
    event.preventDefault();
    if (!textPoint || !textDraft.trim()) return;
    const text = textDraft.trim();
    const fontSize = 24;
    const metrics = measureTextElement(text, fontSize, DEFAULT_STYLE.fontFamily);
    const element = createElement('text', textPoint.x, textPoint.y, metrics.width, metrics.height, { ...style(), fontSize }, { text });
    setElements((current) => [...current, element]);
    setTextPoint(null);
    setTextDraft('');
    setDirty(true);
    setMessage('');
  };

  const undo = () => {
    setElements((current) => current.slice(0, -1));
    setDirty(true);
  };

  const clearBoard = () => {
    if (!window.confirm('Clear this whiteboard?')) return;
    setElements([]);
    setDirty(true);
  };

  const save = async () => {
    setBusy('save'); setMessage(''); setError('');
    try {
      await apiJson(`/me/whiteboards/${encodeURIComponent(boardId)}`, {
        method: 'PUT',
        body: JSON.stringify({ title: title.trim() || 'Untitled board', elements, appState }),
      });
      setDirty(false);
      setMessage('Saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this whiteboard.');
      throw cause;
    } finally { setBusy(''); }
  };

  const close = async () => {
    if (dirty) {
      try { await save(); } catch { return; }
    }
    onClose();
  };

  const openShare = async () => {
    setBusy('share'); setError(''); setMessage('');
    try {
      if (dirty) await save();
      const result = await apiJson<{ shareToken: string }>(`/me/whiteboards/${encodeURIComponent(boardId)}/share`, { method: 'POST' });
      const base = (webBase || window.location.origin).replace(/\/+$/, '');
      const url = `${base}/board/shared/${encodeURIComponent(result.shareToken)}`;
      setShareUrl(url);
      setMessage('Share link ready.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create a share link.');
    } finally { setBusy(''); }
  };

  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setMessage('Share link copied.');
    } catch {
      setMessage('Copy the link above.');
    }
  };

  const shareNative = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: title || 'Whiteboard', url: shareUrl }); } catch { /* cancelled */ }
      return;
    }
    await copyShare();
  };

  return (
    <div className="m-whiteboard-page">
      <header className="m-page-bar m-whiteboard-head">
        <button type="button" className="m-back" onClick={() => void close()} aria-label="Close whiteboard"><Icon name="arrow" size={22} /></button>
        <div className="m-whiteboard-title">
          <input value={title} onChange={(event) => { setTitle(event.target.value); setDirty(true); }} maxLength={120} placeholder="Untitled board" aria-label="Whiteboard title" />
          {collabLive && <span className="m-whiteboard-live">{collabCount > 1 ? `${collabCount} editing` : 'Live'}</span>}
        </div>
        <button type="button" className="m-whiteboard-save" disabled={busy === 'save'} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : dirty ? 'Save' : 'Saved'}</button>
      </header>

      {shareUrl && (
        <div className="m-whiteboard-share">
          <span>Share link</span>
          <code>{shareUrl}</code>
          <div>
            <button type="button" onClick={() => void shareNative()}>Share</button>
            <button type="button" onClick={() => void copyShare()}>Copy</button>
            <button type="button" onClick={() => setShareUrl('')}>Close</button>
          </div>
        </div>
      )}
      {(error || message) && <p className={error ? 'm-inline-error m-whiteboard-message' : 'm-feature-notice m-whiteboard-message'} role={error ? 'alert' : 'status'}>{error || message}</p>}

      {textPoint && (
        <form className="m-whiteboard-text-form" onSubmit={addText}>
          <input autoFocus value={textDraft} onChange={(event) => setTextDraft(event.target.value)} placeholder="Type text" aria-label="Whiteboard text" maxLength={200} enterKeyHint="done" />
          <button type="submit" disabled={!textDraft.trim()}>Add</button>
          <button type="button" onClick={() => { setTextPoint(null); setTextDraft(''); }}>Cancel</button>
        </form>
      )}

      <div className="m-whiteboard-stage" ref={stageRef} style={{ background: appState.background === 'transparent' ? '#ffffff' : appState.background }}>
        {status === 'loading' && <div className="m-whiteboard-status" role="status">Opening whiteboard…</div>}
        {status === 'error' && <div className="m-whiteboard-status" role="alert">{error || 'Could not open this whiteboard.'}</div>}
        <canvas
          ref={canvasRef}
          className="m-whiteboard-canvas"
          aria-label={`${title || 'Untitled board'} canvas`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishDraft}
          onPointerCancel={finishDraft}
          style={{ display: status === 'ready' ? 'block' : 'none' }}
        />
      </div>

      <footer className="m-whiteboard-tools">
        <div className="m-whiteboard-row">
          {([
            ['draw', 'pen', 'Draw'],
            ['text', 'pen', 'Text'],
            ['rect', 'board', 'Box'],
            ['ellipse', 'board', 'Circle'],
          ] as [Tool, 'pen' | 'board', string][]).map(([id, icon, label]) => (
            <button type="button" key={id} className={`m-whiteboard-tool ${tool === id ? 'active' : ''}`} aria-pressed={tool === id} onClick={() => { setTool(id); setTextPoint(null); }}>
              <Icon name={icon} size={18} /><span>{label}</span>
            </button>
          ))}
          <button type="button" className="m-whiteboard-tool" onClick={undo} disabled={!elements.length}>Undo</button>
          <button type="button" className="m-whiteboard-tool danger" onClick={clearBoard} disabled={!elements.length}>Clear</button>
        </div>
        <div className="m-whiteboard-row m-whiteboard-colors">
          {STROKE_COLORS.map((swatch) => (
            <button type="button" key={swatch} className={`m-whiteboard-swatch ${color === swatch ? 'active' : ''}`} style={{ background: swatch }} aria-label={`Use color ${swatch}`} aria-pressed={color === swatch} onClick={() => setColor(swatch)} />
          ))}
          {isOwner && <button type="button" className="m-whiteboard-tool" onClick={() => void openShare()} disabled={busy === 'share'}><Icon name="share" size={17} /><span>{busy === 'share' ? 'Sharing…' : 'Share'}</span></button>}
        </div>
      </footer>
    </div>
  );
}
