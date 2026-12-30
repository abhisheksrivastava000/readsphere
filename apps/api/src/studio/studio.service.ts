import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StudioProject, StudioProjectStatus } from '@prisma/client';
import { Express } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SaveStudioProjectDto } from './dto/studio.dto';
import { ReviewStudioProjectDto } from '../admin/dto/review-studio.dto';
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

function countWords(body: string) {
  const text = body.trim();
  return text ? text.split(/\s+/).length : 0;
}

type VersionReason = 'AUTOSAVE' | 'MANUAL' | 'SUBMIT' | 'PUBLISH' | 'RESTORE';
const VERSION_SAVE_WINDOW_MS = 10 * 60 * 1000;
const MAX_VERSIONS_PER_PROJECT = 50;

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
      await this.recordVersion(userId, updated, 'AUTOSAVE');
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
    await this.recordVersion(userId, created, 'AUTOSAVE');
    return this.toView(created);
  }

  async listVersions(userId: string, projectId: string) {
    await this.ensureProject(userId, projectId);
    const versions = await this.prisma.studioProjectVersion.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: MAX_VERSIONS_PER_PROJECT,
      select: {
        id: true,
        title: true,
        wordCount: true,
        reason: true,
        createdAt: true,
      },
    });
    return versions;
  }

  async createVersion(userId: string, projectId: string) {
    const project = await this.ensureProject(userId, projectId);
    await this.recordVersion(userId, project, 'MANUAL', true);
    return this.listVersions(userId, projectId);
  }

  async restoreVersion(userId: string, projectId: string, versionId: string) {
    const project = await this.ensureProject(userId, projectId);
    const version = await this.prisma.studioProjectVersion.findFirst({
      where: { id: versionId, projectId },
    });
    if (!version) throw new NotFoundException('Version not found');
    await this.recordVersion(userId, project, 'AUTOSAVE', true);
    const updated = await this.prisma.studioProject.update({
      where: { id: project.id },
      data: {
        title: version.title || 'Untitled book',
        subtitle: version.subtitle,
        body: version.body,
        authors: version.authors,
        genre: version.genre,
        description: version.description,
        tagline: version.tagline,
        isbn: version.isbn,
        publishedAt: version.publishedAt,
        priceCents: version.priceCents,
        priceInrCents: version.priceInrCents,
        audiobookPriceCents: version.audiobookPriceCents,
        audiobookPriceInrCents: version.audiobookPriceInrCents,
        currency: version.currency,
      },
    });
    await this.recordVersion(userId, updated, 'RESTORE', true);
    return this.toView(updated);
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
    if (existing.status === StudioProjectStatus.PUBLISHED || existing.bookId) {
      throw new BadRequestException('Published books stay in the store. You can still edit or submit changes.');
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

  async submitProject(userId: string, id: string) {
    const project = await this.prisma.studioProject.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');
    this.projectContent(project);
    this.assertValidPrices('ebook', pricePair(project.priceCents, project.priceInrCents, project.currency));
    const hasAudioUsd = project.audiobookPriceCents !== null;
    const hasAudioInr = project.audiobookPriceInrCents !== null;
    if (hasAudioUsd !== hasAudioInr) {
      throw new BadRequestException('Set audiobook prices in both USD and INR, or leave both blank.');
    }
    if (hasAudioUsd && hasAudioInr) {
      this.assertValidPrices(
        'audiobook',
        pricePair(project.audiobookPriceCents as number, project.audiobookPriceInrCents, project.currency),
      );
    }
    if (project.status === StudioProjectStatus.IN_REVIEW) {
      return this.toView(project);
    }
    const updated = await this.prisma.studioProject.update({
      where: { id: project.id },
      data: { status: StudioProjectStatus.IN_REVIEW, submittedAt: new Date(), reviewNote: '' },
    });
    await this.recordVersion(userId, updated, 'SUBMIT', true);
    return this.toView(updated);
  }

  async unpublishProject(userId: string, id: string) {
    const project = await this.prisma.studioProject.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');
    if (!project.bookId) {
      throw new BadRequestException('Only a published book can be unpublished.');
    }
    if (project.unpublishedAt) return this.toView(project);
    await this.prisma.book.update({
      where: { id: project.bookId },
      data: { isPublished: false },
    });
    const updated = await this.prisma.studioProject.update({
      where: { id: project.id },
      data: { unpublishedAt: new Date() },
    });
    return this.toView(updated);
  }

  async listForReview() {
    const projects = await this.prisma.studioProject.findMany({
      where: { status: { in: [StudioProjectStatus.IN_REVIEW, StudioProjectStatus.PUBLISHED] } },
      orderBy: [{ submittedAt: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
      include: { user: { select: { id: true, email: true, profile: { select: { name: true } } } } },
    });
    return projects.map((project) => ({
      ...this.toView(project),
      author: {
        id: project.user.id,
        email: project.user.email,
        name: project.user.profile?.name?.trim() || project.user.email.split('@')[0],
      },
    }));
  }

  async approveProject(id: string, dto: ReviewStudioProjectDto) {
    const project = await this.prisma.studioProject.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    if (project.status === StudioProjectStatus.DRAFT) {
      throw new BadRequestException('This book is not waiting for review.');
    }
    const content = this.projectContent(project);
    const hasEbookUsd = dto.priceCents !== undefined;
    const hasEbookInr = dto.priceInrCents !== undefined;
    if (hasEbookUsd !== hasEbookInr) {
      throw new BadRequestException('Set the ebook price in both USD and INR.');
    }
    const ebookPrices = hasEbookUsd
      ? { usdCents: dto.priceCents as number, inrCents: dto.priceInrCents as number }
      : pricePair(project.priceCents, project.priceInrCents, project.currency);
    this.assertValidPrices('ebook', ebookPrices);
    const hasAudioUsd = dto.audiobookPriceCents !== undefined;
    const hasAudioInr = dto.audiobookPriceInrCents !== undefined;
    if (hasAudioUsd !== hasAudioInr) {
      throw new BadRequestException('Set the audiobook price in both USD and INR, or leave both blank.');
    }
    let audioPrices: { usdCents: number; inrCents: number } | null = null;
    if (hasAudioUsd) {
      audioPrices = { usdCents: dto.audiobookPriceCents as number, inrCents: dto.audiobookPriceInrCents as number };
      this.assertValidPrices('audiobook', audioPrices);
    } else if (project.audiobookPriceCents !== null || project.audiobookPriceInrCents !== null) {
      if (project.audiobookPriceCents === null || project.audiobookPriceInrCents === null) {
        throw new BadRequestException('Set audiobook prices in both USD and INR, or leave both blank.');
      }
      audioPrices = pricePair(project.audiobookPriceCents, project.audiobookPriceInrCents, project.currency);
      this.assertValidPrices('audiobook', audioPrices);
    }
    const existing = project.bookId
      ? await this.prisma.book.findUnique({ where: { id: project.bookId }, include: { files: true } })
      : null;
    if (content.isbn) {
      const duplicate = await this.prisma.book.findFirst({
        where: {
          isbn: content.isbn,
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
      title: content.title,
      author: content.author,
      subtitle: content.subtitle || undefined,
      body: project.body,
      description: content.description,
      genre: content.genre,
      isbn: content.isbn || undefined,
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
      title: content.title,
      author: content.author,
      genre: content.genre,
      subtitle: content.subtitle || null,
      description: content.description,
      tagline: content.tagline || null,
      isbn: content.isbn || null,
      publishedAt,
      priceCents: ebookPrices.usdCents,
      priceInrCents: ebookPrices.inrCents,
      audiobookPriceCents: audioPrices?.usdCents ?? null,
      audiobookPriceInrCents: audioPrices?.inrCents ?? null,
      currency: 'USD',
      isPublished: true,
    };
    let updated: StudioProject;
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
      updated = await this.prisma.studioProject.update({
        where: { id: project.id },
        data: {
          status: StudioProjectStatus.PUBLISHED,
          bookId,
          priceCents: ebookPrices.usdCents,
          priceInrCents: ebookPrices.inrCents,
          audiobookPriceCents: audioPrices?.usdCents ?? null,
          audiobookPriceInrCents: audioPrices?.inrCents ?? null,
          currency: 'USD',
          reviewedAt: new Date(),
          reviewNote: '',
          unpublishedAt: null,
        },
      });
    } catch (error) {
      await this.bookStorage.remove(stored.storageKey).catch(() => undefined);
      throw error;
    }
    await this.recordVersion(project.userId, updated, 'PUBLISH', true);
    return this.toView(updated);
  }

  async rejectProject(id: string, note?: string) {
    const project = await this.prisma.studioProject.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    if (project.status !== StudioProjectStatus.IN_REVIEW) {
      throw new BadRequestException('This book is not waiting for review.');
    }
    const updated = await this.prisma.studioProject.update({
      where: { id: project.id },
      data: {
        status: project.bookId ? StudioProjectStatus.PUBLISHED : StudioProjectStatus.DRAFT,
        reviewNote: note?.trim() ?? '',
        reviewedAt: new Date(),
      },
    });
    return this.toView(updated);
  }

  private projectContent(project: StudioProject) {
    const title = project.title.trim();
    const body = project.body.trim();
    if (!title || title === 'Untitled book') {
      throw new BadRequestException('Add a title before submitting this book.');
    }
    if (!body) {
      throw new BadRequestException('Write some text before submitting this book.');
    }
    const authors = cleanAuthors(project.authors);
    if (!authors.length) {
      throw new BadRequestException('Add the author name in Book details before submitting.');
    }
    const genre = project.genre.trim();
    if (!genre) {
      throw new BadRequestException('Add a genre in Book details before submitting.');
    }
    const description = project.description.trim();
    if (!description) {
      throw new BadRequestException('Add a description in Book details before submitting.');
    }
    return {
      title,
      author: authors.join(', '),
      genre,
      description,
      subtitle: project.subtitle.trim(),
      tagline: project.tagline.trim(),
      isbn: project.isbn.trim(),
    };
  }

  private assertValidPrices(label: string, prices: { usdCents: number; inrCents: number }) {
    if (!Number.isInteger(prices.usdCents) || prices.usdCents < 1) {
      throw new BadRequestException(`Set the ${label} price in USD to at least 0.01.`);
    }
    if (!Number.isInteger(prices.inrCents) || prices.inrCents < 1) {
      throw new BadRequestException(`Set the ${label} price in INR to at least 0.01.`);
    }
    if (prices.usdCents > 99999900 || prices.inrCents > 99999900) {
      throw new BadRequestException(`The ${label} price is too high.`);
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

  private async ensureProject(userId: string, id: string) {
    const project = await this.prisma.studioProject.findFirst({ where: { id, userId } });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  private versionSnapshot(project: StudioProject) {
    return {
      title: project.title,
      subtitle: project.subtitle,
      body: project.body,
      authors: project.authors,
      genre: project.genre,
      description: project.description,
      tagline: project.tagline,
      isbn: project.isbn,
      publishedAt: project.publishedAt,
      priceCents: project.priceCents,
      priceInrCents: project.priceInrCents,
      audiobookPriceCents: project.audiobookPriceCents,
      audiobookPriceInrCents: project.audiobookPriceInrCents,
      currency: project.currency,
      wordCount: countWords(project.body),
    };
  }

  private async recordVersion(
    userId: string,
    project: StudioProject,
    reason: VersionReason,
    forceNew = false,
  ) {
    const snapshot = this.versionSnapshot(project);
    const latest = await this.prisma.studioProjectVersion.findFirst({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && this.sameVersion(latest, snapshot) && (reason === 'AUTOSAVE' || latest.reason === reason)) return;
    if (
      !forceNew
      && reason === 'AUTOSAVE'
      && latest
      && latest.reason === 'AUTOSAVE'
      && Date.now() - latest.createdAt.getTime() < VERSION_SAVE_WINDOW_MS
    ) {
      await this.prisma.studioProjectVersion.update({
        where: { id: latest.id },
        data: snapshot,
      });
      return;
    }
    await this.prisma.studioProjectVersion.create({
      data: { projectId: project.id, userId, reason, ...snapshot },
    });
    const old = await this.prisma.studioProjectVersion.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
      skip: MAX_VERSIONS_PER_PROJECT,
      select: { id: true },
    });
    if (old.length) {
      await this.prisma.studioProjectVersion.deleteMany({
        where: { id: { in: old.map((version) => version.id) } },
      });
    }
  }

  private sameVersion(
    version: {
      title: string;
      subtitle: string;
      body: string;
      authors: string[];
      genre: string;
      description: string;
      tagline: string;
      isbn: string;
      publishedAt: Date | null;
      priceCents: number;
      priceInrCents: number;
      audiobookPriceCents: number | null;
      audiobookPriceInrCents: number | null;
      currency: string;
    },
    snapshot: ReturnType<StudioService['versionSnapshot']>,
  ) {
    return (
      version.title === snapshot.title
      && version.subtitle === snapshot.subtitle
      && version.body === snapshot.body
      && version.genre === snapshot.genre
      && version.description === snapshot.description
      && version.tagline === snapshot.tagline
      && version.isbn === snapshot.isbn
      && version.priceCents === snapshot.priceCents
      && version.priceInrCents === snapshot.priceInrCents
      && version.audiobookPriceCents === snapshot.audiobookPriceCents
      && version.audiobookPriceInrCents === snapshot.audiobookPriceInrCents
      && version.currency === snapshot.currency
      && version.authors.join('\n') === snapshot.authors.join('\n')
      && (version.publishedAt?.getTime() ?? null) === (snapshot.publishedAt?.getTime() ?? null)
    );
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
      unpublishedAt: project.unpublishedAt ?? null,
      reviewNote: project.reviewNote,
      submittedAt: project.submittedAt,
      reviewedAt: project.reviewedAt,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  }
}
