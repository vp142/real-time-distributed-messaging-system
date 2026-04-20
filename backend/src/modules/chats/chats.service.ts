import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateChatDto, CreateChatType } from './dto/create-chat.dto';

@Injectable()
export class ChatsService {
  constructor(private readonly prisma: PrismaService) {}

  async createChat(currentUserId: string, dto: CreateChatDto) {
    // Normalize members up front so the creator is always included and duplicate
    // IDs from the client do not create duplicate membership rows.
    const memberIds = Array.from(new Set([currentUserId, ...dto.memberIds]));

    if (dto.type === CreateChatType.DIRECT) {
      if (memberIds.length !== 2) {
        throw new Error('Direct chat must have exactly 2 unique members');
      }

      // Reuse the same direct thread for the same two users instead of creating
      // multiple one-to-one chats that would fragment history.
      const existingChat = await this.prisma.chat.findFirst({
        where: {
          type: CreateChatType.DIRECT,
          AND: [
            {
              members: {
                some: { userId: memberIds[0] },
              },
            },
            {
              members: {
                some: { userId: memberIds[1] },
              },
            },
            {
              members: {
                every: {
                  userId: { in: memberIds },
                },
              },
            },
          ],
        },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
          messages: {
            orderBy: {
              createdAt: 'desc',
            },
            take: 1,
          },
        },
      });

      if (existingChat) {
        return existingChat;
      }
    }

    return this.prisma.chat.create({
      data: {
        name: dto.type === CreateChatType.GROUP ? dto.name : null,
        type: dto.type,
        createdBy: currentUserId,
        members: {
          create: memberIds.map((userId) => ({
            userId,
          })),
        },
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        messages: {
          orderBy: {
            createdAt: 'desc',
          },
          take: 1,
        },
      },
    });
  }

  async isUserMemberOfChat(userId: string, chatId: string) {
    const membership = await this.prisma.chatMember.findUnique({
      where: {
        chatId_userId: {
          chatId,
          userId,
        },
      },
    });

    return !!membership;
  }

  getUserChats(currentUserId: string) {
    // The sidebar needs both the latest message preview and a user-specific
    // unread count, so this query assembles both in one read.
    return this.prisma.chat.findMany({
      where: {
        members: {
          some: {
            userId: currentUserId,
          },
        },
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        messages: {
          orderBy: {
            createdAt: 'desc',
          },
          take: 1,
        },
        _count: {
          select: {
            messages: {
              where: {
                senderId: {
                  not: currentUserId,
                },
                readAt: null,
              },
            },
          },
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });
  }
}
