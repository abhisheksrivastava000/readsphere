import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ReportButton } from '../components/ReportButton';
import { apiJson, apiUpload } from '../utils/apiClient';
import { useAutoSave } from '../utils/useAutoSave';
import { useWhiteboardCollab } from '../utils/whiteboardCollab';
import {
  BACKGROUND_COLORS,
  CANVAS_BACKGROUNDS,
  DEFAULT_STYLE,
  FONT_SIZES,
  FONT_STACKS,
  STROKE_COLORS,
  cloneElements,
  createElement,
  defaultShapeSize,
  elementBounds,
  exportBoardToPng,
  fitCamera,
  hitElement,
  hitHandle,
  isDarkColor,
  measureTextElement,
  newId,
  normalizeAbsolutePoints,
  preloadBoardImage,
  renderBoard,
  requestImage,
  resizeElement,
  rotateElementToPointer,
  screenToScene,
  zoomAt,
  type BoardAppState,
  type BoardElement,
  type Camera,
  type ElementStyle,
  type FillStyle,
  type FontFamily,
  type Handle,
  type Point,
  type StrokeStyle,
  type Tool,
} from '../whiteboard/engine';
import '../whiteboard.css';

type BoardSummary = {
  id: string;
  title: string;
  elementCount: number;
  shared: boolean;
  isOwner?: boolean;
  createdAt: string;
  updatedAt: string;
};

type Collaborator = {
  id: string;
  userId: string;
  email: string;
  name: string;
  createdAt: string;
};

type BoardDetail = BoardSummary & {
  elements: BoardElement[];
  appState: BoardAppState;
  shareToken: string | null;
};

type SharedBoard = {
  id: string;
  title: string;
  elements: BoardElement[];
  appState: BoardAppState;
  updatedAt: string;
};

type Inspector = {
  id: string;
  isNew: boolean;
  value: string;
  x: number;
  y: number;
  fontSize: number;
  fontFamily: FontFamily;
  color: string;
  opacity: number;
  angle: number;
};

type Interaction =
  | { kind: 'pan'; startScreen: Point; startCamera: Camera }
  | { kind: 'create'; elementId: string; startScene: Point; snapshot: BoardElement[]; changed: boolean }
  | { kind: 'draw'; elementId: string; points: [number, number][]; snapshot: BoardElement[]; changed: boolean }
  | { kind: 'move'; startScene: Point; origins: Record<string, Point>; snapshot: BoardElement[]; changed: boolean }
  | { kind: 'resize'; handle: Handle; startElement: BoardElement; snapshot: BoardElement[]; changed: boolean }
  | { kind: 'rotate'; startElement: BoardElement; snapshot: BoardElement[]; changed: boolean }
  | { kind: 'erase'; snapshot: BoardElement[]; changed: boolean }
  | { kind: 'marquee'; startScreen: Point; startScene: Point; currentScreen?: Point; additive: boolean };

type BoardIconName =
  | 'hand' | 'select' | 'rect' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'draw' | 'text' | 'image' | 'eraser'
  | 'undo' | 'redo' | 'download' | 'menu' | 'plus' | 'boards' | 'grid' | 'sliders' | 'reset' | 'help' | 'trash'
  | 'check' | 'fit' | 'close' | 'front' | 'back' | 'copy' | 'link';

function BoardIcon({ name, size = 19 }: { name: BoardIconName; size?: number }) {
  const shapes: Record<BoardIconName, JSX.Element> = {
    hand: <path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11m0-5V5a1.5 1.5 0 0 1 3 0v6m0-5a1.5 1.5 0 0 1 3 0v6.5m0-3.5a1.5 1.5 0 0 1 3 0V13c0 4.2-2.7 7.5-7 7.5h-1.6c-2.3 0-3.8-1-5.1-2.8L4 14.6a1.5 1.5 0 0 1 2.4-1.8L8 14.5" />,
    select: <path d="M5 3.5 18.5 12l-6 1.4-2.6 5.7z" />,
    rect: <rect x="4" y="5.5" width="16" height="13" rx="1.5" />,
    diamond: <path d="m12 3 9 9-9 9-9-9z" />,
    ellipse: <ellipse cx="12" cy="12" rx="9" ry="7.5" />,
    arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
    line: <path d="m5 19 14-14" />,
    draw: <path d="m4 20 4.4-1L19 8.5 15.5 5 5 15.6zM13.5 7l3.5 3.5" />,
    text: <path d="M5 7V4.5h14V7M12 4.5v15M9 19.5h6" />,
    image: <><rect x="3" y="4.5" width="18" height="15" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m4.5 17 4.5-4 3 2.5 3-2 4.5 4" /></>,
    eraser: <path d="m14 4 6 6-9 9H6l-3-3zM9 9l6 6" />,
    undo: <><path d="M9 7 5 11l4 4" /><path d="M5 11h8.5a5 5 0 0 1 5 5v1.5" /></>,
    redo: <><path d="m15 7 4 4-4 4" /><path d="M19 11h-8.5a5 5 0 0 0-5 5v1.5" /></>,
    download: <path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19.5h14" />,
    menu: <><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    boards: <><rect x="3.5" y="4" width="17" height="14" rx="2" /><path d="M8 21h8M12 18v3" /><path d="m8 13 2.5-3 2 2 3-3.5" /></>,
    grid: <path d="M4 4h16v16H4zM4 10h16M4 16h16M10 4v16M16 4v16" />,
    sliders: <><path d="M4 7h9m4 0h3M4 12h3m4 0h9M4 17h11m4 0h1" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="17" r="2" /></>,
    reset: <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4.5h4.5" />,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.5a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.2 1-1.2 2M12 17h.01" /></>,
    trash: <path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6" />,
    check: <path d="m5 12 4 4L19 6" />,
    fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
    close: <path d="m18 6-12 12M6 6l12 12" />,
    front: <><path d="M12 19V6m0 0-4.5 4.5M12 6l4.5 4.5" /><path d="M5 3.5h14" /></>,
    back: <><path d="M12 5v13m0 0-4.5-4.5M12 18l4.5-4.5" /><path d="M5 20.5h14" /></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M4 16V6a2 2 0 0 1 2-2h10" /></>,
    link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {shapes[name]}
    </svg>
  );
}

const TOOLS: { id: Tool | 'image'; key: string; label: string; startGroup?: boolean }[] = [
  { id: 'hand', key: 'H', label: 'Hand tool (pan)' },
  { id: 'select', key: 'V', label: 'Select' },
  { id: 'rect', key: 'R', label: 'Rectangle', startGroup: true },
  { id: 'diamond', key: 'D', label: 'Diamond' },
  { id: 'ellipse', key: 'O', label: 'Ellipse' },
  { id: 'arrow', key: 'A', label: 'Arrow', startGroup: true },
  { id: 'line', key: 'L', label: 'Line' },
  { id: 'draw', key: 'P', label: 'Free draw' },
  { id: 'text', key: 'T', label: 'Text', startGroup: true },
  { id: 'image', key: 'I', label: 'Add image' },
  { id: 'eraser', key: 'E', label: 'Eraser' },
];

const FILL_OPTIONS: { id: FillStyle; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'hachure', label: 'Hachure' },
  { id: 'cross-hatch', label: 'Cross' },
  { id: 'solid', label: 'Solid' },
];

const WIDTH_OPTIONS = [
  { value: 1, label: 'Thin' },
  { value: 3, label: 'Bold' },
  { value: 5, label: 'Extra bold' },
];

const STROKE_OPTIONS: { id: StrokeStyle; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'dotted', label: 'Dotted' },
];

const ROUGH_OPTIONS = [
  { value: 0, label: 'Smooth' },
  { value: 1, label: 'Sketchy' },
  { value: 2, label: 'Loose' },
];

