export type Tool = 'hand' | 'select' | 'rect' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'draw' | 'text' | 'eraser';
export type ElementType = 'rect' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'draw' | 'text' | 'image';
export type FillStyle = 'none' | 'hachure' | 'cross-hatch' | 'solid';
export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type FontFamily = 'hand' | 'normal' | 'serif' | 'mono';
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type AnyHandle = Handle | 'rotate';

export type BoardElement = {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  opacity: number;
  roughness: number;
  seed: number;
  text?: string;
  fontSize?: number;
  fontFamily?: FontFamily;
  points?: [number, number][];
  src?: string;
  name?: string;
};

export type BoardAppState = { background: string; grid: boolean };
export type Camera = { x: number; y: number; zoom: number };
export type Point = { x: number; y: number };
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export type ElementStyle = {
  strokeColor: string;
  backgroundColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: number;
  opacity: number;
  fontSize: number;
  fontFamily: FontFamily;
};

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export const DEFAULT_STYLE: ElementStyle = {
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  opacity: 1,
  fontSize: 24,
  fontFamily: 'hand',
};

export const STROKE_COLORS = ['#1e1e1e', '#e03131', '#f08c00', '#2f9e44', '#0c8599', '#1971c2', '#6741d9', '#c2255c', '#868e96'];
export const BACKGROUND_COLORS = ['transparent', '#ffc9c9', '#ffec99', '#b2f2bb', '#a5d8ff', '#d0bfff', '#ffd8a8', '#e9ecef'];
export const CANVAS_BACKGROUNDS = ['#ffffff', '#fbf7ef', '#eef2ea', '#eaf2f7', '#f7edf0', '#f1eef8', '#1f2521'];
export const FONT_SIZES = [16, 24, 36, 52];
export const FONT_STACKS: Record<FontFamily, string> = {
  hand: "'Marker Felt', 'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive",
  normal: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  serif: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif",
  mono: "'SF Mono', Menlo, Consolas, monospace",
};

let idCounter = 0;

