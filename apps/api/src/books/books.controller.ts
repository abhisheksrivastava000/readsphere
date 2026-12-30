import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BooksService } from './books.service';

@Controller('books')
export class BooksController {
  constructor(private readonly booksService: BooksService) {}

  @UseGuards(JwtAuthGuard)
  @Get(':id/read')
  async read(
    @Param('id') id: string,
    @Req() req: Request & { user: { id: string } },
    @Res() res: Response,
  ) {
    const file = await this.booksService.getPurchasedFile(id, req.user.id);
    res.setHeader(
      'Content-Type',
      file.format === 'PDF' ? 'application/pdf' : 'application/epub+zip',
    );
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.content);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/download')
  async download(
    @Param('id') id: string,
    @Req() req: Request & { user: { id: string } },
    @Res() res: Response,
  ) {
    const file = await this.booksService.getPurchasedFile(id, req.user.id, { forDownload: true });
    const filename = `${file.title.replace(/[^\w.-]+/g, '_')}.${file.format.toLowerCase()}`;
    res.setHeader(
      'Content-Type',
      'application/epub+zip',
    );
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.content);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/preview')
  async preview(@Param('id') id: string) {
    return this.booksService.getPreview(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/rental-quote')
  async getRentalQuote(
    @Param('id') id: string,
    @Query('kind') kind?: string,
    @Query('days') days?: string,
    @Query('currency') currency?: string,
  ) {
    return this.booksService.getRentalQuote(id, kind, days, currency);
  }

  @Get(':id')
  async getBook(@Param('id') id: string) {
    return this.booksService.findOne(id);
  }

  @Get()
  async getAll(@Query('skip') skip?: string, @Query('take') take?: string) {
    const skipNum = skip ? parseInt(skip, 10) : undefined;
    const takeNum = take ? parseInt(take, 10) : undefined;
    return this.booksService.findAll(skipNum, takeNum);
  }
}
