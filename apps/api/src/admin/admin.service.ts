import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { CreateBookDto } from './dto/create-book.dto';
import { Express } from 'express';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookStorage: BookStorageService,
  ) {}

  async getStats() {
    const [books, users, posts, comments] = await Promise.all([
      this.prisma.book.count(),
      this.prisma.user.count(),
      this.prisma.post.count(),
      this.prisma.comment.count(),
    ]);
    return { books, users, posts, comments };
  }

  listBooks() {
    return this.prisma.book.findMany({
      include: { files: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createBook(dto: CreateBookDto, file: Express.Multer.File | undefined) {
    if (!file) {
      throw new BadRequestException('Upload a PDF or EPUB file');
    }
    const title = dto.title.trim();
    const author = dto.author.trim();
    const genre = dto.genre.trim();
    if (!title || !author || !genre) {
      throw new BadRequestException('Title, author, and genre cannot be empty');
    }
    const storedFile = await this.bookStorage.store(file);
    try {
      return await this.prisma.book.create({
        data: {
          title,
          author,
          genre,
          subtitle: dto.subtitle?.trim() || undefined,
          description: dto.description?.trim() || undefined,
          tagline: dto.tagline?.trim() || undefined,
          isbn: dto.isbn?.trim() || undefined,
          publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : undefined,
          priceCents: Math.round(Number(dto.price) * 100),
          audiobookPriceCents: dto.audiobookPrice === undefined
            ? undefined
            : Math.round(Number(dto.audiobookPrice) * 100),
          currency: dto.currency || 'USD',
          files: {
            create: {
              format: storedFile.format,
              storageKey: storedFile.storageKey,
              sizeBytes: file.size,
              checksum: storedFile.checksum,
            },
          },
        },
        include: { files: true },
      });
    } catch (error) {
      await this.bookStorage.remove(storedFile.storageKey);
      throw error;
    }
  }

  async deleteBook(id: string) {
    const book = await this.prisma.book.findUnique({
      where: { id },
      include: { files: true },
    });
    if (!book) throw new NotFoundException('Book not found');

    if (book.files.length) this.bookStorage.assertConfigured();

    await this.prisma.$transaction(async (transaction) => {
      await transaction.libraryItem.deleteMany({ where: { bookId: id } });
      await transaction.bookFile.deleteMany({ where: { bookId: id } });
      await transaction.book.delete({ where: { id } });
    });

    try {
      await Promise.all(book.files.map((file) => this.bookStorage.remove(file.storageKey)));
    } catch (error) {
      throw new ServiceUnavailableException(
        'The book was deleted, but one or more files could not be removed from storage',
        { cause: error },
      );
    }
    return { success: true };
  }

  listUsers() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        role: true,
        isBlocked: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async setUserBlocked(
    id: string,
    blocked: boolean,
    actorId: string,
    actorRole: Role,
  ) {
    if (id === actorId && blocked) {
      throw new ForbiddenException('You cannot block your own account');
    }
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role === Role.SUPER_ADMIN && actorRole !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a super admin can block a super admin');
    }
    return this.prisma.user.update({
      where: { id },
      data: { isBlocked: blocked },
      select: { id: true, email: true, role: true, isBlocked: true },
    });
  }

  listPosts() {
    return this.prisma.post.findMany({
      include: {
        user: { select: { id: true, email: true } },
        _count: { select: { comments: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async deletePost(id: string) {
    const result = await this.prisma.post.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Post not found');
    return { success: true };
  }

  listComments() {
    return this.prisma.comment.findMany({
      include: {
        user: { select: { id: true, email: true } },
        post: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async deleteComment(id: string) {
    const result = await this.prisma.comment.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Comment not found');
    return { success: true };
  }

  listRequests() {
    return this.prisma.bookRequest.findMany({
      include: {
        user: {
          select: { id: true, email: true, profile: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async deleteRequest(id: string) {
    const result = await this.prisma.bookRequest.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Book request not found');
    return { success: true };
  }
}
