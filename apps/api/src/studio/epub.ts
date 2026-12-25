import { randomUUID } from 'node:crypto';

type EpubInput = {
  title: string;
  author: string;
  subtitle?: string;
  body: string;
  description?: string;
  genre?: string;
  isbn?: string;
  publishedAt?: Date | string | null;
  language?: string;
};

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function inlineMarkdown(text: string) {
  return escapeXml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function markdownToXhtml(body: string) {
  const lines = body.split('\n');
  const blocks: string[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (!paragraph.length) return;
    blocks.push(`<p>${paragraph.map(inlineMarkdown).join('<br />')}</p>`);
    paragraph = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (!trimmed) {
      flush();
    } else if (heading) {
      flush();
      const level = heading[1].length + 1;
      blocks.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
    } else if (/^---+$/.test(trimmed)) {
      flush();
      blocks.push('<hr />');
    } else if (trimmed.startsWith('> ')) {
      flush();
      blocks.push(`<blockquote><p>${inlineMarkdown(trimmed.slice(2))}</p></blockquote>`);
    } else {
      paragraph.push(trimmed.replace(/^[-*]\s+/, '• '));
    }
  }
  flush();
  return blocks.join('\n');
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(entries: { name: string; data: Buffer }[]) {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const checksum = crc32(entry.data);
    const size = entry.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x0021, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, entry.data);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0, 8);
    directory.writeUInt16LE(0, 10);
    directory.writeUInt16LE(0, 12);
    directory.writeUInt16LE(0x0021, 14);
    directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(size, 20);
    directory.writeUInt32LE(size, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += local.length + name.length + size;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export function buildEpub({ title, author, subtitle, body, description, genre, isbn, publishedAt, language }: EpubInput) {
  const identifier = `urn:uuid:${randomUUID()}`;
  const safeTitle = escapeXml(title);
  const safeAuthor = escapeXml(author);
  const safeSubtitle = subtitle ? escapeXml(subtitle) : '';
  const safeLanguage = escapeXml(language || 'en');
  const safeDescription = description ? escapeXml(description) : '';
  const safeGenre = genre ? escapeXml(genre) : '';
  const safeIsbn = isbn ? escapeXml(isbn.replace(/^urn:isbn:/i, '')) : '';
  const published = publishedAt ? new Date(publishedAt) : null;
  const safeDate = published && !Number.isNaN(published.getTime()) ? published.toISOString().slice(0, 10) : '';
  const content = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${safeLanguage}" lang="${safeLanguage}">`,
    `<head><title>${safeTitle}</title><link rel="stylesheet" type="text/css" href="style.css" /></head>`,
    '<body>',
    `<h1>${safeTitle}</h1>`,
    safeSubtitle ? `<p class="subtitle">${safeSubtitle}</p>` : '',
    `<p class="author">${safeAuthor}</p>`,
    markdownToXhtml(body),
    '</body></html>',
  ].filter(Boolean).join('\n');
  const packageFile = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="2.0">',
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `<dc:title>${safeTitle}</dc:title>`,
    `<dc:creator>${safeAuthor}</dc:creator>`,
    `<dc:language>${safeLanguage}</dc:language>`,
    `<dc:identifier id="bookid">${identifier}</dc:identifier>`,
    safeIsbn ? `<dc:identifier>urn:isbn:${safeIsbn}</dc:identifier>` : '',
    safeDescription ? `<dc:description>${safeDescription}</dc:description>` : '',
    safeGenre ? `<dc:subject>${safeGenre}</dc:subject>` : '',
    safeDate ? `<dc:date>${safeDate}</dc:date>` : '',
    '<dc:publisher>ReadSphere</dc:publisher>',
    '</metadata>',
    '<manifest>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />',
    '<item id="style" href="style.css" media-type="text/css" />',
    '<item id="content" href="content.xhtml" media-type="application/xhtml+xml" />',
    '</manifest>',
    '<spine toc="ncx"><itemref idref="content" /></spine>',
    '</package>',
  ].filter(Boolean).join('\n');
  const toc = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">',
    `<head><meta name="dtb:uid" content="${identifier}" /><meta name="dtb:depth" content="1" /><meta name="dtb:totalPageCount" content="0" /><meta name="dtb:maxPageNumber" content="0" /></head>`,
    `<docTitle><text>${safeTitle}</text></docTitle>`,
    `<navMap><navPoint id="navPoint-1" playOrder="1"><navLabel><text>${safeTitle}</text></navLabel><content src="content.xhtml" /></navPoint></navMap>`,
    '</ncx>',
  ].join('\n');
  const container = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" /></rootfiles>',
    '</container>',
  ].join('\n');
  const style = 'body { font-family: Georgia, serif; line-height: 1.7; margin: 6%; } h1 { font-size: 2em; font-weight: normal; } .subtitle { font-style: italic; color: #555; } .author { margin-bottom: 2em; } blockquote { margin-left: 1.5em; color: #444; } hr { border: 0; border-top: 1px solid #ccc; margin: 2em 0; }';
  return zipStore([
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'utf8') },
    { name: 'META-INF/container.xml', data: Buffer.from(container, 'utf8') },
    { name: 'OEBPS/content.opf', data: Buffer.from(packageFile, 'utf8') },
    { name: 'OEBPS/toc.ncx', data: Buffer.from(toc, 'utf8') },
    { name: 'OEBPS/style.css', data: Buffer.from(style, 'utf8') },
    { name: 'OEBPS/content.xhtml', data: Buffer.from(content, 'utf8') },
  ]);
}
