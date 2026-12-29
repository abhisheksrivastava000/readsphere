import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';

type RenderTask = {
  cancel: () => void;
  cancelTextLayer?: () => void;
  promise: Promise<unknown>;
};

export function MobilePdfPage({ document, pageNumber, width, onError }: {
  document: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  onError: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const taskRef = useRef<RenderTask | null>(null);
  const [size, setSize] = useState({ width, height: Math.round(width * 297 / 210) });

  useEffect(() => {
    let active = true;
    const render = async () => {
      const previous = taskRef.current;
      if (previous) {
        previous.cancel();
        previous.cancelTextLayer?.();
        await previous.promise.catch(() => undefined);
        if (taskRef.current === previous) taskRef.current = null;
      }
      if (!active) return;
      try {
        const page = await document.getPage(pageNumber);
        if (!active) return;
        const pdfjs = await import('pdfjs-dist');
        const canvas = canvasRef.current;
        const textLayerContainer = textLayerRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !textLayerContainer || !context) throw new Error('The PDF page could not be rendered.');
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        setSize({ width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
        const renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        });
        const task: RenderTask = {
          cancel: () => renderTask.cancel(),
          promise: renderTask.promise,
        };
        taskRef.current = task;
        const textContent = await page.getTextContent();
        if (!active) return;
        const textLayer = new pdfjs.TextLayer({
          textContentSource: textContent,
          container: textLayerContainer,
          viewport,
        });
        task.cancelTextLayer = () => textLayer.cancel();
        textLayerContainer.replaceChildren();
        Object.assign(textLayerContainer.style, {
          left: '0px',
          top: '0px',
          width: `${viewport.width}px`,
          height: `${viewport.height}px`,
        });
        await Promise.all([renderTask.promise, textLayer.render()]);
        if (taskRef.current === task) taskRef.current = null;
      } catch (cause) {
        if (!active) return;
        const name = cause instanceof Error ? cause.name + cause.message : '';
        if (!/cancel/i.test(name)) onError(cause instanceof Error ? cause.message : 'This page could not be shown.');
      }
    };
    void render();
    return () => {
      active = false;
      const task = taskRef.current;
      if (task) {
        task.cancel();
        task.cancelTextLayer?.();
      }
    };
  }, [document, onError, pageNumber, width]);

  return (
    <div className="pdf-page-view m-reader-pdf-page" style={{ width: size.width, height: size.height }}>
      <canvas ref={canvasRef} className="pdf-page-canvas" aria-label={`Page ${pageNumber}`} />
      <div ref={textLayerRef} className="pdf-text-layer" aria-hidden="true" />
    </div>
  );
}

export function MobilePdfThumb({ document, pageNumber }: { document: PDFDocumentProxy; pageNumber: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [height, setHeight] = useState(119);

  useEffect(() => {
    let active = true;
    let task: { cancel: () => void } | null = null;
    const render = async () => {
      try {
        const page = await document.getPage(pageNumber);
        if (!active) return;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 84 / base.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        setHeight(Math.floor(viewport.height));
        const renderTask = page.render({ canvasContext: context, viewport });
        task = renderTask;
        await renderTask.promise;
      } catch {
        // A thumbnail can fail without blocking reading.
      }
    };
    void render();
    return () => {
      active = false;
      task?.cancel();
    };
  }, [document, pageNumber]);

  return <canvas ref={canvasRef} className="m-reader-thumb-canvas" style={{ width: 84, height }} aria-hidden="true" />;
}
