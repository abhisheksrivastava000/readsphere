import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StudioProject, StudioProjectStatus } from '@prisma/client';
import { Express } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SaveStudioProjectDto } from './dto/studio.dto';
import { buildEpub } from './epub';

function cleanAuthors(authors: string[] | undefined) {
  return (authors ?? []).map((author) => author.trim()).filter(Boolean);
}

function plainText(markdown: string) {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
      if (dto.genre !== undefined) data.genre = dto.genre.trim() || 'Fiction';
      if (dto.description !== undefined) data.description = dto.description.trim();
      const updated = await this.prisma.studioProject.update({ where: { id: existing.id }, data });
      return this.toView(updated);
    }
    const created = await this.prisma.studioProject.create({
      data: {
        userId,
        title: dto.title?.trim() || 'Untitled book',
        subtitle: dto.subtitle?.trim() ?? '',
        body: dto.body ?? '',
        authors: cleanAuthors(dto.authors),
        genre: dto.genre?.trim() || 'Fiction',
        description: dto.description?.trim() ?? '',
      },
    });
    return this.toView(created);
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
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, profile: { select: { name: true } } },
    });
    const author = cleanAuthors(project.authors).join(', ')
      || user?.profile?.name?.trim()
      || user?.email.split('@')[0]
      || 'Unknown author';
    const genre = project.genre.trim() || 'Fiction';
    const subtitle = project.subtitle.trim();
    const description = project.description.trim() || plainText(body).slice(0, 280) || 'A new book from ReadSphere.';
    const buffer = buildEpub({ title, author, subtitle: subtitle || undefined, body: project.body });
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
    try {
      const existing = project.bookId
        ? await this.prisma.book.findUnique({ where: { id: project.bookId }, include: { files: true } })
        : null;
      let bookId: string;
      if (existing) {
        await this.prisma.book.update({
          where: { id: existing.id },
          data: {
            title,
            author,
            genre,
            subtitle: subtitle || null,
            description,
            tagline: subtitle || null,
            publishedAt: existing.publishedAt ?? new Date(),
            priceCents: 0,
            files: { deleteMany: {}, create: fileData },
          },
        });
        bookId = existing.id;
        await Promise.all(existing.files.map((file) => this.bookStorage.remove(file.storageKey).catch(() => undefined)));
      } else {
        const created = await this.prisma.book.create({
          data: {
            title,
            author,
            genre,
            subtitle: subtitle || null,
            description,
            tagline: subtitle || null,
            priceCents: 0,
            currency: 'USD',
            publishedAt: new Date(),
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

  private toView(project: StudioProject) {
    return {
      id: project.id,
      title: project.title,
      subtitle: project.subtitle,
      body: project.body,
      authors: project.authors,
      genre: project.genre,
      description: project.description,
      status: project.status,
      bookId: project.bookId,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  }
}