export function newId() {
  idCounter += 1;
  return `${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newSeed() {
  return Math.floor(Math.random() * 2_000_000_000);
}

export function cloneElements(elements: BoardElement[]): BoardElement[] {
  return elements.map((element) => ({
    ...element,
    points: element.points?.map(([x, y]) => [x, y] as [number, number]),
  }));
}

export function createElement(
  type: ElementType,
  x: number,
  y: number,
  width: number,
  height: number,
  style: ElementStyle,
  extra: Partial<BoardElement> = {},
): BoardElement {
  return {
    id: newId(),
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: style.strokeColor,
    backgroundColor: style.backgroundColor,
    fillStyle: style.fillStyle,
    strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle,
    opacity: style.opacity,
    roughness: style.roughness,
    seed: newSeed(),
    ...(type === 'text' ? { text: '', fontSize: style.fontSize, fontFamily: style.fontFamily } : {}),
    ...extra,
  };
}

export function defaultShapeSize(type: ElementType, x: number, y: number) {
  if (type === 'ellipse') return { x, y, width: 120, height: 120 };
  if (type === 'diamond') return { x, y, width: 140, height: 120 };
  return { x, y, width: 160, height: 100 };
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function rotateVector(x: number, y: number, angle: number): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - y * sin, x * sin + y * cos];
}

export function elementCenter(element: BoardElement) {
  return { x: element.x + element.width / 2, y: element.y + element.height / 2 };
}

export function elementBounds(element: BoardElement): Bounds {
  const center = elementCenter(element);
  const corners: [number, number][] = [
    [element.x, element.y],
    [element.x + element.width, element.y],
    [element.x + element.width, element.y + element.height],
    [element.x, element.y + element.height],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [cx, cy] of corners) {
    const [rx, ry] = rotateVector(cx - center.x, cy - center.y, element.angle);
    const wx = center.x + rx;
    const wy = center.y + ry;
    minX = Math.min(minX, wx);
    minY = Math.min(minY, wy);
    maxX = Math.max(maxX, wx);
    maxY = Math.max(maxY, wy);
  }
  return { minX, minY, maxX, maxY };
}

export function sceneBounds(elements: BoardElement[]): Bounds | null {
  if (!elements.length) return null;
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const element of elements) {
    const box = elementBounds(element);
    bounds.minX = Math.min(bounds.minX, box.minX);
    bounds.minY = Math.min(bounds.minY, box.minY);
    bounds.maxX = Math.max(bounds.maxX, box.maxX);
    bounds.maxY = Math.max(bounds.maxY, box.maxY);
  }
  return bounds;
}

export function screenToScene(camera: Camera, x: number, y: number): Point {
  return { x: (x - camera.x) / camera.zoom, y: (y - camera.y) / camera.zoom };
}

export function sceneToScreen(camera: Camera, x: number, y: number): Point {
  return { x: x * camera.zoom + camera.x, y: y * camera.zoom + camera.y };
}

export function zoomAt(camera: Camera, screenX: number, screenY: number, nextZoom: number): Camera {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const scene = screenToScene(camera, screenX, screenY);
  return { x: screenX - scene.x * zoom, y: screenY - scene.y * zoom, zoom };
}

export function fitCamera(elements: BoardElement[], width: number, height: number, padding = 70): Camera {
  const bounds = sceneBounds(elements);
  if (!bounds || width < 10 || height < 10) return { x: 0, y: 0, zoom: 1 };
  const boxWidth = Math.max(bounds.maxX - bounds.minX, 1);
  const boxHeight = Math.max(bounds.maxY - bounds.minY, 1);
  const zoom = clamp(Math.min((width - padding * 2) / boxWidth, (height - padding * 2) / boxHeight), MIN_ZOOM, 1.4);
  return {
    x: (width - boxWidth * zoom) / 2 - bounds.minX * zoom,
    y: (height - boxHeight * zoom) / 2 - bounds.minY * zoom,
    zoom,
  };
}

export function normalizeAbsolutePoints(points: [number, number][]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const rangeX = maxX - minX;
  const rangeY = maxY - minY;
  const width = Math.max(rangeX, 1);
  const height = Math.max(rangeY, 1);
  return {
    x: minX,
    y: minY,
    width,
    height,
    points: points.map(([x, y]) => [
      rangeX > 0.0001 ? clamp((x - minX) / rangeX, 0, 1) : 0.5,
      rangeY > 0.0001 ? clamp((y - minY) / rangeY, 0, 1) : 0.5,
    ] as [number, number]),
  };
}

function handleMap(element: BoardElement): Record<Handle, [number, number]> {
  const halfW = element.width / 2;
  const halfH = element.height / 2;
  return {
    nw: [-halfW, -halfH],
    n: [0, -halfH],
    ne: [halfW, -halfH],
    e: [halfW, 0],
    se: [halfW, halfH],
    s: [0, halfH],
    sw: [-halfW, halfH],
    w: [-halfW, 0],
  };
}

export function getHandlePoints(element: BoardElement, zoom: number): { handle: AnyHandle; x: number; y: number }[] {
  const center = elementCenter(element);
  const points: { handle: AnyHandle; x: number; y: number }[] = [];
  if (element.type !== 'text') {
    const map = handleMap(element);
    for (const handle of Object.keys(map) as Handle[]) {
      const [rx, ry] = rotateVector(map[handle][0], map[handle][1], element.angle);
      points.push({ handle, x: center.x + rx, y: center.y + ry });
    }
  }
  const [rx, ry] = rotateVector(0, -element.height / 2 - 28 / zoom, element.angle);
  points.push({ handle: 'rotate', x: center.x + rx, y: center.y + ry });
  return points;
}

export function hitHandle(elements: BoardElement[], selectedIds: string[], px: number, py: number, zoom: number): AnyHandle | null {
  if (selectedIds.length !== 1) return null;
  const element = elements.find((item) => item.id === selectedIds[0]);
  if (!element) return null;
  const tolerance = 11 / zoom;
  for (const point of getHandlePoints(element, zoom)) {
    if (Math.hypot(point.x - px, point.y - py) <= tolerance) return point.handle;
  }
  return null;
}

export function resizeElement(start: BoardElement, handle: Handle, pointer: Point): BoardElement {
  const center = elementCenter(start);
  const [lx, ly] = rotateVector(pointer.x - center.x, pointer.y - center.y, -start.angle);
  let left = -start.width / 2;
  let right = start.width / 2;
  let top = -start.height / 2;
  let bottom = start.height / 2;
  const minSize = start.type === 'line' || start.type === 'arrow' || start.type === 'draw' ? 1 : 4;
  if (handle.includes('w')) left = Math.min(lx, right - minSize);
  if (handle.includes('e')) right = Math.max(lx, left + minSize);
  if (handle.includes('n')) top = Math.min(ly, bottom - minSize);
  if (handle.includes('s')) bottom = Math.max(ly, top + minSize);
  const width = right - left;
  const height = bottom - top;
  const [ox, oy] = rotateVector((left + right) / 2, (top + bottom) / 2, start.angle);
  const newCenter = { x: center.x + ox, y: center.y + oy };
  return { ...start, x: newCenter.x - width / 2, y: newCenter.y - height / 2, width, height };
}

export function rotateElementToPointer(start: BoardElement, pointer: Point, snap: boolean): BoardElement {
  const center = elementCenter(start);
  let angle = Math.atan2(pointer.y - center.y, pointer.x - center.x) + Math.PI / 2;
  if (snap) {
    const step = Math.PI / 12;
    angle = Math.round(angle / step) * step;
  }
  return { ...start, angle: clamp(angle, -1000, 1000) };
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lengthSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitElement(elements: BoardElement[], px: number, py: number, zoom: number): BoardElement | null {
  const tolerance = 8 / zoom;
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index];
    const center = elementCenter(element);
    const [lx, ly] = rotateVector(px - center.x, py - center.y, -element.angle);
    const halfW = element.width / 2 + tolerance;
    const halfH = element.height / 2 + tolerance;
    if (element.type === 'rect' || element.type === 'text' || element.type === 'image') {
      if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) return element;
      continue;
    }
    if (element.type === 'diamond') {
      if (Math.abs(lx) / halfW + Math.abs(ly) / halfH <= 1) return element;
      continue;
    }
    if (element.type === 'ellipse') {
      if ((lx / halfW) ** 2 + (ly / halfH) ** 2 <= 1) return element;
      continue;
    }
    const points = (element.points ?? []).map(([nx, ny]) => [
      -element.width / 2 + nx * element.width,
      -element.height / 2 + ny * element.height,
    ] as [number, number]);
    if (!points.length) continue;
    const lineTolerance = Math.max(element.strokeWidth / 2 + 4 / zoom, tolerance * 0.7);
    if (points.length === 1) {
      if (Math.hypot(lx - points[0][0], ly - points[0][1]) <= lineTolerance) return element;
      continue;
    }
    for (let i = 1; i < points.length; i += 1) {
      if (distanceToSegment(lx, ly, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]) <= lineTolerance) return element;
    }
  }
  return null;
}

let measureContext: CanvasRenderingContext2D | null = null;

function getMeasureContext() {
  if (!measureContext && typeof document !== 'undefined') {
    measureContext = document.createElement('canvas').getContext('2d');
  }
  return measureContext;
}

export function textLineHeight(fontSize: number) {
  return Math.round(fontSize * 1.25);
}

export function measureTextElement(text: string, fontSize: number, fontFamily: FontFamily) {
  const lines = text.split('\n');
  const context = getMeasureContext();
  let width = 0;
  if (context) {
    context.font = `${fontSize}px ${FONT_STACKS[fontFamily]}`;
    for (const line of lines) width = Math.max(width, context.measureText(line || ' ').width);
  } else {
    width = Math.max(...lines.map((line) => line.length), 1) * fontSize * 0.55;
  }
  return {
    width: Math.max(24, Math.ceil(width) + 4),
    height: Math.max(fontSize, lines.length * textLineHeight(fontSize)),
  };
}

const imageCache = new Map<string, HTMLImageElement>();
const imageFailed = new Set<string>();
const imagePending = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(src);
  if (cached) return Promise.resolve(cached);
  if (imageFailed.has(src)) return Promise.resolve(null);
  const pending = imagePending.get(src);
  if (pending) return pending;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      imageCache.set(src, image);
      imagePending.delete(src);
      resolve(image);
    };
    image.onerror = () => {
      imageFailed.add(src);
      imagePending.delete(src);
      resolve(null);
    };
    image.src = src;
  });
  imagePending.set(src, promise);
  return promise;
}

export function requestImage(src: string, onReady: () => void) {
  if (imageCache.has(src) || imageFailed.has(src) || imagePending.has(src)) return;
  void loadImage(src).then(() => onReady());
}

export async function preloadBoardImage(src: string) {
  const image = await loadImage(src);
  if (image?.naturalWidth) return { width: image.naturalWidth, height: image.naturalHeight };
  return { width: 360, height: 270 };
}

function mulberry32(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let result = Math.imul(value ^ (value >>> 15), 1 | value);
    result ^= result + Math.imul(result ^ (result >>> 7), 61 | result);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

export function isDarkColor(color: string) {
  if (!/^#[0-9a-f]{3,8}$/i.test(color)) return false;
  let hex = color.slice(1);
  if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((char) => char + char).join('');
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  if ([red, green, blue].some((value) => Number.isNaN(value))) return false;
  return (0.299 * red + 0.587 * green + 0.114 * blue) / 255 < 0.45;
}

function applyStroke(ctx: CanvasRenderingContext2D, element: BoardElement) {
  ctx.strokeStyle = element.strokeColor;
  ctx.lineWidth = Math.max(0.5, element.strokeWidth);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const width = Math.max(1, element.strokeWidth);
  if (element.strokeStyle === 'dashed') ctx.setLineDash([width * 4, width * 3]);
  else if (element.strokeStyle === 'dotted') ctx.setLineDash([0.01, width * 2.2]);
  else ctx.setLineDash([]);
}

function traceExactShape(ctx: CanvasRenderingContext2D, element: BoardElement) {
  const { x, y, width, height } = element;
  ctx.beginPath();
  if (element.type === 'ellipse') {
    ctx.ellipse(x + width / 2, y + height / 2, Math.max(width / 2, 0.5), Math.max(height / 2, 0.5), 0, 0, Math.PI * 2);
    return;
  }
  if (element.type === 'diamond') {
    ctx.moveTo(x + width / 2, y);
    ctx.lineTo(x + width, y + height / 2);
    ctx.lineTo(x + width / 2, y + height);
    ctx.lineTo(x, y + height / 2);
    ctx.closePath();
    return;
  }
  ctx.rect(x, y, width, height);
}

function drawHatch(ctx: CanvasRenderingContext2D, element: BoardElement) {
  traceExactShape(ctx, element);
  ctx.save();
  ctx.clip();
  const spacing = 9;
  const { x, y, width, height } = element;
  ctx.lineWidth = Math.max(1.1, element.strokeWidth * 0.55);
  ctx.strokeStyle = element.backgroundColor;
  ctx.lineCap = 'butt';
  ctx.setLineDash([]);
  const diagonal = (direction: 1 | -1) => {
    for (let offset = x - height; offset < x + width + height; offset += spacing) {
      ctx.beginPath();
      if (direction === 1) {
        ctx.moveTo(offset, y);
        ctx.lineTo(offset + height, y + height);
      } else {
        ctx.moveTo(offset + height, y);
        ctx.lineTo(offset, y + height);
      }
      ctx.stroke();
    }
  };
  diagonal(1);
  if (element.fillStyle === 'cross-hatch') diagonal(-1);
  ctx.restore();
}

function traceSketchPolygon(ctx: CanvasRenderingContext2D, element: BoardElement, pass: number) {
  const random = mulberry32(element.seed + pass * 1000003);
  const amplitude = element.roughness > 0 ? 0.5 + element.roughness * 0.85 : 0;
  const jitter = () => (random() * 2 - 1) * amplitude;
  const { x, y, width, height } = element;
  const anchors: [number, number][] = element.type === 'diamond'
    ? [[x + width / 2, y], [x + width, y + height / 2], [x + width / 2, y + height], [x, y + height / 2]]
    : [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
  const points: [number, number][] = [];
  anchors.forEach(([ax, ay], index) => {
    const next = anchors[(index + 1) % anchors.length];
    points.push([ax + jitter(), ay + jitter()]);
    if (amplitude > 0) {
      points.push([
        (ax + next[0]) / 2 + (random() * 2 - 1) * amplitude,
        (ay + next[1]) / 2 + (random() * 2 - 1) * amplitude,
      ]);
    }
  });
  if (amplitude > 0) {
    const first = anchors[0];
    const last = anchors[anchors.length - 1];
    const dx = first[0] - last[0];
    const dy = first[1] - last[1];
    const length = Math.hypot(dx, dy) || 1;
    points.push([
      points[0][0] + (dx / length) * amplitude * 2.4 + jitter(),
      points[0][1] + (dy / length) * amplitude * 2.4 + jitter(),
    ]);
  } else {
    points.push(points[0]);
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index][0], points[index][1]);
  ctx.closePath();
}

function traceSketchEllipse(ctx: CanvasRenderingContext2D, element: BoardElement, pass: number) {
  const random = mulberry32(element.seed + pass * 1000003);
  const amplitude = element.roughness > 0 ? 0.5 + element.roughness * 0.8 : 0;
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const rx = Math.max(element.width / 2, 0.5);
  const ry = Math.max(element.height / 2, 0.5);
  const steps = 48;
  const start = amplitude > 0 ? random() * Math.PI * 2 : 0;
  const sweep = Math.PI * 2 + (amplitude > 0 ? 0.16 : 0);
  ctx.beginPath();
  for (let index = 0; index <= steps; index += 1) {
    const angle = start + (index / steps) * sweep;
    const px = cx + Math.cos(angle) * rx + (amplitude > 0 ? (random() * 2 - 1) * amplitude : 0);
    const py = cy + Math.sin(angle) * ry + (amplitude > 0 ? (random() * 2 - 1) * amplitude : 0);
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  if (amplitude === 0) ctx.closePath();
}

function drawShapeElement(ctx: CanvasRenderingContext2D, element: BoardElement) {
  if (element.fillStyle !== 'none' && element.backgroundColor !== 'transparent') {
    if (element.fillStyle === 'solid') {
      traceExactShape(ctx, element);
      ctx.fillStyle = element.backgroundColor;
      ctx.fill();
    } else {
      drawHatch(ctx, element);
    }
  }
  applyStroke(ctx, element);
  const passes = element.roughness > 0 ? 2 : 1;
  for (let pass = 0; pass < passes; pass += 1) {
    if (pass > 0) ctx.globalAlpha *= 0.75;
    if (element.type === 'ellipse') traceSketchEllipse(ctx, element, pass);
    else traceSketchPolygon(ctx, element, pass);
    ctx.stroke();
  }
}

function linearPoints(element: BoardElement): [number, number][] {
  return (element.points ?? []).map(([nx, ny]) => [
    element.x + nx * element.width,
    element.y + ny * element.height,
  ] as [number, number]);
}

function traceSmoothPath(ctx: CanvasRenderingContext2D, points: [number, number][]) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  if (points.length === 2) {
    ctx.lineTo(points[1][0], points[1][1]);
    return;
  }
  for (let index = 1; index < points.length - 1; index += 1) {
    const midX = (points[index][0] + points[index + 1][0]) / 2;
    const midY = (points[index][1] + points[index + 1][1]) / 2;
    ctx.quadraticCurveTo(points[index][0], points[index][1], midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last[0], last[1]);
}

function jitterPolyline(points: [number, number][], seed: number, amplitude: number): [number, number][] {
  const random = mulberry32(seed);
  const output: [number, number][] = [];
  points.forEach((point, index) => {
    if (index > 0) {
      const previous = points[index - 1];
      output.push([
        (previous[0] + point[0]) / 2 + (random() * 2 - 1) * amplitude,
        (previous[1] + point[1]) / 2 + (random() * 2 - 1) * amplitude,
      ]);
    }
    output.push([
      point[0] + (random() * 2 - 1) * amplitude * 0.6,
      point[1] + (random() * 2 - 1) * amplitude * 0.6,
    ]);
  });
  return output;
}

function drawArrowHead(ctx: CanvasRenderingContext2D, element: BoardElement, from: [number, number], to: [number, number]) {
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 1) return;
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const length = Math.min(30, Math.max(12, 10 + element.strokeWidth * 2.4));
  const spread = 0.42;
  for (const sign of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(to[0], to[1]);
    ctx.lineTo(to[0] - Math.cos(angle + sign * spread) * length, to[1] - Math.sin(angle + sign * spread) * length);
    ctx.stroke();
  }
}

function drawLinearElement(ctx: CanvasRenderingContext2D, element: BoardElement) {
  const base = linearPoints(element);
  if (base.length < 2) return;
  applyStroke(ctx, element);
  if (element.type === 'draw') {
    traceSmoothPath(ctx, base);
    ctx.stroke();
    if (element.roughness > 0) {
      const random = mulberry32(element.seed + 7);
      const amplitude = 0.4 + element.roughness * 0.5;
      const shifted = base.map(([x, y]) => [
        x + (random() * 2 - 1) * amplitude,
        y + (random() * 2 - 1) * amplitude,
      ] as [number, number]);
      ctx.globalAlpha *= 0.65;
      traceSmoothPath(ctx, shifted);
      ctx.stroke();
    }
    return;
  }
  const passes = element.roughness > 0 ? 2 : 1;
  for (let pass = 0; pass < passes; pass += 1) {
    const points = element.roughness > 0
      ? jitterPolyline(base, element.seed + pass * 1000003, 0.5 + element.roughness * 0.8)
      : base;
    ctx.beginPath();
    points.forEach(([x, y], index) => {
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    if (element.type === 'arrow') drawArrowHead(ctx, element, points[points.length - 2], points[points.length - 1]);
  }
}

function drawTextElement(ctx: CanvasRenderingContext2D, element: BoardElement) {
  const fontSize = element.fontSize ?? 24;
  const family = FONT_STACKS[element.fontFamily ?? 'hand'];
  ctx.font = `${fontSize}px ${family}`;
  ctx.fillStyle = element.strokeColor;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const lineHeight = textLineHeight(fontSize);
  (element.text ?? '').split('\n').forEach((line, index) => {
    ctx.fillText(line, element.x, element.y + index * lineHeight);
  });
}

function drawImageElement(ctx: CanvasRenderingContext2D, element: BoardElement) {
  const image = element.src ? imageCache.get(element.src) : undefined;
  if (image) {
    ctx.drawImage(image, element.x, element.y, element.width, element.height);
    return;
  }
  const failed = element.src ? imageFailed.has(element.src) : true;
  ctx.save();
  ctx.fillStyle = 'rgba(127,127,127,.08)';
  ctx.fillRect(element.x, element.y, element.width, element.height);
  ctx.strokeStyle = failed ? '#d64545' : element.strokeColor;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 5]);
  ctx.strokeRect(element.x, element.y, element.width, element.height);
  ctx.setLineDash([]);
  ctx.fillStyle = failed ? '#d64545' : element.strokeColor;
  ctx.font = `13px ${FONT_STACKS.normal}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(failed ? 'Image unavailable' : 'Loading image…', element.x + element.width / 2, element.y + element.height / 2);
  ctx.restore();
}

