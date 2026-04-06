import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateChatDto, CreateChatType } from './dto/create-chat.dto';

@Injectable()
export class ChatsService {
  constructor(private readonly prisma: PrismaService) {}

  async createChat(currentUserId: string, dto: CreateChatDto) {
    const memberIds = Array.from(new Set([currentUserId, ...dto.memberIds]));

    if (dto.type === CreateChatType.DIRECT) {
      if (memberIds.length !== 2) {
        throw new Error('Direct chat must have exactly 2 unique members');
      }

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

  getUserChats(currentUserId: string) {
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
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });
  }
}
