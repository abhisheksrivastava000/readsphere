import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SendMessageDto } from './dto/chat.dto';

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

  async listConversations(viewerId: string) {
    const messages = await this.prisma.directMessage.findMany({
      where: { OR: [{ senderId: viewerId }, { recipientId: viewerId }] },
      orderBy: { createdAt: 'desc' },
    });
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
    const messages = await this.prisma.directMessage.findMany({
      where: {
        OR: [
          { senderId: viewerId, recipientId: otherId },
          { senderId: otherId, recipientId: viewerId },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: 300,
    });
    return {
      user: { id: other.id, name: displayName(other) },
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
}
