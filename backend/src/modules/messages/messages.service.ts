import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const DEFAULT_MESSAGES_PAGE_SIZE = 20;
const MAX_MESSAGES_PAGE_SIZE = 50;
const DEFAULT_SEARCH_PAGE_SIZE = 20;
const MAX_SEARCH_PAGE_SIZE = 50;
const DEFAULT_CONTEXT_WINDOW = 12;
const MAX_CONTEXT_WINDOW = 30;

const messageDetailsInclude = {
  sender: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
  deletedBy: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
  attachments: true,
  reactions: {
    orderBy: [{ emoji: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      emoji: true,
      userId: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  },
  receipts: {
    orderBy: {
      userId: 'asc',
    },
    select: {
      id: true,
      userId: true,
      deliveredAt: true,
      readAt: true,
    },
  },
  replyTo: {
    select: {
      id: true,
      chatId: true,
      senderId: true,
      content: true,
      createdAt: true,
      editedAt: true,
      deletedAt: true,
      attachments: {
        select: {
          id: true,
          fileName: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          url: true,
          createdAt: true,
        },
      },
      sender: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  },
} as const;

type MessageAttachmentInput = {
  fileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
};

type CreateMessageInput = {
  content?: string;
  clientMessageId: string;
  replyToId?: string;
  attachments?: MessageAttachmentInput[];
};

const hasPrismaErrorCode = (
  error: unknown,
  code: string,
): error is { code: string } =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === code;

@Injectable()
export class MessagesService {
  constructor(private readonly prisma: PrismaService) {}

  async createMessage(
    currentUserId: string,
    chatId: string,
    inputOrContent: CreateMessageInput | string,
    legacyClientMessageId?: string,
  ) {
    const input =
      typeof inputOrContent === 'string'
        ? {
            content: inputOrContent,
            clientMessageId: legacyClientMessageId ?? '',
          }
        : inputOrContent;

    const content = input.content?.trim() ?? '';
    const attachments = input.attachments ?? [];
    const clientMessageId = input.clientMessageId.trim();

    if (!clientMessageId) {
      throw new BadRequestException('clientMessageId is required');
    }

    if (!content && attachments.length === 0) {
      throw new BadRequestException(
        'Messages must include text or at least one attachment',
      );
    }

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

    const existingMessage = await this.findMessageByClientMessageId(clientMessageId);

    if (existingMessage) {
      return existingMessage;
    }

    if (input.replyToId) {
      const replyTarget = await this.prisma.message.findFirst({
        where: {
          id: input.replyToId,
          chatId,
        },
        select: {
          id: true,
        },
      });

      if (!replyTarget) {
        throw new NotFoundException('Reply target was not found in this chat');
      }
    }

    const chatMembers = await this.prisma.chatMember.findMany({
      where: {
        chatId,
      },
      select: {
        userId: true,
      },
    });

    const recipients = chatMembers.filter(
      (member) => member.userId !== currentUserId,
    );
    const now = new Date();

    try {
      return await this.prisma.$transaction(async (tx) => {
        const createdMessage = await tx.message.create({
          data: {
            chatId,
            senderId: currentUserId,
            content,
            status: 'SENT',
            clientMessageId,
            replyToId: input.replyToId,
            attachments: attachments.length
              ? {
                  create: attachments.map((attachment) => ({
                    fileName: attachment.fileName,
                    originalName: attachment.originalName,
                    mimeType: attachment.mimeType,
                    sizeBytes: attachment.sizeBytes,
                    url: attachment.url,
                  })),
                }
              : undefined,
            receipts: recipients.length
              ? {
                  create: recipients.map((recipient) => ({
                    userId: recipient.userId,
                    deliveredAt: now,
                  })),
                }
              : undefined,
          },
          include: messageDetailsInclude,
        });

        await tx.chat.update({
          where: { id: chatId },
          data: {
            updatedAt: now,
          },
        });

        return createdMessage;
      });
    } catch (error) {
      if (hasPrismaErrorCode(error, 'P2002')) {
        const duplicateMessage = await this.findMessageByClientMessageId(
          clientMessageId,
        );

        if (duplicateMessage) {
          return duplicateMessage;
        }
      }

      throw error;
    }
  }

  async getChatMessages(
    currentUserId: string,
    chatId: string,
    beforeMessageId?: string,
    limit = DEFAULT_MESSAGES_PAGE_SIZE,
  ) {
    await this.ensureChatMembership(currentUserId, chatId);

    const pageSize = this.clampLimit(
      limit,
      DEFAULT_MESSAGES_PAGE_SIZE,
      MAX_MESSAGES_PAGE_SIZE,
    );

    const cursorMessage = beforeMessageId
      ? await this.prisma.message.findFirst({
          where: {
            id: beforeMessageId,
            chatId,
          },
          select: {
            id: true,
            createdAt: true,
          },
        })
      : null;

    const messages = await this.prisma.message.findMany({
      where: {
        chatId,
        ...(cursorMessage
          ? {
              OR: [
                {
                  createdAt: {
                    lt: cursorMessage.createdAt,
                  },
                },
                {
                  createdAt: cursorMessage.createdAt,
                  id: {
                    lt: cursorMessage.id,
                  },
                },
              ],
            }
          : {}),
      },
      include: messageDetailsInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
    });

    const hasMore = messages.length > pageSize;
    const pageItems = hasMore ? messages.slice(0, pageSize) : messages;
    const items = [...pageItems].reverse();

    return {
      items,
      nextCursor: hasMore ? items[0]?.id ?? null : null,
    };
  }

  async getMessageContext(
    currentUserId: string,
    chatId: string,
    messageId: string,
    windowSize = DEFAULT_CONTEXT_WINDOW,
  ) {
    await this.ensureChatMembership(currentUserId, chatId);

    const focusMessage = await this.prisma.message.findFirst({
      where: {
        id: messageId,
        chatId,
      },
      include: messageDetailsInclude,
    });

    if (!focusMessage) {
      throw new NotFoundException('Message not found in this chat');
    }

    const surrounding = this.clampLimit(
      windowSize,
      DEFAULT_CONTEXT_WINDOW,
      MAX_CONTEXT_WINDOW,
    );

    const older = await this.prisma.message.findMany({
      where: {
        chatId,
        OR: [
          {
            createdAt: {
              lt: focusMessage.createdAt,
            },
          },
          {
            createdAt: focusMessage.createdAt,
            id: {
              lt: focusMessage.id,
            },
          },
        ],
      },
      include: messageDetailsInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: surrounding,
    });

    const newer = await this.prisma.message.findMany({
      where: {
        chatId,
        OR: [
          {
            createdAt: {
              gt: focusMessage.createdAt,
            },
          },
          {
            createdAt: focusMessage.createdAt,
            id: {
              gt: focusMessage.id,
            },
          },
        ],
      },
      include: messageDetailsInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: surrounding,
    });

    return {
      items: [...older.reverse(), focusMessage, ...newer],
      focusMessageId: messageId,
      hasOlderMessages: older.length === surrounding,
      hasNewerMessages: newer.length === surrounding,
    };
  }

  async searchChatMessages(
    currentUserId: string,
    chatId: string,
    query: string,
    limit = DEFAULT_SEARCH_PAGE_SIZE,
  ) {
    await this.ensureChatMembership(currentUserId, chatId);

    const normalizedQuery = query.trim();

    if (!normalizedQuery) {
      return {
        items: [],
      };
    }

    const pageSize = this.clampLimit(
      limit,
      DEFAULT_SEARCH_PAGE_SIZE,
      MAX_SEARCH_PAGE_SIZE,
    );

    const items = await this.prisma.message.findMany({
      where: {
        chatId,
        deletedAt: null,
        OR: [
          {
            content: {
              contains: normalizedQuery,
              mode: 'insensitive',
            },
          },
          {
            attachments: {
              some: {
                OR: [
                  {
                    originalName: {
                      contains: normalizedQuery,
                      mode: 'insensitive',
                    },
                  },
                  {
                    mimeType: {
                      contains: normalizedQuery,
                      mode: 'insensitive',
                    },
                  },
                ],
              },
            },
          },
        ],
      },
      include: messageDetailsInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: pageSize,
    });

    return {
      items,
    };
  }

  async updateMessage(currentUserId: string, messageId: string, content: string) {
    const existingMessage = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: {
        attachments: true,
        chat: {
          select: {
            id: true,
          },
        },
      },
    });

    if (!existingMessage) {
      throw new NotFoundException('Message not found');
    }

    if (existingMessage.senderId !== currentUserId) {
      throw new ForbiddenException('You can only edit your own messages');
    }

    if (existingMessage.deletedAt) {
      throw new BadRequestException('Deleted messages cannot be edited');
    }

    const trimmedContent = content.trim();

    if (!trimmedContent && existingMessage.attachments.length === 0) {
      throw new BadRequestException(
        'Messages must include text or at least one attachment',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updatedMessage = await tx.message.update({
        where: { id: messageId },
        data: {
          content: trimmedContent,
          editedAt: new Date(),
        },
        include: messageDetailsInclude,
      });

      await tx.chat.update({
        where: { id: existingMessage.chat.id },
        data: {
          updatedAt: new Date(),
        },
      });

      return updatedMessage;
    });
  }

  async deleteMessage(currentUserId: string, messageId: string) {
    const existingMessage = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: {
        chat: {
          select: {
            id: true,
          },
        },
      },
    });

    if (!existingMessage) {
      throw new NotFoundException('Message not found');
    }

    if (existingMessage.senderId !== currentUserId) {
      throw new ForbiddenException('You can only delete your own messages');
    }

    if (existingMessage.deletedAt) {
      return this.prisma.message.findUniqueOrThrow({
        where: { id: messageId },
        include: messageDetailsInclude,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const deletedMessage = await tx.message.update({
        where: { id: messageId },
        data: {
          content: '',
          deletedAt: new Date(),
          deletedById: currentUserId,
        },
        include: messageDetailsInclude,
      });

      await tx.chat.update({
        where: { id: existingMessage.chat.id },
        data: {
          updatedAt: new Date(),
        },
      });

      return deletedMessage;
    });
  }

  async toggleMessageReaction(
    currentUserId: string,
    messageId: string,
    emoji: string,
  ) {
    const normalizedEmoji = emoji.trim();

    if (!normalizedEmoji) {
      throw new BadRequestException('Reaction emoji is required');
    }

    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        chatId: true,
      },
    });

    if (!message) {
      throw new NotFoundException('Message not found');
    }

    await this.ensureChatMembership(currentUserId, message.chatId);

    const existingReaction = await this.prisma.messageReaction.findUnique({
      where: {
        messageId_userId_emoji: {
          messageId,
          userId: currentUserId,
          emoji: normalizedEmoji,
        },
      },
      select: {
        id: true,
      },
    });

    if (existingReaction) {
      await this.prisma.messageReaction.delete({
        where: {
          id: existingReaction.id,
        },
      });
    } else {
      await this.prisma.messageReaction.create({
        data: {
          messageId,
          userId: currentUserId,
          emoji: normalizedEmoji,
        },
      });
    }

    return this.prisma.message.findUniqueOrThrow({
      where: { id: messageId },
      include: messageDetailsInclude,
    });
  }

  async markChatMessagesAsRead(currentUserId: string, chatId: string) {
    await this.ensureChatMembership(currentUserId, chatId);

    const unreadReceipts = await this.prisma.messageReceipt.findMany({
      where: {
        userId: currentUserId,
        readAt: null,
        message: {
          chatId,
          senderId: {
            not: currentUserId,
          },
        },
      },
      select: {
        id: true,
        messageId: true,
      },
    });

    if (unreadReceipts.length === 0) {
      return {
        status: 'ok',
        chatId,
        readByUserId: currentUserId,
        messageIds: [],
        readAt: null,
      };
    }

    const readAt = new Date();

    await this.prisma.messageReceipt.updateMany({
      where: {
        id: {
          in: unreadReceipts.map((receipt) => receipt.id),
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
      messageIds: unreadReceipts.map((receipt) => receipt.messageId),
      readAt: readAt.toISOString(),
    };
  }

  private async ensureChatMembership(currentUserId: string, chatId: string) {
    const membership = await this.prisma.chatMember.findUnique({
      where: {
        chatId_userId: {
          chatId,
          userId: currentUserId,
        },
      },
      include: {
        chat: {
          select: {
            id: true,
          },
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('You are not a member of this chat');
    }

    return membership.chat;
  }

  private findMessageByClientMessageId(clientMessageId: string) {
    return this.prisma.message.findUnique({
      where: {
        clientMessageId,
      },
      include: messageDetailsInclude,
    });
  }

  private clampLimit(value: number | undefined, fallback: number, max: number) {
    return Math.min(Math.max(Math.trunc(value ?? fallback) || fallback, 1), max);
  }
}
