import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateChatDto, CreateChatType } from './dto/create-chat.dto';

@Injectable()
export class ChatsService {
  constructor(private readonly prisma: PrismaService) {}

  createChat(currentUserId: string, dto: CreateChatDto) {
    const memberIds = Array.from(new Set([currentUserId, ...dto.memberIds]));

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
