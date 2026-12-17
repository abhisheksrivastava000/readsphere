import { Request, Response } from 'express';
import { BooksService } from './books.service';
import { BooksController } from './books.controller';

describe('BooksController', () => {
  const booksService = {
    getPurchasedFile: jest.fn(),
  } as unknown as BooksService;
  const controller = new BooksController(booksService);
  const response = {
    setHeader: jest.fn(),
    send: jest.fn(),
  } as unknown as Response;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['PDF', 'application/pdf'],
    ['EPUB', 'application/epub+zip'],
  ])('serves an entitled %s book inline', async (format, contentType) => {
    const content = Buffer.from('book file');
    (booksService.getPurchasedFile as jest.Mock).mockResolvedValue({
      title: 'Test Book',
      format,
      content,
    });

    await controller.read(
      'book-id',
      { user: { id: 'reader-id' } } as Request & { user: { id: string } },
      response,
    );

    expect(booksService.getPurchasedFile).toHaveBeenCalledWith('book-id', 'reader-id');
    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', contentType);
    expect(response.setHeader).toHaveBeenCalledWith('Content-Disposition', 'inline');
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(response.send).toHaveBeenCalledWith(content);
  });
});
