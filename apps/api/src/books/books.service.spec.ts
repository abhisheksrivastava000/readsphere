import { Test, TestingModule } from '@nestjs/testing';
import { BooksService } from './books.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundException } from '@nestjs/common';

describe('BooksService', () => {
  let service: BooksService;
  let prisma: PrismaService;

  const mockBook = {
    id: 'book-123',
    title: 'Test Book',
    subtitle: null,
    description: 'A test book',
    isbn: '1234567890',
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    files: [],
  } as any;

  const prismaMock = {
    book: {
      findUnique: jest.fn().mockImplementation(({ where: { id } }) => {
        if (id === mockBook.id) return Promise.resolve(mockBook);
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockImplementation((args) => {
        // simple mock returning array of mockBook repeated for demonstration
        const result = [mockBook];
        return Promise.resolve(result);
      }),
    },
  } as unknown as PrismaService;
    book: {
      findUnique: jest.fn().mockImplementation(({ where: { id } }) => {
        if (id === mockBook.id) return Promise.resolve(mockBook);
        return Promise.resolve(null);
      }),
    },
  } as unknown as PrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [BooksService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();

    service = module.get<BooksService>(BooksService);
    prisma = module.get<PrismaService>(PrismaService);
  });

  it('should return a book when it exists', async () => {
    const result = await service.findOne(mockBook.id);
    expect(result).toEqual(mockBook);
    expect(prisma.book.findUnique).toHaveBeenCalledWith({ where: { id: mockBook.id } });
  });

  it('should throw NotFoundException when book does not exist', async () => {
    await expect(service.findOne('non-existent')).rejects.toBeInstanceOf(NotFoundException);
  });
});
