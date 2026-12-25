import JSZip from 'jszip';
import { BookTextService } from './book-text.service';

describe('BookTextService', () => {
  const service = new BookTextService();

  it('extracts reading-order sections from an EPUB', async () => {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
    zip.file('OEBPS/content.opf', [
      '<package><manifest>',
      '<item id="c1" href="chapter1.xhtml"/>',
      '<item id="c2" href="chapter2.xhtml"/>',
      '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    ].join(''));
    zip.file('OEBPS/chapter1.xhtml', '<html><body><h1>First Light</h1><p>The quiet harbor woke.</p></body></html>');
    zip.file('OEBPS/chapter2.xhtml', '<html><body><p>The second chapter arrived.</p></body></html>');
    const buffer = await zip.generateAsync({ type: 'nodebuffer' });

    const sections = await service.extract('EPUB', buffer);

    expect(sections).toEqual([
      { label: 'First Light', text: 'First Light\nThe quiet harbor woke.' },
      { label: 'Section 2', text: 'The second chapter arrived.' },
    ]);
  });

  it('returns no sections for unsupported formats', async () => {
    await expect(service.extract('MOBI', Buffer.from('x'))).resolves.toEqual([]);
  });
});