export function drawElement(ctx: CanvasRenderingContext2D, element: BoardElement) {
  ctx.save();
  ctx.globalAlpha = clamp(element.opacity, 0, 1);
  const center = elementCenter(element);
  ctx.translate(center.x, center.y);
  ctx.rotate(element.angle);
  ctx.translate(-center.x, -center.y);
  if (element.type === 'text') drawTextElement(ctx, element);
  else if (element.type === 'image') drawImageElement(ctx, element);
  else if (element.type === 'line' || element.type === 'arrow' || element.type === 'draw') drawLinearElement(ctx, element);
  else drawShapeElement(ctx, element);
  ctx.restore();
}

function drawSelectionOverlay(ctx: CanvasRenderingContext2D, elements: BoardElement[], ids: string[], showHandles: boolean, zoom: number) {
  const accent = '#6461d8';
  const selected = elements.filter((element) => ids.includes(element.id));
  for (const element of selected) {
    const center = elementCenter(element);
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(element.angle);
    ctx.translate(-center.x, -center.y);
    const padding = 4 / zoom;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4 / zoom;
    ctx.setLineDash([]);
    ctx.strokeRect(element.x - padding, element.y - padding, element.width + padding * 2, element.height + padding * 2);
    ctx.restore();
  }
  if (!showHandles || selected.length !== 1) return;
  const element = selected[0];
  const size = 8 / zoom;
  for (const point of getHandlePoints(element, zoom)) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4 / zoom;
    ctx.setLineDash([]);
    if (point.handle === 'rotate') {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5 / zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(point.x - size / 2, point.y - size / 2, size, size);
      ctx.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
    }
    ctx.restore();
  }
}