const FONT_OPTIONS: { id: FontFamily; label: string }[] = [
  { id: 'hand', label: 'Hand' },
  { id: 'normal', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: 'V / H', label: 'Select / hand tool' },
  { keys: 'R D O', label: 'Rectangle, diamond, ellipse' },
  { keys: 'A L P', label: 'Arrow, line, free draw' },
  { keys: 'T / I', label: 'Text / add image' },
  { keys: 'E', label: 'Eraser' },
  { keys: 'Space + drag', label: 'Pan the canvas' },
  { keys: 'Ctrl/⌘ + scroll', label: 'Zoom at the pointer' },
  { keys: 'Ctrl/⌘ + Z', label: 'Undo' },
  { keys: 'Ctrl/⌘ + Shift + Z', label: 'Redo' },
  { keys: 'Ctrl/⌘ + D', label: 'Duplicate selection' },
  { keys: 'Delete', label: 'Remove selection' },
  { keys: 'Ctrl/⌘ + A', label: 'Select everything' },
  { keys: 'Shift + drag', label: 'Keep shapes and angles even' },
  { keys: 'Shift + click', label: 'Add or remove from selection' },
  { keys: 'G', label: 'Toggle grid' },
  { keys: 'Ctrl/⌘ + S', label: 'Save now' },
];

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `Updated ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function sameElements(a: BoardElement[], b: BoardElement[]) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function styleElement(element: BoardElement, patch: Partial<ElementStyle>): BoardElement {
  const next = { ...element };
  if (patch.strokeColor !== undefined) next.strokeColor = patch.strokeColor;
  if (patch.opacity !== undefined) next.opacity = patch.opacity;
  const isShape = element.type === 'rect' || element.type === 'diamond' || element.type === 'ellipse';
  const isLinear = element.type === 'line' || element.type === 'arrow' || element.type === 'draw';
  if (isShape) {
    if (patch.backgroundColor !== undefined) next.backgroundColor = patch.backgroundColor;
    if (patch.fillStyle !== undefined) next.fillStyle = patch.fillStyle;
  }
  if (isShape || isLinear) {
    if (patch.strokeWidth !== undefined) next.strokeWidth = patch.strokeWidth;
    if (patch.strokeStyle !== undefined) next.strokeStyle = patch.strokeStyle;
    if (patch.roughness !== undefined) next.roughness = patch.roughness;
  }
  if (element.type === 'text') {
    if (patch.fontSize !== undefined) next.fontSize = patch.fontSize;
    if (patch.fontFamily !== undefined) next.fontFamily = patch.fontFamily;
    if (patch.fontSize !== undefined || patch.fontFamily !== undefined) {
      const size = measureTextElement(next.text ?? '', next.fontSize ?? 24, next.fontFamily ?? 'hand');
      next.width = size.width;
      next.height = size.height;
    }
  }
  return next;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function WhiteboardsPage({ onNotify }: { onNotify: (message: string) => void }) {
  const navigate = useNavigate();
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiJson<BoardSummary[]>('/me/whiteboards')
      .then((result) => { if (active) setBoards(result); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load your boards.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadTick]);

  const createBoard = async () => {
    setCreating(true);
    try {
      const created = await apiJson<BoardDetail>('/me/whiteboards', {
        method: 'POST',
        body: JSON.stringify({ title: 'Untitled board' }),
      });
      navigate(`/whiteboard/${created.id}`);
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not create a board.');
    } finally {
      setCreating(false);
    }
  };

  const removeBoard = async (board: BoardSummary) => {
    if (!window.confirm(`Delete “${board.title || 'Untitled board'}”? This cannot be undone.`)) return;
    setDeletingId(board.id);
    try {
      await apiJson(`/me/whiteboards/${encodeURIComponent(board.id)}`, { method: 'DELETE' });
      setBoards((current) => current.filter((item) => item.id !== board.id));
      onNotify('Board deleted.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not delete this board.');
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div className="whiteboards-page">
      <div className="whiteboards-head">
        <div className="page-intro">
          <span className="eyebrow">YOUR CREATIVE SPACE</span>
          <h1>Think it. Draw it.</h1>
          <p>A free canvas for ideas, sketches, maps and stories. No rules, no templates.</p>
        </div>
        <button type="button" className="button button-dark whiteboards-new" disabled={creating} onClick={() => void createBoard()}>
          <BoardIcon name="plus" size={16} /> {creating ? 'Creating…' : 'New board'}
        </button>
      </div>

      {error && (
        <div className="board-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setReloadTick((tick) => tick + 1)}>Try again</button>
        </div>
      )}

      {loading && <div className="board-state-card">Loading your boards…</div>}

      {!loading && !error && boards.length === 0 && (
        <div className="empty-state whiteboards-empty">
          <span className="empty-icon"><BoardIcon name="boards" size={26} /></span>
          <h2>A blank canvas is waiting</h2>
          <p>Start a board. Draw shapes, connect arrows, add notes and images, then share a read-only link.</p>
          <button type="button" className="button button-dark" disabled={creating} onClick={() => void createBoard()}>
            Start drawing <span>↗</span>
          </button>
        </div>
      )}

      {!loading && boards.length > 0 && (
        <div className="board-grid">
          {boards.map((board, index) => (
            <article className="board-card" key={board.id}>
              <Link to={`/whiteboard/${board.id}`} className={`board-card-art art-${(index % 4) + 1}`} aria-label={`Open ${board.title || 'Untitled board'}`}>
                <span className="board-art-shape shape-one" />
                <span className="board-art-shape shape-two" />
                <span className="board-art-arrow">↗</span>
                <span className="board-art-grid" />
              </Link>
              <div className="board-card-copy">
                <div className="board-card-title-row">
                  <Link to={`/whiteboard/${board.id}`} className="board-card-title">{board.title || 'Untitled board'}</Link>
                  {board.shared && <span className="board-shared-pill"><BoardIcon name="link" size={11} /> Shared</span>}
                  {board.isOwner === false && <span className="board-shared-pill">Shared with you</span>}
                </div>
                <span className="board-card-meta">
                  {board.elementCount} {board.elementCount === 1 ? 'element' : 'elements'} · {formatWhen(board.updatedAt)}
                </span>
                <div className="board-card-actions">
                  <Link to={`/whiteboard/${board.id}`} className="button button-dark board-open-button">Open</Link>
                  {board.isOwner !== false && (
                    <button type="button" className="board-text-button is-danger" disabled={deletingId === board.id} onClick={() => void removeBoard(board)}>
                      {deletingId === board.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function SharedWhiteboardPage() {
  const { token = '' } = useParams();
  const [board, setBoard] = useState<SharedBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [imagesTick, setImagesTick] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const panRef = useRef<{ startX: number; startY: number; camX: number; camY: number } | null>(null);
  const authenticated = Boolean(window.sessionStorage.getItem('readsphere-access-token'));

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiJson<SharedBoard>(`/whiteboards/shared/${encodeURIComponent(token)}`)
      .then((result) => {
        if (!active) return;
        setBoard(result);
        const rect = stageRef.current?.getBoundingClientRect();
        setCamera(result.elements.length && rect ? fitCamera(result.elements, rect.width, rect.height) : { x: 0, y: 0, zoom: 1 });
      })
      .catch((cause: unknown) => {
        if (active) {
          setBoard(null);
          setError(cause instanceof Error ? cause.message : 'This board is not available.');
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, reloadTick]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      setSize({ width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * 0.0015)));
        setCamera((current) => zoomAt(current, px, py, current.zoom * factor));
      } else {
        setCamera((current) => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
      }
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !board || size.width < 1 || size.height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const targetWidth = Math.round(size.width * ratio);
    const targetHeight = Math.round(size.height * ratio);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    renderBoard(context, board.elements, camera, {
      width: size.width,
      height: size.height,
      background: board.appState.background,
      grid: board.appState.grid,
    });
    for (const element of board.elements) {
      if (element.type === 'image' && element.src) requestImage(element.src, () => setImagesTick((tick) => tick + 1));
    }
  }, [board, camera, size, imagesTick]);

  const zoomBy = (factor: number) => {
    setCamera((current) => zoomAt(current, size.width / 2 || 400, size.height / 2 || 300, current.zoom * factor));
  };
  const fitView = () => {
    if (board) setCamera(fitCamera(board.elements, size.width, size.height));
  };
  const startPan = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!board) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    panRef.current = {
      startX: event.clientX - (rect?.left ?? 0),
      startY: event.clientY - (rect?.top ?? 0),
      camX: cameraRef.current.x,
      camY: cameraRef.current.y,
    };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  };
  const movePan = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const pan = panRef.current;
    if (!pan) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    const x = event.clientX - (rect?.left ?? 0);
    const y = event.clientY - (rect?.top ?? 0);
    setCamera((current) => ({ ...current, x: pan.camX + (x - pan.startX), y: pan.camY + (y - pan.startY) }));
  };
  const endPan = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    panRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
  };
  const handleExport = async () => {
    if (!board || !board.elements.length) return;
    setExporting(true);
    try {
      const result = await exportBoardToPng(board.elements, board.appState, board.title);
      if (!result) throw new Error('Could not export this board.');
      downloadBlob(result.blob, result.filename);
      setNotice('');
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Could not export this board.');
    } finally {
      setExporting(false);
    }
  };

  const darkCanvas = isDarkColor(board?.appState.background ?? '#ffffff');

  return (
    <div className="whiteboard-shared-page">
      <header className="shared-board-head">
        <Link to={authenticated ? '/whiteboards' : '/login'} className="brand shared-board-brand">
          <span className="brand-mark"><Icon name="book" size={20} /></span>
          <span className="brand-name">readsphere<span>.</span></span>
        </Link>
        <div className="shared-board-title">
          <strong>{board?.title || (loading ? 'Opening board…' : 'Shared board')}</strong>
          <span>Read-only whiteboard{board ? ` · ${formatWhen(board.updatedAt)}` : ''}</span>
        </div>
        <div className="shared-board-actions">
          {board && !loading && (
            <button type="button" className="board-button" disabled={exporting} onClick={() => void handleExport()}>
              <BoardIcon name="download" size={15} /><span>{exporting ? 'Exporting…' : 'Export'}</span>
            </button>
          )}
          {board && !loading && authenticated && (
            <ReportButton targetType="WHITEBOARD" targetId={board.id} label="Report" className="board-button" />
          )}
          <Link className="board-button board-button-primary" to={authenticated ? '/whiteboards' : '/login'}>
            {authenticated ? 'My boards' : 'Sign in'}
          </Link>
        </div>
      </header>
      <div className="board-stage board-stage-shared" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="board-canvas"
          aria-label="Shared whiteboard canvas"
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onContextMenu={(event) => event.preventDefault()}
        />
        {loading && <div className="board-overlay-message">Loading board…</div>}
        {!loading && error && (
          <div className="board-overlay-message is-error" role="alert">
            <strong>Board unavailable</strong>
            <p>{error}</p>
            <div className="board-overlay-actions">
              <button type="button" className="button button-dark" onClick={() => setReloadTick((tick) => tick + 1)}>Try again</button>
              <Link className="button button-outline" to={authenticated ? '/whiteboards' : '/login'}>Go back</Link>
            </div>
          </div>
        )}
        {!loading && !error && board && board.elements.length === 0 && (
          <div className={`board-welcome ${darkCanvas ? 'is-dark' : ''}`}>
            <span className="board-welcome-mark"><Icon name="sparkle" size={20} /></span>
            <h2>{board.title || 'Untitled board'}</h2>
            <p>This shared board is empty right now.</p>
          </div>
        )}
        {board && !error && (
          <div className="board-zoom" role="group" aria-label="Zoom controls">
            <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out"><Icon name="minus" size={16} /></button>
            <button type="button" className="board-zoom-value" onClick={() => zoomBy(1 / camera.zoom)} title="Reset zoom to 100%">{Math.round(camera.zoom * 100)}%</button>
            <button type="button" onClick={() => zoomBy(1.2)} aria-label="Zoom in"><Icon name="plus" size={16} /></button>
            <span className="board-zoom-rule" />
            <button type="button" onClick={fitView} aria-label="Fit to content" title="Fit to content"><BoardIcon name="fit" size={16} /></button>
          </div>
        )}
        {board && !loading && !error && <span className="shared-view-pill">View only</span>}
        {notice && <div className="shared-board-notice" role="alert">{notice}</div>}
      </div>
    </div>
  );
}

export function WhiteboardEditorPage({ onNotify, embedded = false }: { onNotify: (message: string) => void; embedded?: boolean }) {
  const { id = '' } = useParams();
  const boardId = id;
  const navigate = useNavigate();
  const location = useLocation();
  const cameFromNotepad = (location.state as { from?: string } | null)?.from === '/notepad';
  const backPath = cameFromNotepad ? '/notepad' : '/whiteboards';
  const backLabel = cameFromNotepad ? 'Back to notepad' : 'All whiteboards';

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [title, setTitleState] = useState('Untitled board');
  const [elements, setElementsState] = useState<BoardElement[]>([]);
  const [appState, setAppStateState] = useState<BoardAppState>({ background: '#ffffff', grid: false });
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [tool, setToolState] = useState<Tool>('select');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [style, setStyleState] = useState<ElementStyle>(DEFAULT_STYLE);
  const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [revision, setRevision] = useState(0);
  const [imagesTick, setImagesTick] = useState(0);
  const [historyTick, setHistoryTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => (typeof window === 'undefined' ? true : !embedded && window.innerWidth > 900));
  const [inspector, setInspector] = useState<Inspector | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [isOwner, setIsOwner] = useState(true);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const shareRef = useRef<HTMLDivElement>(null);
  const shareButtonRef = useRef<HTMLButtonElement>(null);

  const elementsRef = useRef(elements);
  elementsRef.current = elements;
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const selectedRef = useRef(selectedIds);
  selectedRef.current = selectedIds;
  const styleRef = useRef(style);
  styleRef.current = style;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const spaceRef = useRef(false);
  const inspectorRef = useRef(inspector);
  inspectorRef.current = inspector;
  const interactionRef = useRef<Interaction | null>(null);
  const undoRef = useRef<BoardElement[][]>([]);
  const redoRef = useRef<BoardElement[][]>([]);
  const styleSnapshotRef = useRef<BoardElement[] | null>(null);
  const ignoreTextBlurRef = useRef(false);
  const lastPointerRef = useRef<Point>({ x: 0, y: 0 });
  const pointerInsideRef = useRef(false);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const pasteHandlerRef = useRef<(event: ClipboardEvent) => void>(() => undefined);

  const bumpRevision = () => setRevision((value) => value + 1);

  const saveBoard = async () => {
    await apiJson<BoardDetail>(`/me/whiteboards/${encodeURIComponent(boardId)}`, {
      method: 'PUT',
      body: JSON.stringify({ title, elements, appState }),
    });
  };
  const autoSave = useAutoSave(`whiteboard-${boardId}-${revision}`, loaded && Boolean(boardId), saveBoard, embedded ? 500 : 900);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setLoadError('');
    apiJson<BoardDetail>(`/me/whiteboards/${encodeURIComponent(boardId)}`)
      .then((board) => {
        if (!active) return;
        const loadedAppState = board.appState ?? { background: '#ffffff', grid: false };
        const loadedElements = board.elements ?? [];
        elementsRef.current = loadedElements;
        setElementsState(loadedElements);
        setTitleState(board.title || 'Untitled board');
        setAppStateState(loadedAppState);
        setShareToken(board.shareToken ?? null);
        setIsOwner(board.isOwner !== false);
        setCollaborators([]);
        setStyleState(DEFAULT_STYLE);
        setSelectedIds([]);
        setToolState('select');
        setInspector(null);
        inspectorRef.current = null;
        undoRef.current = [];
        redoRef.current = [];
        setMarquee(null);
        setMenuOpen(false);
        setShareOpen(false);
        const rect = stageRef.current?.getBoundingClientRect();
        setCameraState(loadedElements.length && rect ? fitCamera(loadedElements, rect.width, rect.height) : { x: 0, y: 0, zoom: 1 });
        setLoaded(true);
      })
      .catch((cause: unknown) => {
        if (active) setLoadError(cause instanceof Error ? cause.message : 'Could not load this board.');
      });
    return () => { active = false; };
  }, [boardId, reloadTick]);

  const { live: collabLive, count: collabCount } = useWhiteboardCollab({
    boardId,
    enabled: loaded,
    title,
    elements,
    appState,
    onRemote: (board) => {
      setTitleState(board.title);
      elementsRef.current = board.elements;
      setElementsState(board.elements);
      setAppStateState(board.appState);
      setSelectedIds((current) => current.filter((selected) => board.elements.some((element) => element.id === selected)));
    },
    onError: onNotify,
  });

  useEffect(() => {
    if (!shareOpen || !isOwner) return;
    let active = true;
    apiJson<Collaborator[]>(`/me/whiteboards/${encodeURIComponent(boardId)}/collaborators`)
      .then((list) => { if (active) setCollaborators(list); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [shareOpen, isOwner, boardId]);

  useEffect(() => {
    if (!loaded) return;
    const node = stageRef.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      setSize({ width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [loaded]);

  useEffect(() => {
    if (!loaded) return;
    const node = stageRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * 0.0015)));
        setCameraState((cur) => zoomAt(cur, px, py, cur.zoom * factor));
      } else {
        setCameraState((cur) => ({ ...cur, x: cur.x - event.deltaX, y: cur.y - event.deltaY }));
      }
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [loaded]);

  useEffect(() => {
    if (!loaded) return;
    const canvas = canvasRef.current;
    if (!canvas || size.width < 1 || size.height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const targetWidth = Math.round(size.width * ratio);
    const targetHeight = Math.round(size.height * ratio);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const hiddenTextId = inspector?.id;
    const visibleElements = hiddenTextId ? elements.filter((element) => element.id !== hiddenTextId) : elements;
    renderBoard(context, visibleElements, camera, {
      width: size.width,
      height: size.height,
      background: appState.background,
      grid: appState.grid,
      selection: { ids: selectedIds.filter((selected) => selected !== hiddenTextId), showHandles: !inspector },
    });
    for (const element of elements) {
      if (element.type === 'image' && element.src) requestImage(element.src, () => setImagesTick((tick) => tick + 1));
    }
  }, [loaded, elements, camera, appState, size, selectedIds, imagesTick, inspector?.id]);

  useEffect(() => {
    if (!inspector) return;
    const node = textAreaRef.current;
    if (!node) return;
    node.focus();
    if (!inspector.isNew) node.select();
  }, [inspector?.id]);

  useEffect(() => {
    if (!menuOpen && !shareOpen) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuOpen && !menuRef.current?.contains(target) && !menuButtonRef.current?.contains(target)) setMenuOpen(false);
      if (shareOpen && !shareRef.current?.contains(target) && !shareButtonRef.current?.contains(target)) setShareOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [menuOpen, shareOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event);
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => pasteHandlerRef.current(event);
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const cloneCurrent = () => cloneElements(elementsRef.current);

  const replaceElement = (updated: BoardElement) => {
    const next = elementsRef.current.map((element) => (element.id === updated.id ? updated : element));
    elementsRef.current = next;
    setElementsState(next);
  };

  const pushUndo = (snapshot: BoardElement[]) => {
    undoRef.current.push(snapshot);
    if (undoRef.current.length > 80) undoRef.current.shift();
    redoRef.current = [];
    setHistoryTick((tick) => tick + 1);
  };

  const finishInteraction = (snapshot: BoardElement[], changed: boolean) => {
    if (!changed) return;
    pushUndo(snapshot);
    bumpRevision();
  };

  const commitElements = (next: BoardElement[], snapshot: BoardElement[]) => {
    pushUndo(snapshot);
    elementsRef.current = next;
    setElementsState(next);
    bumpRevision();
  };

  const setTool = (next: Tool) => {
    setToolState(next);
  };

  const setElements = (next: BoardElement[]) => {
    elementsRef.current = next;
    setElementsState(next);
  };

  const undo = () => {
    const previous = undoRef.current.pop();
    if (!previous) return;
    redoRef.current.push(cloneCurrent());
    setElements(cloneElements(previous));
    const ids = new Set(previous.map((element) => element.id));
    setSelectedIds((current) => current.filter((selected) => ids.has(selected)));
    interactionRef.current = null;
    setMarquee(null);
    bumpRevision();
    setHistoryTick((tick) => tick + 1);
  };

  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(cloneCurrent());
    setElements(cloneElements(next));
    const ids = new Set(next.map((element) => element.id));
    setSelectedIds((current) => current.filter((selected) => ids.has(selected)));
    interactionRef.current = null;
    setMarquee(null);
    bumpRevision();
    setHistoryTick((tick) => tick + 1);
  };

  const syncStyleFromElement = (element: BoardElement) => {
    const current = styleRef.current;
    const next: ElementStyle = {
      strokeColor: element.strokeColor,
      backgroundColor: element.type === 'rect' || element.type === 'diamond' || element.type === 'ellipse' ? element.backgroundColor : current.backgroundColor,
      fillStyle: element.fillStyle,
      strokeWidth: element.strokeWidth,
      strokeStyle: element.strokeStyle,
      roughness: element.roughness,
      opacity: element.opacity,
      fontSize: element.fontSize ?? current.fontSize,
      fontFamily: element.fontFamily ?? current.fontFamily,
    };
    styleRef.current = next;
    setStyleState(next);
  };

  const patchStyle = (patch: Partial<ElementStyle>, withHistory = true) => {
    const nextStyle = { ...styleRef.current, ...patch };
    styleRef.current = nextStyle;
    setStyleState(nextStyle);
    const ids = selectedRef.current;
    if (!ids.length) return;
    if (withHistory) pushUndo(cloneCurrent());
    const next = elementsRef.current.map((element) => (ids.includes(element.id) ? styleElement(element, patch) : element));
    setElements(next);
    bumpRevision();
  };

  const beginSlider = () => {
    styleSnapshotRef.current = cloneCurrent();
  };

  const endSlider = () => {
    const snapshot = styleSnapshotRef.current;
    styleSnapshotRef.current = null;
    if (snapshot && !sameElements(snapshot, elementsRef.current)) pushUndo(snapshot);
  };

  const deleteSelection = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    commitElements(elementsRef.current.filter((element) => !ids.includes(element.id)), cloneCurrent());
    setSelectedIds([]);
  };

  const duplicateSelection = () => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const copies = elementsRef.current
      .filter((element) => ids.includes(element.id))
      .map((element) => ({ ...element, id: newId(), x: element.x + 24, y: element.y + 24 }));
    commitElements([...elementsRef.current, ...copies], cloneCurrent());
    setSelectedIds(copies.map((copy) => copy.id));
  };

  const reorderSelection = (direction: 'front' | 'back') => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const selected = elementsRef.current.filter((element) => ids.includes(element.id));
    const rest = elementsRef.current.filter((element) => !ids.includes(element.id));
    commitElements(direction === 'front' ? [...rest, ...selected] : [...selected, ...rest], cloneCurrent());
  };

  const selectAll = () => {
    setTool('select');
    setSelectedIds(elementsRef.current.map((element) => element.id));
  };

  const nudge = (key: string, large: boolean) => {
    const ids = selectedRef.current;
    if (!ids.length) return;
    const step = large ? 10 : 1;
    const dx = key === 'arrowright' ? step : key === 'arrowleft' ? -step : 0;
    const dy = key === 'arrowdown' ? step : key === 'arrowup' ? -step : 0;
    if (!dx && !dy) return;
    const next = elementsRef.current.map((element) => (ids.includes(element.id) ? { ...element, x: element.x + dx, y: element.y + dy } : element));
    commitElements(next, cloneCurrent());
  };

  const setBackground = (color: string) => {
    setAppStateState((current) => ({ ...current, background: color }));
    bumpRevision();
  };

  const toggleGrid = () => {
    setAppStateState((current) => ({ ...current, grid: !current.grid }));
    bumpRevision();
  };

  const resetCanvas = () => {
    setMenuOpen(false);
    if (!elementsRef.current.length) return;
    commitElements([], cloneCurrent());
    setSelectedIds([]);
    inspectorRef.current = null;
    setInspector(null);
    onNotify('Canvas cleared. Use Undo to bring it back.');
  };

  const zoomBy = (factor: number) => {
    setCameraState((current) => zoomAt(current, size.width / 2 || 400, size.height / 2 || 300, current.zoom * factor));
  };

  const resetZoom = () => {
    setCameraState((current) => zoomAt(current, size.width / 2 || 400, size.height / 2 || 300, 1));
  };

  const fitView = () => {
    setCameraState(fitCamera(elementsRef.current, size.width, size.height));
  };

  const saveNow = async () => {
    const ok = await autoSave.flush();
    onNotify(ok ? 'Board saved.' : 'Could not save the board. Check your connection and try again.');
  };

  const handleExport = async () => {
    if (!elementsRef.current.length) {
      onNotify('Add something to the board before exporting.');
      return;
    }
    setExporting(true);
    try {
      const result = await exportBoardToPng(elementsRef.current, appState, title);
      if (!result) throw new Error('Could not export this board.');
      downloadBlob(result.blob, result.filename);
      onNotify('Image exported.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not export this board.');
    } finally {
      setExporting(false);
    }
  };

  const placementScene = (): Point => {
    const stage = stageRef.current;
    const width = stage?.clientWidth ?? 0;
    const height = stage?.clientHeight ?? 0;
    const last = lastPointerRef.current;
    if (pointerInsideRef.current && width > 0 && height > 0 && last.x >= 0 && last.y >= 0 && last.x <= width && last.y <= height) {
      return screenToScene(cameraRef.current, last.x, last.y);
    }
    return screenToScene(cameraRef.current, width / 2 || 400, height / 2 || 300);
  };

  const openInspector = (next: Inspector) => {
    ignoreTextBlurRef.current = false;
    inspectorRef.current = next;
    setInspector(next);
  };

  const cancelTextEdit = () => {
    ignoreTextBlurRef.current = true;
    inspectorRef.current = null;
    setInspector(null);
  };

  const commitTextEditor = () => {
    const editor = inspectorRef.current;
    if (!editor) return;
    inspectorRef.current = null;
    setInspector(null);
    const value = editor.value.replace(/\r/g, '');
    const snapshot = cloneCurrent();
    if (!value.trim()) {
      if (editor.isNew) return;
      commitElements(elementsRef.current.filter((element) => element.id !== editor.id), snapshot);
      setSelectedIds([]);
      return;
    }
    const metrics = measureTextElement(value, editor.fontSize, editor.fontFamily);
    if (editor.isNew) {
      const element = createElement(
        'text',
        editor.x,
        editor.y,
        metrics.width,
        metrics.height,
        { ...styleRef.current, fontSize: editor.fontSize, fontFamily: editor.fontFamily, strokeColor: editor.color, opacity: editor.opacity },
        {
          id: editor.id,
          text: value,
          fontSize: editor.fontSize,
          fontFamily: editor.fontFamily,
          strokeColor: editor.color,
          opacity: editor.opacity,
          width: metrics.width,
          height: metrics.height,
        },
      );
      commitElements([...elementsRef.current, element], snapshot);
      setSelectedIds([element.id]);
      const nextStyle = { ...styleRef.current, fontSize: editor.fontSize, fontFamily: editor.fontFamily };
      styleRef.current = nextStyle;
      setStyleState(nextStyle);
    } else {
      const next = elementsRef.current.map((element) => (
        element.id === editor.id ? { ...element, text: value, width: metrics.width, height: metrics.height } : element
      ));
      commitElements(next, snapshot);
      setSelectedIds([editor.id]);
    }
    setTool('select');
  };

  const addPastedText = (value: string) => {
    const point = placementScene();
    const fontSize = styleRef.current.fontSize;
    const metrics = measureTextElement(value, fontSize, styleRef.current.fontFamily);
    const element = createElement('text', point.x, point.y - fontSize * 0.6, metrics.width, metrics.height, styleRef.current, { text: value });
    commitElements([...elementsRef.current, element], cloneCurrent());
    setSelectedIds([element.id]);
    setTool('select');
    setPanelOpen(true);
  };

  const uploadBoardImage = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('Choose an image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Images must be 5 MB or smaller.');
      return;
    }
    try {
      const uploaded = await apiUpload<{ id: string; url: string }>('/space/media', file);
      const natural = await preloadBoardImage(uploaded.url);
      const maxWidth = 360;
      const width = Math.min(maxWidth, natural.width || maxWidth);
      const height = Math.max(40, width * ((natural.height || 270) / (natural.width || 360)));
      const point = placementScene();
      const element = createElement('image', point.x - width / 2, point.y - height / 2, width, height, styleRef.current, {
        src: uploaded.url,
        name: file.name,
      });
      commitElements([...elementsRef.current, element], cloneCurrent());
      setImagesTick((tick) => tick + 1);
      setSelectedIds([element.id]);
      setTool('select');
      setPanelOpen(true);
      onNotify('Image added to the board.');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not upload this image.');
    }
  };

  const inviteCollaborator = async (event: FormEvent) => {
    event.preventDefault();
    const email = inviteEmail.trim();
    if (!email) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      const list = await apiJson<Collaborator[]>(`/me/whiteboards/${encodeURIComponent(boardId)}/collaborators`, {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setCollaborators(list);
      setInviteEmail('');
      onNotify('Editor added. They can open this board from their whiteboards.');
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : 'Could not add this editor.');
    } finally {
      setInviteBusy(false);
    }
  };

  const removeCollaborator = async (userId: string) => {
    setInviteBusy(true);
    setInviteError('');
    try {
      const list = await apiJson<Collaborator[]>(`/me/whiteboards/${encodeURIComponent(boardId)}/collaborators/${encodeURIComponent(userId)}`, { method: 'DELETE' });
      setCollaborators(list);
      onNotify('Editor removed.');
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : 'Could not remove this editor.');
    } finally {
      setInviteBusy(false);
    }
  };

  const enableShare = async () => {
    setSharing(true);
    setShareError('');
    try {
      const result = await apiJson<{ shareToken: string; shared: boolean }>(`/me/whiteboards/${encodeURIComponent(boardId)}/share`, { method: 'POST' });
      setShareToken(result.shareToken);
    } catch (cause) {
      setShareError(cause instanceof Error ? cause.message : 'Could not create a share link.');
    } finally {
      setSharing(false);
    }
  };

  const disableShare = async () => {
    setShareError('');
    try {
      await apiJson(`/me/whiteboards/${encodeURIComponent(boardId)}/share`, { method: 'DELETE' });
      setShareToken(null);
      onNotify('Sharing is off. The old link no longer works.');
    } catch (cause) {
      setShareError(cause instanceof Error ? cause.message : 'Could not stop sharing.');
    }
  };

  const shareUrl = shareToken ? `${window.location.origin}/board/shared/${shareToken}` : '';

  const copyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onNotify('Read-only link copied.');
    } catch {
      onNotify('Copy the link from the box.');
    }
  };

  const toggleShare = () => {
    if (shareOpen) {
      setShareOpen(false);
      return;
    }
    setMenuOpen(false);
    setShareOpen(true);
    setShareError('');
    if (!shareToken) void enableShare();
  };

  const createNewBoard = async () => {
    setMenuOpen(false);
    await autoSave.flush().catch(() => undefined);
    try {
      const created = await apiJson<BoardDetail>('/me/whiteboards', {
        method: 'POST',
        body: JSON.stringify({ title: 'Untitled board' }),
      });
      navigate(`/whiteboard/${created.id}`, { state: cameFromNotepad ? { from: '/notepad' } : undefined });
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not create a board.');
    }
  };

  const deleteBoard = async () => {
    if (!window.confirm(`Delete “${title.trim() || 'Untitled board'}”? This cannot be undone.`)) return;
    setMenuOpen(false);
    try {
      await apiJson(`/me/whiteboards/${encodeURIComponent(boardId)}`, { method: 'DELETE' });
      autoSave.cancel();
      onNotify('Board deleted.');
      navigate(backPath);
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not delete this board.');
    }
  };

  const pointerPoint = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const screen = { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
    lastPointerRef.current = screen;
    return { screen, scene: screenToScene(cameraRef.current, screen.x, screen.y) };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (inspectorRef.current) {
      commitTextEditor();
      return;
    }
    setMenuOpen(false);
    setShareOpen(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { screen, scene } = pointerPoint(event);
    pointerInsideRef.current = true;
    if (toolRef.current === 'text') {
      event.preventDefault();
      const fontSize = styleRef.current.fontSize;
      openInspector({
        id: newId(),
        isNew: true,
        value: '',
        x: scene.x,
        y: scene.y - fontSize * 0.6,
        fontSize,
        fontFamily: styleRef.current.fontFamily,
        color: styleRef.current.strokeColor,
        opacity: styleRef.current.opacity,
        angle: 0,
      });
      return;
    }
    try { canvas.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    const zoom = cameraRef.current.zoom;
    if (event.button === 1 || spaceRef.current || toolRef.current === 'hand') {
      interactionRef.current = { kind: 'pan', startScreen: screen, startCamera: { ...cameraRef.current } };
      return;
    }
    const activeTool = toolRef.current;
    if (activeTool === 'eraser') {
      const snapshot = cloneCurrent();
      const hit = hitElement(elementsRef.current, scene.x, scene.y, zoom);
      let changed = false;
      if (hit) {
        const next = elementsRef.current.filter((element) => element.id !== hit.id);
        setElements(next);
        setSelectedIds((current) => current.filter((selected) => selected !== hit.id));
        changed = true;
      }
      interactionRef.current = { kind: 'erase', snapshot, changed };
      return;
    }
    if (activeTool === 'select') {
      const handle = hitHandle(elementsRef.current, selectedRef.current, scene.x, scene.y, zoom);
      if (handle) {
        const element = elementsRef.current.find((item) => item.id === selectedRef.current[0]);
        if (element) {
          const snapshot = cloneCurrent();
          if (handle === 'rotate') interactionRef.current = { kind: 'rotate', startElement: { ...element }, snapshot, changed: false };
          else interactionRef.current = { kind: 'resize', handle, startElement: { ...element }, snapshot, changed: false };
          return;
        }
      }
      const hit = hitElement(elementsRef.current, scene.x, scene.y, zoom);
      if (hit) {
        let nextSelection = selectedRef.current;
        if (event.shiftKey) {
          nextSelection = nextSelection.includes(hit.id) ? nextSelection.filter((selected) => selected !== hit.id) : [...nextSelection, hit.id];
          setSelectedIds(nextSelection);
          return;
        }
        if (!nextSelection.includes(hit.id)) {
          nextSelection = [hit.id];
          setSelectedIds(nextSelection);
        }
        syncStyleFromElement(hit);
        const origins: Record<string, Point> = {};
        for (const element of elementsRef.current) {
          if (nextSelection.includes(element.id)) origins[element.id] = { x: element.x, y: element.y };
        }
        interactionRef.current = { kind: 'move', startScene: scene, origins, snapshot: cloneCurrent(), changed: false };
        return;
      }
      if (!event.shiftKey) setSelectedIds([]);
      interactionRef.current = { kind: 'marquee', startScreen: screen, startScene: scene, additive: event.shiftKey };
      setMarquee({ x: screen.x, y: screen.y, width: 0, height: 0 });
      return;
    }
    const snapshot = cloneCurrent();
    if (activeTool === 'draw') {
      const element = createElement('draw', scene.x, scene.y, 1, 1, styleRef.current, { points: [[0, 0]] });
      setElements([...elementsRef.current, element]);
      setSelectedIds([element.id]);
      interactionRef.current = { kind: 'draw', elementId: element.id, points: [[scene.x, scene.y]], snapshot, changed: false };
      return;
    }
    const base = createElement(activeTool, scene.x, scene.y, 0, 0, styleRef.current, activeTool === 'line' || activeTool === 'arrow' ? { points: [[0, 0], [0, 0]] } : {});
    setElements([...elementsRef.current, base]);
    setSelectedIds([base.id]);
    interactionRef.current = { kind: 'create', elementId: base.id, startScene: scene, snapshot, changed: false };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const { screen, scene } = pointerPoint(event);
    pointerInsideRef.current = true;
    const interaction = interactionRef.current;
    if (!interaction) return;
    if (interaction.kind === 'pan') {
      setCameraState({
        ...interaction.startCamera,
        x: interaction.startCamera.x + (screen.x - interaction.startScreen.x),
        y: interaction.startCamera.y + (screen.y - interaction.startScreen.y),
      });
      return;
    }
    const zoom = cameraRef.current.zoom;
    if (interaction.kind === 'marquee') {
      interaction.currentScreen = screen;
      const x = Math.min(interaction.startScreen.x, screen.x);
      const y = Math.min(interaction.startScreen.y, screen.y);
      setMarquee({ x, y, width: Math.abs(screen.x - interaction.startScreen.x), height: Math.abs(screen.y - interaction.startScreen.y) });
      return;
    }
    if (interaction.kind === 'draw') {
      const last = interaction.points[interaction.points.length - 1];
      if (Math.hypot(scene.x - last[0], scene.y - last[1]) * zoom < 2.2) return;
      interaction.points.push([scene.x, scene.y]);
      const box = normalizeAbsolutePoints(interaction.points);
      const current = elementsRef.current.find((element) => element.id === interaction.elementId);
      if (!current) return;
      replaceElement({ ...current, x: box.x, y: box.y, width: box.width, height: box.height, points: box.points });
      interaction.changed = true;
      return;
    }
    if (interaction.kind === 'create') {
      const current = elementsRef.current.find((element) => element.id === interaction.elementId);
      if (!current) return;
      const startX = interaction.startScene.x;
      const startY = interaction.startScene.y;
      let dx = scene.x - startX;
      let dy = scene.y - startY;
      if (event.shiftKey) {
        if (current.type === 'rect' || current.type === 'ellipse' || current.type === 'diamond') {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          dx = (dx < 0 ? -1 : 1) * side;
          dy = (dy < 0 ? -1 : 1) * side;
        } else {
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const length = Math.hypot(dx, dy);
          dx = Math.cos(angle) * length;
          dy = Math.sin(angle) * length;
        }
      }
      const x = Math.min(startX, startX + dx);
      const y = Math.min(startY, startY + dy);
      if (current.type === 'line' || current.type === 'arrow') {
        const width = Math.max(Math.abs(dx), 1);
        const height = Math.max(Math.abs(dy), 1);
        const flatX = Math.abs(dx) < 0.0001;
        const flatY = Math.abs(dy) < 0.0001;
        const startPx = flatX ? 0.5 : startX <= startX + dx ? 0 : 1;
        const endPx = flatX ? 0.5 : startX <= startX + dx ? 1 : 0;
        const startPy = flatY ? 0.5 : startY <= startY + dy ? 0 : 1;
        const endPy = flatY ? 0.5 : startY <= startY + dy ? 1 : 0;
        replaceElement({ ...current, x, y, width, height, points: [[startPx, startPy], [endPx, endPy]] });
      } else {
        replaceElement({ ...current, x, y, width: Math.abs(dx), height: Math.abs(dy) });
      }
      interaction.changed = Math.abs(dx) > 1 || Math.abs(dy) > 1;
      return;
    }
    if (interaction.kind === 'move') {
      let dx = scene.x - interaction.startScene.x;
      let dy = scene.y - interaction.startScene.y;
      if (event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      setElements(elementsRef.current.map((element) => {
        const origin = interaction.origins[element.id];
        return origin ? { ...element, x: origin.x + dx, y: origin.y + dy } : element;
      }));
      interaction.changed = Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001;
      return;
    }
    if (interaction.kind === 'resize') {
      replaceElement(resizeElement(interaction.startElement, interaction.handle, scene));
      interaction.changed = true;
      return;
    }
    if (interaction.kind === 'rotate') {
      replaceElement(rotateElementToPointer(interaction.startElement, scene, event.shiftKey));
      interaction.changed = true;
      return;
    }
    if (interaction.kind === 'erase') {
      const hit = hitElement(elementsRef.current, scene.x, scene.y, zoom);
      if (hit) {
        setElements(elementsRef.current.filter((element) => element.id !== hit.id));
        setSelectedIds((current) => current.filter((selected) => selected !== hit.id));
        interaction.changed = true;
      }
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const interaction = interactionRef.current;
    if (!interaction) return;
    interactionRef.current = null;
    try { canvasRef.current?.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (interaction.kind === 'pan') return;
    if (interaction.kind === 'marquee') {
      setMarquee(null);
      if (interaction.currentScreen) {
        const end = screenToScene(cameraRef.current, interaction.currentScreen.x, interaction.currentScreen.y);
        const minX = Math.min(interaction.startScene.x, end.x);
        const maxX = Math.max(interaction.startScene.x, end.x);
        const minY = Math.min(interaction.startScene.y, end.y);
        const maxY = Math.max(interaction.startScene.y, end.y);
        if (Math.abs(maxX - minX) > 2 / cameraRef.current.zoom || Math.abs(maxY - minY) > 2 / cameraRef.current.zoom) {
          const picked = elementsRef.current.filter((element) => {
            const box = elementBounds(element);
            return box.minX < maxX && box.maxX > minX && box.minY < maxY && box.maxY > minY;
          }).map((element) => element.id);
          if (picked.length) setSelectedIds(interaction.additive ? [...new Set([...selectedRef.current, ...picked])] : picked);
        }
      }
      return;
    }
    if (interaction.kind === 'create') {
      const current = elementsRef.current.find((element) => element.id === interaction.elementId);
      if (current && current.type !== 'line' && current.type !== 'arrow' && current.width < 3 && current.height < 3) {
        replaceElement({ ...current, ...defaultShapeSize(current.type, interaction.startScene.x, interaction.startScene.y) });
        interaction.changed = true;
      }
      finishInteraction(interaction.snapshot, interaction.changed);
      setTool('select');
      setSelectedIds([interaction.elementId]);
      return;
    }
    if (interaction.kind === 'draw') {
      if (interaction.points.length < 2 || !interaction.changed) {
        setElements(elementsRef.current.filter((element) => element.id !== interaction.elementId));
        setSelectedIds([]);
        return;
      }
      finishInteraction(interaction.snapshot, true);
      setTool('select');
      setSelectedIds([interaction.elementId]);
      return;
    }
    finishInteraction(interaction.snapshot, interaction.changed);
  };

  const onDoubleClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    if (toolRef.current !== 'select') return;
    const { scene } = pointerPoint(event);
    const hit = hitElement(elementsRef.current, scene.x, scene.y, cameraRef.current.zoom);
    if (hit?.type === 'text') {
      openInspector({
        id: hit.id,
        isNew: false,
        value: hit.text ?? '',
        x: hit.x,
        y: hit.y,
        fontSize: hit.fontSize ?? 24,
        fontFamily: hit.fontFamily ?? 'hand',
        color: hit.strokeColor,
        opacity: hit.opacity,
        angle: hit.angle,
      });
    }
  };

  const onToolClick = (toolId: Tool | 'image') => {
    if (toolId === 'image') {
      imageInputRef.current?.click();
      return;
    }
    if (inspectorRef.current) commitTextEditor();
    setTool(toolId);
  };

  const onImageInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void uploadBoardImage(file);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!loaded) return;
    const target = event.target as HTMLElement | null;
    const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
    if (typing) return;
    if (helpOpen) {
      if (event.key === 'Escape' || event.key === '?') {
        event.preventDefault();
        setHelpOpen(false);
      }
      return;
    }
    if (event.code === 'Space') {
      if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
      event.preventDefault();
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpaceHeld(true);
      }
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod) {
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (event.shiftKey && key === 'e') {
        event.preventDefault();
        void handleExport();
        return;
      }
      if (key === 's') {
        event.preventDefault();
        void saveNow();
        return;
      }
      if (key === 'a') {
        event.preventDefault();
        selectAll();
        return;
      }
      if (key === 'd') {
        event.preventDefault();
        duplicateSelection();
        return;
      }
      if (key === '0') {
        event.preventDefault();
        resetZoom();
        return;
      }
      if (key === '=' || key === '+') {
        event.preventDefault();
        zoomBy(1.15);
        return;
      }
      if (key === '-') {
        event.preventDefault();
        zoomBy(1 / 1.15);
        return;
      }
      return;
    }
    if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (key === 'escape') {
      if (inspectorRef.current) {
        cancelTextEdit();
        return;
      }
      if (menuOpen || shareOpen) {
        setMenuOpen(false);
        setShareOpen(false);
        return;
      }
      if (toolRef.current !== 'select') {
        setTool('select');
        return;
      }
      setSelectedIds([]);
      return;
    }
    if (key === '?') {
      setHelpOpen(true);
      return;
    }
    if (key === 'g') {
      toggleGrid();
      return;
    }
    if (key === '[') {
      reorderSelection('back');
      return;
    }
    if (key === ']') {
      reorderSelection('front');
      return;
    }
    if (key.startsWith('arrow')) {
      event.preventDefault();
      nudge(key, event.shiftKey);
      return;
    }
    const shortcuts: Record<string, Tool> = {
      v: 'select', h: 'hand', r: 'rect', d: 'diamond', o: 'ellipse', a: 'arrow', l: 'line', p: 'draw', t: 'text', e: 'eraser',
    };
    if (shortcuts[key]) {
      setTool(shortcuts[key]);
      return;
    }
    if (key === 'i') imageInputRef.current?.click();
  };

  const handlePaste = (event: ClipboardEvent) => {
    if (!loaded) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    const files = Array.from(event.clipboardData?.items ?? [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    if (files.length) {
      event.preventDefault();
      void uploadBoardImage(files[0]);
      return;
    }
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (text.trim()) {
      event.preventDefault();
      addPastedText(text.slice(0, 5000));
    }
  };

  keyHandlerRef.current = handleKeyDown;
  pasteHandlerRef.current = handlePaste;

  if (!loaded) {
    return (
      <div className="whiteboard-page">
        <div className="board-state-card">
          {loadError ? (
            <>
              <strong>Board could not open</strong>
              <p role="alert">{loadError}</p>
              <div className="board-state-actions">
                <button type="button" className="button button-dark" onClick={() => setReloadTick((tick) => tick + 1)}>Try again</button>
                <Link className="button button-outline" to={backPath}>{cameFromNotepad ? 'Back to notepad' : 'All boards'}</Link>
              </div>
            </>
          ) : (
            <p>Opening your board…</p>
          )}
        </div>
      </div>
    );
  }

  const selectedElements = elements.filter((element) => selectedIds.includes(element.id));
  const activeElement = selectedElements[0];
  const activeStyle: ElementStyle = activeElement ? {
    strokeColor: activeElement.strokeColor,
    backgroundColor: activeElement.backgroundColor,
    fillStyle: activeElement.fillStyle,
    strokeWidth: activeElement.strokeWidth,
    strokeStyle: activeElement.strokeStyle,
    roughness: activeElement.roughness,
    opacity: activeElement.opacity,
    fontSize: activeElement.fontSize ?? style.fontSize,
    fontFamily: activeElement.fontFamily ?? style.fontFamily,
  } : style;
  const showTextSection = tool === 'text' || selectedElements.some((element) => element.type === 'text');
  const hasSelection = selectedElements.length > 0;
  const darkCanvas = isDarkColor(appState.background);
  const cursorClass = tool === 'hand' || spaceHeld ? 'is-grab' : tool === 'select' ? 'is-select' : tool === 'text' ? 'is-text' : tool === 'eraser' ? 'is-eraser' : 'is-draw';
  const saveLabel = autoSave.status === 'saving'
    ? 'Saving…'
    : autoSave.status === 'error'
      ? 'Save failed'
      : autoSave.status === 'saved'
        ? 'Saved'
        : revision > 0
          ? 'Unsaved changes'
          : 'Saved';
  const canUndo = undoRef.current.length > 0;
  const canRedo = redoRef.current.length > 0;
  void historyTick;

  return (
    <div className="whiteboard-page">
      <div className="board-shell">
        <header className="board-top">
          <div className="board-top-left">
            {!embedded && <Link to={backPath} className="board-icon-button" aria-label={backLabel} title={backLabel}><Icon name="arrow" size={18} /></Link>}
            <input
              className="board-title"
              value={title}
              maxLength={120}
              aria-label="Board title"
              onChange={(event) => {
                setTitleState(event.target.value);
                bumpRevision();
              }}
              onBlur={() => {
                if (!title.trim()) {
                  setTitleState('Untitled board');
                  bumpRevision();
                }
              }}
            />
            <span className={`board-save ${autoSave.status === 'error' ? 'is-error' : ''}`} role="status">{saveLabel}</span>
            {collabLive && <span className="board-collab-pill" role="status">{collabCount > 1 ? `${collabCount} editing` : 'Live'}</span>}
            {autoSave.status === 'error' && <button type="button" className="board-text-button" onClick={() => void saveNow()}>Retry</button>}
          </div>
          <div className="board-top-right">
            <button type="button" className="board-icon-button" disabled={!canUndo} onClick={undo} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)"><BoardIcon name="undo" size={18} /></button>
            <button type="button" className="board-icon-button" disabled={!canRedo} onClick={redo} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)"><BoardIcon name="redo" size={18} /></button>
            {!embedded && (
              <>
                {isOwner && <div className="board-popover-wrap">
                  <button ref={shareButtonRef} type="button" className="board-button board-button-primary" aria-expanded={shareOpen} onClick={toggleShare}>
                    <Icon name="share" size={15} /><span>Share</span>
                  </button>
                  {shareOpen && (
                    <div ref={shareRef} className="board-popover board-share-popover" role="dialog" aria-label="Share board">
                      <span className="board-popover-title">Share a read-only view</span>
                      <p>Anyone with the link can view this board and export an image. They cannot edit it.</p>
                      {sharing && <span className="board-popover-note">Creating link…</span>}
                      {shareError && (
                        <div className="board-popover-error" role="alert">
                          <span>{shareError}</span>
                          <button type="button" onClick={() => void enableShare()}>Try again</button>
                        </div>
                      )}
                      {shareToken && (
                        <div className="board-share-link">
                          <input readOnly aria-label="Share link" value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
                          <button type="button" className="board-button" onClick={() => void copyShareLink()}>Copy</button>
                        </div>
                      )}
                      {shareToken && <button type="button" className="board-text-button is-danger" onClick={() => void disableShare()}>Stop sharing</button>}
                      <div className="board-collab-section">
                          <span className="board-popover-title">Edit together</span>
                          <p>Invite a ReadSphere reader by email. They can edit this board with you in real time.</p>
                          <form className="board-collab-form" onSubmit={(event) => void inviteCollaborator(event)}>
                            <input type="email" value={inviteEmail} placeholder="reader@example.com" aria-label="Collaborator email" onChange={(event) => setInviteEmail(event.target.value)} />
                            <button type="submit" className="board-button" disabled={inviteBusy || !inviteEmail.trim()}>{inviteBusy ? 'Adding…' : 'Invite'}</button>
                          </form>
                          {inviteError && <div className="board-popover-error" role="alert"><span>{inviteError}</span></div>}
                          {collaborators.length > 0 && (
                            <ul className="board-collab-list">
                              {collaborators.map((person) => (
                                <li key={person.id}>
                                  <span>{person.name || person.email}</span>
                                  <button type="button" disabled={inviteBusy} onClick={() => void removeCollaborator(person.userId)} aria-label={`Remove ${person.name || person.email}`}>Remove</button>
                                </li>
                              ))}
                            </ul>
                          )}
                      </div>
                    </div>
                  )}
                </div>}
                <button type="button" className="board-button" onClick={() => void handleExport()} disabled={exporting}>
                  <BoardIcon name="download" size={15} /><span>{exporting ? 'Exporting…' : 'Export'}</span>
                </button>
              </>
            )}
            <div className="board-popover-wrap">
              <button
                ref={menuButtonRef}
                type="button"
                className="board-icon-button"
                aria-label="Board menu"
                aria-expanded={menuOpen}
                onClick={() => {
                  setMenuOpen((open) => !open);
                  setShareOpen(false);
                }}
              >
                <BoardIcon name="menu" size={18} />
              </button>
              {menuOpen && (
                <div ref={menuRef} className="board-popover board-menu" role="menu">
                  {!embedded && <button type="button" role="menuitem" onClick={() => void createNewBoard()}><BoardIcon name="plus" size={16} />New board</button>}
                  {!embedded && <Link role="menuitem" to={backPath} onClick={() => setMenuOpen(false)}><BoardIcon name="boards" size={16} />{cameFromNotepad ? 'Back to notepad' : 'All boards'}</Link>}
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); void handleExport(); }}><BoardIcon name="download" size={16} />Export image<span className="board-menu-key">⌘⇧E</span></button>
                  <span className="board-menu-rule" />
                  <button type="button" role="menuitemcheckbox" aria-checked={appState.grid} onClick={toggleGrid}><BoardIcon name="grid" size={16} />Toggle grid<span className="board-menu-key">G</span>{appState.grid && <BoardIcon name="check" size={15} />}</button>
                  <button type="button" role="menuitem" onClick={() => { setPanelOpen(true); setMenuOpen(false); }}><BoardIcon name="sliders" size={16} />Canvas &amp; shape properties</button>
                  <span className="board-menu-rule" />
                  <div className="board-menu-bg">
                    <span>Canvas background</span>
                    <div className="board-bg-swatches">
                      {CANVAS_BACKGROUNDS.map((color) => (
                        <button
                          type="button"
                          key={color}
                          aria-label={`Canvas background ${color}`}
                          aria-pressed={appState.background === color}
                          className={`board-bg-swatch ${appState.background === color ? 'active' : ''}`}
                          style={{ background: color }}
                          onClick={() => setBackground(color)}
                        />
                      ))}
                    </div>
                  </div>
                  <span className="board-menu-rule" />
                  <button type="button" role="menuitem" onClick={resetCanvas}><BoardIcon name="reset" size={16} />Reset the canvas</button>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setHelpOpen(true); }}><BoardIcon name="help" size={16} />Help &amp; shortcuts<span className="board-menu-key">?</span></button>
                  <span className="board-menu-rule" />
                  {!embedded && isOwner && <button type="button" role="menuitem" className="is-danger" onClick={() => void deleteBoard()}><BoardIcon name="trash" size={16} />Delete board</button>}
                </div>
              )}
            </div>
          </div>
        </header>

        <div
          className={`board-stage ${cursorClass}`}
          ref={stageRef}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes('Files')) event.preventDefault();
          }}
          onDrop={(event) => {
            const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith('image/'));
            if (file) {
              event.preventDefault();
              void uploadBoardImage(file);
            }
          }}
        >
          <canvas
            ref={canvasRef}
            className="board-canvas"
            aria-label="Drawing canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onMouseDown={(event) => { if (toolRef.current === 'text') event.preventDefault(); }}
            onPointerLeave={() => { pointerInsideRef.current = false; }}
            onDoubleClick={onDoubleClick}
            onContextMenu={(event) => event.preventDefault()}
          />

          {elements.length === 0 && !inspector && (
            <div className={`board-welcome ${darkCanvas ? 'is-dark' : ''}`} aria-hidden="true">
              <span className="board-welcome-mark"><Icon name="sparkle" size={20} /></span>
              <h2>ReadSphere Board</h2>
              <p>Pick a tool and start drawing. There are no rules here.</p>
              <div className="board-welcome-tips">
                <span><kbd>Space</kbd> + drag to pan</span>
                <span><kbd>Scroll</kbd> to move</span>
                <span><kbd>Ctrl/⌘</kbd> + scroll to zoom</span>
                <span><kbd>?</kbd> for shortcuts</span>
              </div>
            </div>
          )}

          <div className="board-toolbar" role="toolbar" aria-label="Drawing tools">
            {TOOLS.map((item) => (
              <span key={item.id} className="board-tool-wrap">
                {item.startGroup && <span className="board-tool-rule" />}
                <button
                  type="button"
                  className={`board-tool ${item.id !== 'image' && tool === item.id ? 'active' : ''}`}
                  aria-label={item.label}
                  aria-pressed={item.id !== 'image' && tool === item.id}
                  title={`${item.label} — ${item.key}`}
                  onClick={() => onToolClick(item.id)}
                >
                  <BoardIcon name={item.id} size={19} />
                  <span className="board-tool-key">{item.key}</span>
                </button>
              </span>
            ))}
          </div>

          {panelOpen && (
            <aside className="board-panel" aria-label="Shape properties">
              <div className="board-panel-head">
                <span>Properties</span>
                <button type="button" className="board-icon-button" aria-label="Hide properties" title="Hide properties" onClick={() => setPanelOpen(false)}><BoardIcon name="close" size={14} /></button>
              </div>
              <section className="board-panel-section">
                <span className="board-panel-label">Stroke</span>
                <div className="board-swatches">
                  {STROKE_COLORS.map((color) => (
                    <button
                      type="button"
                      key={color}
                      aria-label={`Stroke ${color}`}
                      aria-pressed={activeStyle.strokeColor.toLowerCase() === color}
                      className={`board-swatch ${activeStyle.strokeColor.toLowerCase() === color ? 'active' : ''}`}
                      style={{ background: color }}
                      onClick={() => patchStyle({ strokeColor: color })}
                    />
                  ))}
                </div>
              </section>
              <section className="board-panel-section">
                <span className="board-panel-label">Background</span>
                <div className="board-swatches">
                  {BACKGROUND_COLORS.map((color) => (
                    <button
                      type="button"
                      key={color}
                      aria-label={color === 'transparent' ? 'No background' : `Background ${color}`}
                      aria-pressed={activeStyle.backgroundColor.toLowerCase() === color}
                      className={`board-swatch ${color === 'transparent' ? 'is-transparent' : ''} ${activeStyle.backgroundColor.toLowerCase() === color ? 'active' : ''}`}
                      style={color === 'transparent' ? undefined : { background: color }}
                      onClick={() => patchStyle({ backgroundColor: color })}
                    />
                  ))}
                </div>
                <div className="board-segmented">
                  {FILL_OPTIONS.map((option) => (
                    <button
                      type="button"
                      key={option.id}
                      aria-pressed={activeStyle.fillStyle === option.id || (option.id === 'none' && activeStyle.backgroundColor === 'transparent')}
                      className={activeStyle.fillStyle === option.id || (option.id === 'none' && activeStyle.backgroundColor === 'transparent') ? 'active' : ''}
                      onClick={() => patchStyle(option.id === 'none' ? { backgroundColor: 'transparent' } : { fillStyle: option.id, backgroundColor: activeStyle.backgroundColor === 'transparent' ? '#ffec99' : activeStyle.backgroundColor })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </section>
              <div className="board-panel-row">
                <section className="board-panel-section">
                  <span className="board-panel-label">Stroke width</span>
                  <div className="board-segmented">
                    {WIDTH_OPTIONS.map((option) => (
                      <button
                        type="button"
                        key={option.value}
                        title={option.label}
                        aria-label={option.label}
                        aria-pressed={activeStyle.strokeWidth === option.value}
                        className={activeStyle.strokeWidth === option.value ? 'active' : ''}
                        onClick={() => patchStyle({ strokeWidth: option.value })}
                      >
                        <span className="board-width-sample" style={{ height: option.value }} />
                      </button>
                    ))}
                  </div>
                </section>
                <section className="board-panel-section">
                  <span className="board-panel-label">Stroke style</span>
                  <div className="board-segmented">
                    {STROKE_OPTIONS.map((option) => (
                      <button
                        type="button"
                        key={option.id}
                        title={option.label}
                        aria-label={option.label}
                        aria-pressed={activeStyle.strokeStyle === option.id}
                        className={activeStyle.strokeStyle === option.id ? 'active' : ''}
                        onClick={() => patchStyle({ strokeStyle: option.id })}
                      >
                        <span className={`board-line-sample is-${option.id}`} />
                      </button>
                    ))}
                  </div>
                </section>
              </div>
              <section className="board-panel-section">
                <span className="board-panel-label">Sloppiness</span>
                <div className="board-segmented is-wide">
                  {ROUGH_OPTIONS.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      aria-pressed={activeStyle.roughness === option.value}
                      className={activeStyle.roughness === option.value ? 'active' : ''}
                      onClick={() => patchStyle({ roughness: option.value })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </section>
              <section className="board-panel-section">
                <span className="board-panel-label">Opacity <em>{Math.round(activeStyle.opacity * 100)}%</em></span>
                <input
                  type="range"
                  className="board-opacity"
                  min={10}
                  max={100}
                  step={5}
                  value={Math.round(activeStyle.opacity * 100)}
                  aria-label="Opacity"
                  onPointerDown={beginSlider}
                  onPointerUp={endSlider}
                  onBlur={endSlider}
                  onChange={(event) => patchStyle({ opacity: Number(event.target.value) / 100 }, false)}
                />
              </section>
              {showTextSection && (
                <section className="board-panel-section">
                  <span className="board-panel-label">Text size</span>
                  <div className="board-segmented">
                    {FONT_SIZES.map((value, index) => (
                      <button
                        type="button"
                        key={value}
                        aria-label={`Font size ${value}`}
                        aria-pressed={activeStyle.fontSize === value}
                        className={activeStyle.fontSize === value ? 'active' : ''}
                        onClick={() => patchStyle({ fontSize: value })}
                      >
                        {['S', 'M', 'L', 'XL'][index]}
                      </button>
                    ))}
                  </div>
                  <span className="board-panel-label board-panel-label-gap">Font</span>
                  <div className="board-segmented">
                    {FONT_OPTIONS.map((option) => (
                      <button
                        type="button"
                        key={option.id}
                        aria-pressed={activeStyle.fontFamily === option.id}
                        className={activeStyle.fontFamily === option.id ? 'active' : ''}
                        style={{ fontFamily: FONT_STACKS[option.id] }}
                        onClick={() => patchStyle({ fontFamily: option.id })}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {hasSelection && (
                <section className="board-panel-section board-panel-actions">
                  <button type="button" title="Bring to front (])" onClick={() => reorderSelection('front')}><BoardIcon name="front" size={15} />Front</button>
                  <button type="button" title="Send to back ([)" onClick={() => reorderSelection('back')}><BoardIcon name="back" size={15} />Back</button>
                  <button type="button" title="Duplicate (Ctrl/Cmd+D)" onClick={duplicateSelection}><BoardIcon name="copy" size={15} />Copy</button>
                  <button type="button" className="is-danger" title="Delete" onClick={deleteSelection}><BoardIcon name="trash" size={15} />Delete</button>
                </section>
              )}
            </aside>
          )}

          {!panelOpen && (
            <button type="button" className="board-panel-open" onClick={() => setPanelOpen(true)} title="Canvas & shape properties">
              <BoardIcon name="sliders" size={16} /><span>Properties</span>
            </button>
          )}

          <div className="board-zoom" role="group" aria-label="Zoom controls">
            <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out" title="Zoom out"><Icon name="minus" size={16} /></button>
            <button type="button" className="board-zoom-value" onClick={resetZoom} title="Reset zoom to 100% (Ctrl/Cmd+0)">{Math.round(camera.zoom * 100)}%</button>
            <button type="button" onClick={() => zoomBy(1.2)} aria-label="Zoom in" title="Zoom in"><Icon name="plus" size={16} /></button>
            <span className="board-zoom-rule" />
            <button type="button" onClick={fitView} aria-label="Fit to content" title="Fit to content"><BoardIcon name="fit" size={16} /></button>
          </div>

          {marquee && <div className="board-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.width, height: marquee.height }} />}

          {inspector && (
            <textarea
              ref={textAreaRef}
              className="board-text-input"
              aria-label="Text on board"
              value={inspector.value}
              rows={Math.max(1, inspector.value.split('\n').length)}
              wrap="off"
              spellCheck={false}
              style={{
                left: inspector.x * camera.zoom + camera.x,
                top: inspector.y * camera.zoom + camera.y,
                width: Math.max(120, measureTextElement(inspector.value || ' ', inspector.fontSize, inspector.fontFamily).width * camera.zoom + 18),
                fontSize: inspector.fontSize * camera.zoom,
                lineHeight: 1.25,
                fontFamily: FONT_STACKS[inspector.fontFamily],
                color: inspector.color,
                opacity: inspector.opacity,
                transform: `rotate(${inspector.angle}rad)`,
              }}
              onChange={(event) => {
                const next = { ...inspector, value: event.target.value };
                inspectorRef.current = next;
                setInspector(next);
              }}
              onBlur={() => {
                if (ignoreTextBlurRef.current) {
                  ignoreTextBlurRef.current = false;
                  return;
                }
                commitTextEditor();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelTextEdit();
                } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          )}

          <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden onChange={onImageInput} />
        </div>
      </div>

      {helpOpen && (
        <div className="board-modal-backdrop" role="presentation" onClick={() => setHelpOpen(false)}>
          <div className="board-modal" role="dialog" aria-modal="true" aria-label="Whiteboard help" onClick={(event) => event.stopPropagation()}>
            <div className="board-modal-head">
              <h2>Draw without limits</h2>
              <button type="button" className="board-icon-button" aria-label="Close help" onClick={() => setHelpOpen(false)}><BoardIcon name="close" size={16} /></button>
            </div>
            <p>Everything stays on your board. Your work saves to your account as you draw. Double-click any text to edit it.</p>
            <div className="board-shortcut-grid">
              {SHORTCUTS.map((shortcut) => (
                <div className="board-shortcut" key={shortcut.keys}>
                  <kbd>{shortcut.keys}</kbd>
                  <span>{shortcut.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
