export type ReaderSelection = {
  text: string;
  context: string;
  hasParagraphContext: boolean;
  isWord: boolean;
};

export type PdfParagraphSelection = {
  text: string;
  startSpan: HTMLSpanElement;
  endSpan: HTMLSpanElement;
};

export type EpubTocItem = { label: string; href: string; subitems?: EpubTocItem[]; depth?: number };

type PdfTextSpan = { span: HTMLSpanElement; rect: DOMRect; text: string };
type PdfLine = { top: number; bottom: number; left: number; right: number; items: PdfTextSpan[] };

export function getReaderSelection(selection: Selection | null, fallbackContext = ''): ReaderSelection | null {
  const text = selection?.toString().trim() ?? '';
  if (!text) return null;
  const anchor = selection?.anchorNode;
  const anchorElement = anchor?.nodeType === Node.ELEMENT_NODE
    ? anchor as Element
    : anchor?.parentElement;
  const paragraph = anchorElement?.closest('p')?.textContent?.trim();
  return {
    text,
    context: paragraph || fallbackContext || text,
    hasParagraphContext: Boolean(paragraph || fallbackContext),
    isWord: text.split(/\s+/).length === 1 && /^[\p{L}\p{N}'’-]+$/u.test(text),
  };
}

export function flattenEpubToc(items: EpubTocItem[], depth = 0): EpubTocItem[] {
  return items.flatMap((item) => {
    const current = typeof item.label === 'string' && item.label.trim() &&
      typeof item.href === 'string' && item.href.trim()
      ? [{ label: item.label, href: item.href, depth }]
      : [];
    return [...current, ...flattenEpubToc(item.subitems ?? [], depth + 1)];
  });
}

export function isEpubCfi(value: unknown): value is string {
  return typeof value === 'string' && /^epubcfi\(.+\)$/.test(value);
}

function getPdfTextSpans(layer: Element): PdfTextSpan[] {
  return Array.from(layer.querySelectorAll('span[role="presentation"]'))
    .filter((span): span is HTMLSpanElement => span instanceof HTMLSpanElement)
    .map((span) => ({ span, rect: span.getBoundingClientRect(), text: span.textContent ?? '' }))
    .filter((item) => item.text.trim() && item.rect.height > 0);
}

function groupPdfLines(spans: PdfTextSpan[]): { lines: PdfLine[]; textHeight: number } {
  const heights = spans.map((item) => item.rect.height).sort((a, b) => a - b);
  const textHeight = heights[Math.floor(heights.length / 2)] ?? 12;
  const lineTolerance = Math.max(2, textHeight * 0.35);
  const lines: PdfLine[] = [];
  for (const item of spans) {
    const centerY = item.rect.top + item.rect.height / 2;
    let line = lines.find((candidate) => Math.abs((candidate.top + candidate.bottom) / 2 - centerY) <= lineTolerance);
    if (!line) {
      line = { top: item.rect.top, bottom: item.rect.bottom, left: item.rect.left, right: item.rect.right, items: [] };
      lines.push(line);
    }
    line.items.push(item);
    line.top = Math.min(line.top, item.rect.top);
    line.bottom = Math.max(line.bottom, item.rect.bottom);
    line.left = Math.min(line.left, item.rect.left);
    line.right = Math.max(line.right, item.rect.right);
  }
  lines.sort((left, right) => left.top - right.top || left.left - right.left);
  return { lines, textHeight };
}

function getPdfSelectionText(range: Range, textLayers: Element[]) {
  const selectedLines: string[] = [];
  for (const layer of textLayers) {
    if (!range.intersectsNode(layer)) continue;
    const items = getPdfTextSpans(layer)
      .filter((item) => range.intersectsNode(item.span))
      .map((item) => {
        const spanRange = document.createRange();
        spanRange.selectNodeContents(item.span);
        if (range.compareBoundaryPoints(Range.START_TO_START, spanRange) > 0) {
          spanRange.setStart(range.startContainer, range.startOffset);
        }
        if (range.compareBoundaryPoints(Range.END_TO_END, spanRange) < 0) {
          spanRange.setEnd(range.endContainer, range.endOffset);
        }
        return { ...item, text: spanRange.toString() };
      })
      .filter((item) => item.text.trim());
    if (!items.length) continue;

    const averageCharacterWidth = items.reduce(
      (total, item) => total + item.rect.width / Math.max(1, (item.span.textContent ?? '').trim().length),
      0,
    ) / items.length;
    for (const line of groupPdfLines(items).lines) {
      const words = [...line.items].sort((left, right) => left.rect.left - right.rect.left);
      const text = words.reduce((value, item, index) => {
        if (index === 0 || !value) return item.text;
        const previous = words[index - 1];
        const gap = item.rect.left - previous.rect.right;
        const needsSpace = gap > Math.max(1, averageCharacterWidth * 0.2) && !/\s$/.test(value) && !/^\s/.test(item.text);
        return `${value}${needsSpace ? ' ' : ''}${item.text}`;
      }, '').trim();
      if (text) selectedLines.push(text);
    }
  }

  return selectedLines.reduce((value, line, index) => {
    if (!value) return line;
    const wrappedHyphen = /-\s*$/.test(selectedLines[index - 1] ?? '') && /^\p{Ll}/u.test(line);
    return `${wrappedHyphen ? value.replace(/-\s*$/, '') : value} ${line}`;
  }, '').replace(/\s+/g, ' ').trim();
}

export function getPdfParagraph(textLayer: Element, anchorElement: Element | null): PdfParagraphSelection | null {
  const spans = getPdfTextSpans(textLayer);
  const anchorSpan = anchorElement?.closest('span');
  if (!anchorSpan || !spans.length) return null;

  const { lines: lineGroups, textHeight } = groupPdfLines(spans);
  const lineSpacings = lineGroups.slice(1)
    .map((line, index) => line.top - lineGroups[index].top)
    .filter((spacing) => spacing > textHeight * 0.6 && spacing < textHeight * 2)
    .sort((a, b) => a - b);
  const typicalLineSpacing = lineSpacings[Math.floor(lineSpacings.length / 2)] ?? textHeight * 1.2;
  const commonLeft = [...lineGroups].map((line) => line.left).sort((a, b) => a - b)[Math.floor(lineGroups.length / 2)];
  const averageCharacterWidth = spans.reduce((total, item) => total + item.rect.width / Math.max(1, item.text.trim().length), 0) / spans.length;
  const indentThreshold = Math.max(6, averageCharacterWidth * 1.5);
  const paragraphs: typeof lineGroups[] = [];
  for (const line of lineGroups) {
    const paragraph = paragraphs[paragraphs.length - 1];
    const previousLine = paragraph?.[paragraph.length - 1];
    const hasParagraphGap = previousLine !== undefined &&
      line.top - previousLine.bottom > Math.max(textHeight * 0.55, typicalLineSpacing * 0.45);
    const hasFirstLineIndent = previousLine !== undefined &&
      line.left - commonLeft > indentThreshold &&
      previousLine.left - commonLeft <= indentThreshold;
    if (!previousLine || hasParagraphGap || hasFirstLineIndent) paragraphs.push([line]);
    else paragraph.push(line);
  }

  const selectedLineIndex = lineGroups.findIndex((line) => line.items.some((item) => item.span === anchorSpan));
  const paragraph = paragraphs.find((group) => group.some((line) => lineGroups.indexOf(line) === selectedLineIndex));
  if (!paragraph) return null;

  const lines = paragraph.map((line) => {
    const words = line.items.sort((left, right) => left.rect.left - right.rect.left);
    const text = words.reduce((value, item, index) => {
      const current = item.text.trim();
      if (!current) return value;
      if (index === 0 || !value) return current;
      const previous = words[index - 1];
      const gap = item.rect.left - previous.rect.right;
      const separator = gap > Math.max(1, averageCharacterWidth * 0.2) && !/\s$/.test(value) ? ' ' : '';
      return `${value}${separator}${current}`;
    }, '');
    return { text, firstSpan: words[0]?.span, lastSpan: words.at(-1)?.span };
  });
  const text = lines.reduce((value, line, index) => {
    if (!line) return value;
    if (!value) return line.text;
    const previousLine = lines[index - 1];
    const startsNextLineWithLowercase = /^\p{Ll}/u.test(line.text);
    const lastItemText = previousLine?.lastSpan?.textContent?.trimEnd() ?? '';
    const wrappedHyphen = lastItemText.endsWith('-') && startsNextLineWithLowercase;
    return `${wrappedHyphen ? value.slice(0, -1) : value} ${line.text}`;
  }, '').trim();
  const startSpan = lines[0]?.firstSpan;
  const endSpan = lines.at(-1)?.lastSpan;
  return text && startSpan && endSpan ? { text, startSpan, endSpan } : null;
}

export function getPdfSelectionInStage(stage: Element | null, selection: Selection | null) {
  if (!stage || !selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const start = range.startContainer;
  const startElement = start.nodeType === Node.ELEMENT_NODE ? start as Element : start.parentElement;
  const textLayer = startElement?.closest('.pdf-text-layer');
  if (!textLayer || !stage.contains(textLayer)) return null;
  const paragraph = getPdfParagraph(textLayer, startElement);
  const layers = Array.from(stage.querySelectorAll('.pdf-text-layer'));
  const text = getPdfSelectionText(range, layers.length ? layers : [textLayer]);
  if (!text) return null;
  return { text, context: paragraph?.text ?? '', paragraph };
}