function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, width: number, height: number, background: string) {
  let spacing = 24;
  while (spacing * camera.zoom < 14) spacing *= 2;
  const dark = isDarkColor(background);
  ctx.save();
  ctx.strokeStyle = dark ? 'rgba(255,255,255,.09)' : 'rgba(30,42,35,.075)';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  const startX = Math.floor((0 - camera.x) / camera.zoom / spacing) * spacing;
  const endX = (width - camera.x) / camera.zoom;
  for (let x = startX; x <= endX; x += spacing) {
    const screenX = Math.round(x * camera.zoom + camera.x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(screenX, 0);
    ctx.lineTo(screenX, height);
    ctx.stroke();
  }
  const startY = Math.floor((0 - camera.y) / camera.zoom / spacing) * spacing;
  const endY = (height - camera.y) / camera.zoom;
  for (let y = startY; y <= endY; y += spacing) {
    const screenY = Math.round(y * camera.zoom + camera.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, screenY);
    ctx.lineTo(width, screenY);
    ctx.stroke();
  }
  ctx.restore();
}

export type RenderOptions = {
  width: number;
  height: number;
  background: string;
  grid: boolean;
  selection?: { ids: string[]; showHandles: boolean };
};

export function renderBoard(ctx: CanvasRenderingContext2D, elements: BoardElement[], camera: Camera, options: RenderOptions) {
  const { width, height, background, grid } = options;
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = background === 'transparent' ? '#ffffff' : background;
  ctx.fillRect(0, 0, width, height);
  if (grid) drawGrid(ctx, camera, width, height, background);
  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);
  for (const element of elements) drawElement(ctx, element);
  if (options.selection && options.selection.ids.length) {
    drawSelectionOverlay(ctx, elements, options.selection.ids, options.selection.showHandles, camera.zoom);
  }
  ctx.restore();
  ctx.restore();
}

