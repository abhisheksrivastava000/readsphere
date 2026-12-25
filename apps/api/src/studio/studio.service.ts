import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StudioProject, StudioProjectStatus } from '@prisma/client';
import { Express } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SaveStudioProjectDto } from './dto/studio.dto';
import { buildEpub } from './epub';
import { convertCents, mergeDualCents, pricePair } from '../payments/pricing';

function cleanAuthors(authors: string[] | undefined) {
  return (authors ?? []).map((author) => author.trim()).filter(Boolean);
}

function parsePublishedAt(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('Enter a valid publication date.');
  }
  return date;
}

function safeFilename(title: string) {
  return title.replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-') || 'book';
}

@Injectable()
export class StudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookStorage: BookStorageService,
  ) {}

  async listProjects(userId: string) {
    const projects = await this.prisma.studioProject.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return projects.map((project) => this.toView(project));
  }

  async saveProject(userId: string, dto: SaveStudioProjectDto) {
    if (dto.id) {
      const existing = await this.prisma.studioProject.findFirst({ where: { id: dto.id, userId } });
      if (!existing) throw new NotFoundException('Project not found');
      const data: Prisma.StudioProjectUpdateInput = {};
      if (dto.title !== undefined) data.title = dto.title.trim() || 'Untitled book';
      if (dto.subtitle !== undefined) data.subtitle = dto.subtitle.trim();
      if (dto.body !== undefined) data.body = dto.body;
      if (dto.authors !== undefined) data.authors = cleanAuthors(dto.authors);
      if (dto.genre !== undefined) data.genre = dto.genre.trim();
      if (dto.description !== undefined) data.description = dto.description.trim();
      if (dto.tagline !== undefined) data.tagline = dto.tagline.trim();
      if (dto.isbn !== undefined) data.isbn = dto.isbn.trim();
      if (dto.publishedAt !== undefined) data.publishedAt = parsePublishedAt(dto.publishedAt);
      if (dto.priceCents !== undefined || dto.priceInrCents !== undefined || dto.currency !== undefined) {
        let prices: { usdCents: number; inrCents: number };
        if (dto.currency === 'INR' && dto.priceInrCents === undefined && dto.priceCents !== undefined) {
          prices = { usdCents: convertCents(dto.priceCents, 'INR', 'USD'), inrCents: dto.priceCents };
        } else {
          prices = mergeDualCents({
            usdCents: dto.priceCents,
            inrCents: dto.priceInrCents,
            existingUsdCents: existing.priceCents,
            existingInrCents: existing.priceInrCents,
            legacyCurrency: existing.currency,
          });
        }
        data.priceCents = prices.usdCents;
        data.priceInrCents = prices.inrCents;
        data.currency = 'USD';
      }
      const audio = this.resolveOptionalAudio(dto, existing);
      if (audio !== undefined) {
        data.audiobookPriceCents = audio.usdCents;
        data.audiobookPriceInrCents = audio.inrCents;
      }
      const updated = await this.prisma.studioProject.update({ where: { id: existing.id }, data });
      return this.toView(updated);
    }
    const prices = dto.currency === 'INR' && dto.priceInrCents === undefined && dto.priceCents !== undefined
      ? { usdCents: convertCents(dto.priceCents, 'INR', 'USD'), inrCents: dto.priceCents }
      : mergeDualCents({ usdCents: dto.priceCents ?? 0, inrCents: dto.priceInrCents, legacyCurrency: dto.currency });
    const audio = this.resolveOptionalAudio(dto);
    const created = await this.prisma.studioProject.create({
      data: {
        userId,
        title: dto.title?.trim() || 'Untitled book',
        subtitle: dto.subtitle?.trim() ?? '',
        body: dto.body ?? '',
        authors: cleanAuthors(dto.authors),
        genre: dto.genre?.trim() ?? '',
        description: dto.description?.trim() ?? '',
        tagline: dto.tagline?.trim() ?? '',
        isbn: dto.isbn?.trim() ?? '',
        publishedAt: parsePublishedAt(dto.publishedAt),
        priceCents: prices.usdCents,
        priceInrCents: prices.inrCents,
        audiobookPriceCents: audio?.usdCents ?? null,
        audiobookPriceInrCents: audio?.inrCents ?? null,
        currency: 'USD',
      },
    });
    return this.toView(created);
  }

  private resolveOptionalAudio(
    dto: { audiobookPriceCents?: number | null; audiobookPriceInrCents?: number | null; currency?: string },
    existing?: { audiobookPriceCents: number | null; audiobookPriceInrCents: number | null; currency: string },
  ) {
    if (dto.audiobookPriceCents === undefined && dto.audiobookPriceInrCents === undefined) {
      return existing
        ? { usdCents: existing.audiobookPriceCents, inrCents: existing.audiobookPriceInrCents }
        : undefined;
    }
    if (dto.audiobookPriceCents === null || dto.audiobookPriceInrCents === null) {
      return { usdCents: null, inrCents: null };
    }
    const legacy = dto.currency ?? existing?.currency ?? 'USD';
    if (dto.audiobookPriceCents === undefined) {
      const inr = dto.audiobookPriceInrCents as number;
      return {
        usdCents: existing?.audiobookPriceCents ?? convertCents(inr, 'INR', 'USD'),
        inrCents: inr,
      };
    }
    if (dto.audiobookPriceInrCents === undefined) {
      const usd = dto.audiobookPriceCents;
      if (legacy === 'INR') {
        return { usdCents: convertCents(usd, 'INR', 'USD'), inrCents: usd };
      }
      return { usdCents: usd, inrCents: convertCents(usd, 'USD', 'INR') };
    }
    return { usdCents: dto.audiobookPriceCents, inrCents: dto.audiobookPriceInrCents };
  }

  async deleteProject(userId: string, id: string) {
    const existing = await this.prisma.studioProject.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException('Project not found');
    if (existing.status === StudioProjectStatus.PUBLISHED) {
      throw new BadRequestException('Published books stay in the store. You can still edit or publish changes.');
    }
    await this.prisma.studioProject.delete({ where: { id: existing.id } });
    return { success: true };
  }

  async exportProject(userId: string, id: string) {
    const project = await this.prisma.studioProject.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');
    const title = project.title.trim();
    if (!title || title === 'Untitled book') {
      throw new BadRequestException('Add a title before exporting this EPUB.');
    }
    if (!project.body.trim()) {
      throw new BadRequestException('Write some text before exporting this EPUB.');
    }
    const author = await this.resolveAuthor(project, userId);
    const buffer = buildEpub({
      title,
      author,
      subtitle: project.subtitle.trim() || undefined,
      body: project.body,
      description: project.description.trim() || undefined,
      genre: project.genre.trim() || undefined,
      isbn: project.isbn.trim() || undefined,
      publishedAt: project.publishedAt,
    });
    return { filename: `${safeFilename(title)}.epub`, buffer };
  }

  async publishProject(userId: string, id: string) {
    const project = await this.prisma.studioProject.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');
    const title = project.title.trim();
    const body = project.body.trim();
    if (!title || title === 'Untitled book') {
      throw new BadRequestException('Add a title before publishing this book.');
    }
    if (!body) {
      throw new BadRequestException('Write some text before publishing this book.');
    }
    const authors = cleanAuthors(project.authors);
    if (!authors.length) {
      throw new BadRequestException('Add the author name in Book details before publishing.');
    }
    const author = authors.join(', ');
    const genre = project.genre.trim();
    if (!genre) {
      throw new BadRequestException('Add a genre in Book details before publishing.');
    }
    const description = project.description.trim();
    if (!description) {
      throw new BadRequestException('Add a description in Book details before publishing.');
    }
    const ebookPrices = pricePair(project.priceCents, project.priceInrCents, project.currency);
    if (!Number.isInteger(ebookPrices.usdCents) || ebookPrices.usdCents < 1) {
      throw new BadRequestException('Set the ebook price in USD in Book details before publishing.');
    }
    if (!Number.isInteger(ebookPrices.inrCents) || ebookPrices.inrCents < 1) {
      throw new BadRequestException('Set the ebook price in INR in Book details before publishing.');
    }
    if (ebookPrices.usdCents > 99999900 || ebookPrices.inrCents > 99999900) {
      throw new BadRequestException('The ebook price is too high.');
    }
    const hasAudioUsd = project.audiobookPriceCents !== null;
    const hasAudioInr = project.audiobookPriceInrCents !== null;
    if (hasAudioUsd !== hasAudioInr) {
      throw new BadRequestException('Set audiobook prices in both USD and INR, or leave both blank.');
    }
    const audioPrices = hasAudioUsd && hasAudioInr
      ? pricePair(project.audiobookPriceCents as number, project.audiobookPriceInrCents, project.currency)
      : null;
    if (
      audioPrices !== null
      && (!Number.isInteger(audioPrices.usdCents) || audioPrices.usdCents < 1
        || !Number.isInteger(audioPrices.inrCents) || audioPrices.inrCents < 1)
    ) {
      throw new BadRequestException('Set valid audiobook prices in USD and INR, or leave both blank.');
    }
    const subtitle = project.subtitle.trim();
    const tagline = project.tagline.trim();
    const isbn = project.isbn.trim();
    const existing = project.bookId
      ? await this.prisma.book.findUnique({ where: { id: project.bookId }, include: { files: true } })
      : null;
    if (isbn) {
      const duplicate = await this.prisma.book.findFirst({
        where: {
          isbn,
          ...(existing ? { NOT: { id: existing.id } } : {}),
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new BadRequestException('This ISBN is already used by another book.');
      }
    }
    const publishedAt = project.publishedAt ?? existing?.publishedAt ?? new Date();
    const buffer = buildEpub({
      title,
      author,
      subtitle: subtitle || undefined,
      body: project.body,
      description,
      genre,
      isbn: isbn || undefined,
      publishedAt,
    });
    const stored = await this.bookStorage.store({
      originalname: 'manuscript.epub',
      buffer,
      size: buffer.length,
    } as Express.Multer.File);
    const fileData = {
      format: stored.format,
      storageKey: stored.storageKey,
      sizeBytes: buffer.length,
      checksum: stored.checksum,
    };
    const bookData = {
      title,
      author,
      genre,
      subtitle: subtitle || null,
      description,
      tagline: tagline || null,
      isbn: isbn || null,
      publishedAt,
      priceCents: ebookPrices.usdCents,
      priceInrCents: ebookPrices.inrCents,
      audiobookPriceCents: audioPrices?.usdCents ?? null,
      audiobookPriceInrCents: audioPrices?.inrCents ?? null,
      currency: 'USD',
    };
    try {
      let bookId: string;
      if (existing) {
        await this.prisma.book.update({
          where: { id: existing.id },
          data: {
            ...bookData,
            files: { deleteMany: {}, create: fileData },
          },
        });
        bookId = existing.id;
        await Promise.all(existing.files.map((file) => this.bookStorage.remove(file.storageKey).catch(() => undefined)));
      } else {
        const created = await this.prisma.book.create({
          data: {
            ...bookData,
            files: { create: fileData },
          },
        });
        bookId = created.id;
      }
      const updated = await this.prisma.studioProject.update({
        where: { id: project.id },
        data: { status: StudioProjectStatus.PUBLISHED, bookId },
      });
      return this.toView(updated);
    } catch (error) {
      await this.bookStorage.remove(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  private async resolveAuthor(project: StudioProject, userId: string) {
    const authors = cleanAuthors(project.authors);
    if (authors.length) return authors.join(', ');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, profile: { select: { name: true } } },
    });
    return user?.profile?.name?.trim()
      || user?.email.split('@')[0]
      || 'Unknown author';
  }

  private toView(project: StudioProject) {
    const prices = pricePair(project.priceCents, project.priceInrCents, project.currency);
    const audio = project.audiobookPriceCents !== null
      ? pricePair(project.audiobookPriceCents, project.audiobookPriceInrCents, project.currency)
      : null;
    return {
      id: project.id,
      title: project.title,
      subtitle: project.subtitle,
      body: project.body,
      authors: project.authors,
      genre: project.genre,
      description: project.description,
      tagline: project.tagline,
      isbn: project.isbn,
      publishedAt: project.publishedAt,
      priceCents: prices.usdCents,
      priceInrCents: prices.inrCents,
      audiobookPriceCents: audio?.usdCents ?? null,
      audiobookPriceInrCents: audio?.inrCents ?? null,
      currency: 'USD',
      status: project.status,
      bookId: project.bookId,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  }
}
