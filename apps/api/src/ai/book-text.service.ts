import { Injectable, Logger } from '@nestjs/common';
import JSZip from 'jszip';
import { posix } from 'node:path';

export type BookSection = {
  label: string;
  text: string;
};

type PdfTextItem = { str?: string; hasEOL?: boolean };
type PdfPage = {
  getTextContent: () => Promise<{ items: PdfTextItem[] }>;
};
type PdfDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPage>;
  destroy?: () => Promise<void>;
};
type PdfModule = {
  getDocument: (options: Record<string, unknown>) => { promise: Promise<PdfDocument> };
};

const MAX_PDF_PAGES = 800;

@Injectable()
export class BookTextService {
  private readonly logger = new Logger(BookTextService.name);

  async extract(
    format: string,
    content: Buffer,
    options: { maxPages?: number; maxSections?: number } = {},
  ): Promise<BookSection[]> {
    if (format === 'EPUB') return this.extractEpub(content, options.maxSections);
    if (format === 'PDF') return this.extractPdf(content, options.maxPages, options.maxSections);
    return [];
  }

  private async extractEpub(content: Buffer, maxSections?: number): Promise<BookSection[]> {
    const zip = await JSZip.loadAsync(content);
    const container = await zip.file('META-INF/container.xml')?.async('string');
    const opfPath = container?.match(/full-path="([^"]+)"/i)?.[1];
    if (!opfPath) throw new Error('EPUB package document was not found.');
    const decodedOpfPath = decodeXml(opfPath);
    const opf = await zip.file(decodedOpfPath)?.async('string');
    if (!opf) throw new Error('EPUB package document was not readable.');

    const manifest = new Map<string, string>();
    for (const match of opf.matchAll(/<item\b[^>]*>/gi)) {
      const tag = match[0];
      const id = attr(tag, 'id');
      const href = attr(tag, 'href');
      if (id && href) manifest.set(id, href);
    }
    const spine = [...opf.matchAll(/<itemref\b[^>]*>/gi)]
      .map((match) => attr(match[0], 'idref'))
      .filter((id): id is string => Boolean(id));
    const opfDir = posix.dirname(decodedOpfPath);
    const sections: BookSection[] = [];

    for (const id of spine) {
      if (maxSections && sections.length >= maxSections) break;
      const href = manifest.get(id);
      if (!href) continue;
      const cleanHref = decodeURIComponent(href.split('#')[0]);
      const filePath = posix.normalize(posix.join(opfDir, cleanHref)).replace(/^\/+/, '');
      const html = await zip.file(filePath)?.async('string');
      if (!html) continue;
      const text = htmlToText(html);
      if (!text) continue;
      const heading = html.match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i)?.[1];
      const title = heading ? htmlToText(heading).slice(0, 80) : '';
      sections.push({ label: title || `Section ${sections.length + 1}`, text });
    }
    return sections;
  }

  private async extractPdf(content: Buffer, maxPages?: number, maxSections?: number): Promise<BookSection[]> {
    const dynamicImport = new Function('specifier', 'return import(specifier)') as (
      specifier: string,
    ) => Promise<PdfModule>;
    const pdfjs = await dynamicImport('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(content),
      useSystemFonts: true,
      disableFontFace: true,
      isEvalSupported: false,
    });
    const document = await loadingTask.promise;
    try {
      const pageCount = Math.min(
        document.numPages,
        MAX_PDF_PAGES,
        maxPages && maxPages > 0 ? maxPages : Number.MAX_SAFE_INTEGER,
      );
      const sections: BookSection[] = [];
      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
        if (maxSections && sections.length >= maxSections) break;
        const page = await document.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const lines: string[] = [];
        let line = '';
        for (const item of textContent.items) {
          line += item.str ?? '';
          if (item.hasEOL) {
            if (line.trim()) lines.push(line.trim());
            line = '';
          }
        }
        if (line.trim()) lines.push(line.trim());
        const text = lines.join('\n').replace(/[ \t]+/g, ' ').trim();
        if (!text) continue;
        sections.push({ label: `Page ${pageNumber}`, text });
      }
      return sections;
    } finally {
      await document.destroy?.().catch((error: unknown) => {
        this.logger.warn(`Could not release PDF document: ${error instanceof Error ? error.message : 'unknown error'}`);
      });
    }
  }
}

function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
  return match ? decodeXml(match[1]) : null;
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/g, ' ');
}

function htmlToText(html: string): string {
  const withoutHidden = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');
  const withBreaks = withoutHidden
    .replace(/<(?:br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|section|article|tr)>/gi, '\n\n');
  return decodeXml(withBreaks.replace(/<[^>]+>/g, ' '))
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