export async function exportBoardToPng(elements: BoardElement[], appState: BoardAppState, title: string): Promise<{ blob: Blob; filename: string } | null> {
  const bounds = sceneBounds(elements);
  if (!bounds) return null;
  const padding = 40;
  const boxWidth = Math.max(bounds.maxX - bounds.minX, 1) + padding * 2;
  const boxHeight = Math.max(bounds.maxY - bounds.minY, 1) + padding * 2;
  const scale = Math.min(2, 6000 / Math.max(boxWidth, boxHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(boxWidth * scale));
  canvas.height = Math.max(1, Math.ceil(boxHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.translate(padding - bounds.minX, padding - bounds.minY);
  const background = appState.background === 'transparent' ? '#ffffff' : appState.background;
  ctx.fillStyle = background;
  ctx.fillRect(bounds.minX - padding, bounds.minY - padding, boxWidth, boxHeight);
  const imageSources = elements
    .filter((element) => element.type === 'image' && element.src && !imageCache.has(element.src))
    .map((element) => loadImage(element.src as string));
  await Promise.all(imageSources);
  for (const element of elements) drawElement(ctx, element);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((result) => resolve(result), 'image/png'));
  if (!blob) return null;
  const safeTitle = title.trim().replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-').toLowerCase() || 'board';
  return { blob, filename: `${safeTitle}.png` };
}
