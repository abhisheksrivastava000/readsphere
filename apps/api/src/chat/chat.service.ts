import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReportDto, REPORT_REASONS, SendMessageDto } from './dto/chat.dto';

const userSelect = {
  id: true,
  email: true,
  profile: { select: { name: true } },
} as const;

function displayName(user: { email: string; profile: { name: string | null } | null }) {
  return user.profile?.name?.trim() || user.email.split('@')[0];
}

@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  private async blockFlags(viewerId: string, otherId: string) {
    const blocks = await this.prisma.userBlock.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: otherId },
          { blockerId: otherId, blockedId: viewerId },
        ],
      },
      select: { blockerId: true },
    });
    return {
      blockedByMe: blocks.some((block) => block.blockerId === viewerId),
      blockedMe: blocks.some((block) => block.blockerId === otherId),
    };
  }

  async listConversations(viewerId: string) {
    const [messages, blocks] = await Promise.all([
      this.prisma.directMessage.findMany({
        where: { OR: [{ senderId: viewerId }, { recipientId: viewerId }] },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.userBlock.findMany({
        where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
        select: { blockerId: true, blockedId: true },
      }),
    ]);
    const blockedByMe = new Set(blocks.filter((block) => block.blockerId === viewerId).map((block) => block.blockedId));
    const blockedMe = new Set(blocks.filter((block) => block.blockedId === viewerId).map((block) => block.blockerId));
    const byUser = new Map<string, { last: (typeof messages)[number]; unread: number }>();
    for (const message of messages) {
      const otherId = message.senderId === viewerId ? message.recipientId : message.senderId;
      const unread = message.recipientId === viewerId && !message.readAt;
      const entry = byUser.get(otherId);
      if (!entry) {
        byUser.set(otherId, { last: message, unread: unread ? 1 : 0 });
      } else if (unread) {
        entry.unread += 1;
      }
    }
    const ids = [...byUser.keys()];
    if (!ids.length) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: {
        ...userSelect,
        followers: { where: { followerId: viewerId }, select: { id: true }, take: 1 },
      },
    });
    const userMap = new Map(users.map((user) => [user.id, user]));
    return ids
      .map((id) => {
        const user = userMap.get(id);
        const entry = byUser.get(id)!;
        if (!user) return null;
        return {
          id,
          name: displayName(user),
          following: user.followers.length > 0,
          blockedByMe: blockedByMe.has(id),
          blockedMe: blockedMe.has(id),
          unreadCount: entry.unread,
          lastMessage: {
            body: entry.last.body,
            createdAt: entry.last.createdAt,
            mine: entry.last.senderId === viewerId,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((left, right) => right.lastMessage.createdAt.getTime() - left.lastMessage.createdAt.getTime());
  }

  async listMessages(viewerId: string, otherId: string) {
    const other = await this.prisma.user.findUnique({ where: { id: otherId }, select: userSelect });
    if (!other) throw new NotFoundException('User not found');
    await this.prisma.directMessage.updateMany({
      where: { senderId: otherId, recipientId: viewerId, readAt: null },
      data: { readAt: new Date() },
    });
    const [messages, flags] = await Promise.all([
      this.prisma.directMessage.findMany({
        where: {
          OR: [
            { senderId: viewerId, recipientId: otherId },
            { senderId: otherId, recipientId: viewerId },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: 300,
      }),
      this.blockFlags(viewerId, otherId),
    ]);
    return {
      user: { id: other.id, name: displayName(other) },
      ...flags,
      messages: messages.map((message) => ({
        id: message.id,
        body: message.body,
        createdAt: message.createdAt,
        mine: message.senderId === viewerId,
      })),
    };
  }

  async sendMessage(viewerId: string, dto: SendMessageDto) {
    if (dto.recipientId === viewerId) {
      throw new BadRequestException('You cannot message yourself');
    }
    const recipient = await this.prisma.user.findUnique({
      where: { id: dto.recipientId },
      select: { id: true, isBlocked: true },
    });
    if (!recipient || recipient.isBlocked) {
      throw new NotFoundException('User not found');
    }
    const block = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: dto.recipientId },
          { blockerId: dto.recipientId, blockedId: viewerId },
        ],
      },
      select: { blockerId: true },
    });
    if (block) {
      throw new ForbiddenException(
        block.blockerId === viewerId
          ? 'Unblock this reader before sending a message.'
          : 'You cannot send messages to this reader.',
      );
    }
    const body = dto.body.trim();
    if (!body) throw new BadRequestException('Write a message first');
    const message = await this.prisma.directMessage.create({
      data: { senderId: viewerId, recipientId: dto.recipientId, body },
    });
    return {
      id: message.id,
      body: message.body,
      createdAt: message.createdAt,
      mine: true,
    };
  }

  async blockUser(viewerId: string, otherId: string) {
    if (otherId === viewerId) {
      throw new BadRequestException('You cannot block yourself');
    }
    const other = await this.prisma.user.findUnique({ where: { id: otherId }, select: { id: true } });
    if (!other) throw new NotFoundException('User not found');
    await this.prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId: viewerId, blockedId: otherId } },
      create: { blockerId: viewerId, blockedId: otherId },
      update: {},
    });
    return { blocked: true, userId: otherId };
  }

  async unblockUser(viewerId: string, otherId: string) {
    await this.prisma.userBlock.deleteMany({
      where: { blockerId: viewerId, blockedId: otherId },
    });
    return { blocked: false, userId: otherId };
  }

  async createReport(viewerId: string, dto: CreateReportDto) {
    if (dto.reportedUserId === viewerId) {
      throw new BadRequestException('You cannot report yourself');
    }
    if (!REPORT_REASONS.includes(dto.reason)) {
      throw new BadRequestException('Choose a valid report reason');
    }
    const reported = await this.prisma.user.findUnique({
      where: { id: dto.reportedUserId },
      select: { id: true },
    });
    if (!reported) throw new NotFoundException('User not found');
    if (dto.messageId) {
      const message = await this.prisma.directMessage.findUnique({
        where: { id: dto.messageId },
        select: { senderId: true, recipientId: true },
      });
      const fromThisReader = message
        && message.senderId === dto.reportedUserId
        && message.recipientId === viewerId;
      if (!fromThisReader) {
        throw new BadRequestException('That message is not part of this conversation');
      }
    }
    const report = await this.prisma.userReport.create({
      data: {
        reporterId: viewerId,
        reportedUserId: dto.reportedUserId,
        messageId: dto.messageId || null,
        reason: dto.reason,
        detail: dto.detail?.trim() ?? '',
      },
      select: { id: true, status: true, reason: true, createdAt: true },
    });
    return { ...report, message: 'Report sent to the moderators.' };
  }
}
