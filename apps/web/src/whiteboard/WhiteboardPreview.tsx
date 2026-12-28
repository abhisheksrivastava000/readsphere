import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { apiJson } from '../utils/apiClient';
import { fitCamera, renderBoard, requestImage, type BoardAppState, type BoardElement } from './engine';

type BoardPreviewDetail = { id: string; title: string; elements: BoardElement[]; appState: BoardAppState | null };

export function WhiteboardPreview({
  boardId,
  height = 110,
  showHeader = false,
  linkState,
  className = '',
}: {
  boardId: string;
  height?: number;
  showHeader?: boolean;
  linkState?: unknown;
  className?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [detail, setDetail] = useState<BoardPreviewDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [width, setWidth] = useState(0);
  const [imageTick, setImageTick] = useState(0);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setDetail(null);
    apiJson<BoardPreviewDetail>(`/me/whiteboards/${encodeURIComponent(boardId)}`)
      .then((data) => {
        if (!active) return;
        setDetail({ id: data.id, title: data.title, elements: data.elements ?? [], appState: data.appState ?? { background: '#ffffff', grid: false } });
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => { active = false; };
  }, [boardId]);

  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(1, Math.round(node.clientWidth)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const elements = detail?.elements ?? [];
  const hasCanvas = status === 'ready' && elements.length > 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasCanvas || !detail || width < 2) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const background = detail.appState?.background === 'transparent' ? '#ffffff' : detail.appState?.background || '#ffffff';
    const camera = fitCamera(elements, width, height, Math.max(8, Math.min(20, height * 0.12)));
    renderBoard(context, elements, camera, { width, height, background, grid: false });
    for (const element of elements) {
      if (element.type === 'image' && element.src) requestImage(element.src, () => setImageTick((tick) => tick + 1));
    }
  }, [detail, elements, hasCanvas, width, height, imageTick]);

  const background = detail?.appState?.background;
  const label = status === 'loading' ? 'Loading whiteboard…' : status === 'error' ? 'Whiteboard unavailable' : 'Empty whiteboard';
  const frame = (
    <div
      ref={frameRef}
      className={`note-scribble-preview${hasCanvas ? ' has-canvas' : ''}${className ? ` ${className}` : ''}`}
      style={{ height, background: hasCanvas && background && background !== 'transparent' ? background : undefined }}
    >
      {hasCanvas ? <canvas ref={canvasRef} aria-hidden="true" /> : <span className="note-scribble-empty"><Icon name="board" size={Math.min(22, Math.max(16, height / 5))} /><span>{label}</span></span>}
    </div>
  );

  if (!showHeader) return frame;

  return (
    <div className="board-embed-card">
      <div className="board-embed-head">
        <span className="board-embed-label"><Icon name="board" size={14} /> Whiteboard</span>
        <strong>{detail?.title || 'Whiteboard'}</strong>
        <Link className="board-embed-open" to={`/whiteboard/${boardId}`} state={linkState}>Open whiteboard ↗</Link>
      </div>
      {frame}
    </div>
  );
}
