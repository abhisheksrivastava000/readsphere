import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { REPORT_REASONS } from '../chat/dto/chat.dto';
import { CreateContentReportDto, REPORT_TARGET_TYPES } from './dto/create-content-report.dto';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async createReport(viewerId: string, dto: CreateContentReportDto) {
    if (!REPORT_TARGET_TYPES.includes(dto.targetType)) {
      throw new BadRequestException('Choose a valid report target');
    }
    if (!REPORT_REASONS.includes(dto.reason)) {
      throw new BadRequestException('Choose a valid report reason');
    }
    const target = await this.resolveTarget(dto.targetType, dto.targetId);
    if (target.ownerId && target.ownerId === viewerId) {
      throw new BadRequestException('You cannot report your own content');
    }
    const existing = await this.prisma.userReport.findFirst({
      where: {
        reporterId: viewerId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        status: 'OPEN',
      },
      select: { id: true },
    });
    if (existing) throw new ConflictException('You have already reported this content');

    const report = await this.prisma.userReport.create({
      data: {
        reporterId: viewerId,
        reportedUserId: target.ownerId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        targetTitle: target.title,
        reason: dto.reason,
        detail: dto.detail?.trim() ?? '',
      },
      select: {
        id: true,
        status: true,
        targetType: true,
        targetId: true,
        targetTitle: true,
        reason: true,
        createdAt: true,
      },
    });
    return { ...report, message: 'Report sent to the moderators.' };
  }

  private async resolveTarget(targetType: string, targetId: string): Promise<{ ownerId: string | null; title: string }> {
    if (targetType === 'ARTICLE') {
      const article = await this.prisma.article.findUnique({
        where: { id: targetId },
        select: { authorId: true, title: true, status: true },
      });
      if (!article || article.status !== 'PUBLISHED') throw new NotFoundException('Article not found');
      return { ownerId: article.authorId, title: article.title.trim() || 'Untitled article' };
    }
    if (targetType === 'COMMENT') {
      const comment = await this.prisma.articleComment.findUnique({
        where: { id: targetId },
        select: { userId: true, body: true, article: { select: { status: true } } },
      });
      if (comment && comment.article.status === 'PUBLISHED') {
        return this.commentTarget(comment.userId, comment.body);
      }
      const bookComment = await this.prisma.bookComment.findUnique({
        where: { id: targetId },
        select: { userId: true, body: true },
      });
      if (bookComment) return this.commentTarget(bookComment.userId, bookComment.body);
      throw new NotFoundException('Comment not found');
    }
    if (targetType === 'BOOK') {
      const book = await this.prisma.book.findUnique({
        where: { id: targetId },
        select: { title: true },
      });
      if (!book) throw new NotFoundException('Book not found');
      return { ownerId: null, title: book.title };
    }
    if (targetType === 'WHITEBOARD') {
      const board = await this.prisma.whiteboard.findUnique({
        where: { id: targetId },
        select: { userId: true, title: true, shareToken: true },
      });
      if (!board || !board.shareToken) throw new NotFoundException('Shared whiteboard not found');
      return { ownerId: board.userId, title: board.title || 'Untitled board' };
    }
    throw new BadRequestException('Choose a valid report target');
  }

  private commentTarget(userId: string, body: string) {
    const excerpt = body.replace(/\s+/g, ' ').trim().slice(0, 80);
    return { ownerId: userId, title: excerpt ? `Comment: ${excerpt}` : 'Comment' };
  }
}
