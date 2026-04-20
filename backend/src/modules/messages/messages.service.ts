import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class MessagesService {
  constructor(private readonly prisma: PrismaService) {}

  async createMessage(
    currentUserId: string,
    chatId: string,
    content: string,
    clientMessageId?: string,
  ) {
    // Message writes are membership-scoped so websocket clients cannot post to
    // arbitrary chat IDs even if they tamper with the payload on the client.
    const membership = await this.prisma.chatMember.findUnique({
      where: {
        chatId_userId: {
          chatId,
          userId: currentUserId,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('You are not a member of this chat');
    }

    if (clientMessageId) {
      // Client-generated IDs make retries idempotent across websocket/Kafka hops.
      const existingMessage = await this.prisma.message.findUnique({
        where: {
          clientMessageId,
        },
        include: {
          sender: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      if (existingMessage) {
        return existingMessage;
      }
    }

    return this.prisma.message.create({
      data: {
        chatId,
        senderId: currentUserId,
        content,
        status: 'SENT',
        clientMessageId,
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  async getChatMessages(currentUserId: string, chatId: string) {
    const membership = await this.prisma.chatMember.findUnique({
      where: {
        chatId_userId: {
          chatId,
          userId: currentUserId,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('You are not a member of this chat');
    }

    const chat = await this.prisma.chat.findUnique({
      where: { id: chatId },
    });

    if (!chat) {
      throw new NotFoundException('Chat not found');
    }

    return this.prisma.message.findMany({
      where: { chatId },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  async markChatMessagesAsRead(currentUserId: string, chatId: string) {
    const membership = await this.prisma.chatMember.findUnique({
      where: {
        chatId_userId: {
          chatId,
          userId: currentUserId,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('You are not a member of this chat');
    }

    // Only messages from other senders contribute to unread counts and read receipts.
    const unreadMessages = await this.prisma.message.findMany({
      where: {
        chatId,
        senderId: {
          not: currentUserId,
        },
        readAt: null,
      },
      select: {
        id: true,
        senderId: true,
      },
    });

    if (unreadMessages.length === 0) {
      return {
        status: 'ok',
        chatId,
        readByUserId: currentUserId,
        messageIds: [],
        readAt: null,
      };
    }

    const readAt = new Date();

    await this.prisma.message.updateMany({
      where: {
        id: {
          in: unreadMessages.map((msg) => msg.id),
        },
      },
      data: {
        readAt,
      },
    });

    return {
      status: 'ok',
      chatId,
      readByUserId: currentUserId,
      messageIds: unreadMessages.map((msg) => msg.id),
      readAt: readAt.toISOString(),
    };
  }
}
