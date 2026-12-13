import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Book } from '@prisma/client';

@Injectable()
export class BooksService {
  constructor(private readonly prisma: PrismaService) {}

  async findOne(id: string): Promise<Book> {
    const book = await this.prisma.book.findUnique({ where: { id } });
    if (!book) {
      throw new NotFoundException('Book not found');
    }
    return book;
  }

  async findAll(skip?: number, take?: number): Promise<Book[]> {
    const args: any = {};
    if (skip !== undefined) args.skip = skip;
    if (take !== undefined) args.take = take;
    return this.prisma.book.findMany(args);
  }

  // Additional CRUD methods can be added later (create, update, delete, pagination)
}
