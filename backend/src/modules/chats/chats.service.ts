import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateChatDto, CreateChatType } from './dto/create-chat.dto';

const buildChatInclude = (currentUserId: string) => ({
  members: {
    orderBy: [{ role: 'asc' as const }, { joinedAt: 'asc' as const }],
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
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    take: 1,
    include: {
      attachments: true,
    },
  },
  _count: {
    select: {
      messages: {
        where: {
          senderId: {
            not: currentUserId,
          },
          deletedAt: null,
          receipts: {
            some: {
              userId: currentUserId,
              readAt: null,
            },
          },
        },
      },
    },
  },
});

type GroupChatRecord = Awaited<ReturnType<ChatsService['getGroupChatForManagement']>>;

@Injectable()
export class ChatsService {
  constructor(private readonly prisma: PrismaService) {}

  async createChat(currentUserId: string, dto: CreateChatDto) {
    const memberIds = Array.from(new Set([currentUserId, ...dto.memberIds]));

    if (dto.type === CreateChatType.DIRECT) {
      if (memberIds.length !== 2) {
        throw new BadRequestException(
          'Direct chat must have exactly 2 unique members',
        );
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
        include: buildChatInclude(currentUserId),
      });

      if (existingChat) {
        return existingChat;
      }
    }

    if (dto.type === CreateChatType.GROUP && !dto.name?.trim()) {
      throw new BadRequestException('Group chats require a name');
    }

    return this.prisma.chat.create({
      data: {
        name: dto.type === CreateChatType.GROUP ? dto.name?.trim() : null,
        type: dto.type,
        createdBy: currentUserId,
        members: {
          create: memberIds.map((userId) => ({
            userId,
            role: userId === currentUserId ? 'OWNER' : 'MEMBER',
          })),
        },
      },
      include: buildChatInclude(currentUserId),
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
    return this.prisma.chat.findMany({
      where: {
        members: {
          some: {
            userId: currentUserId,
          },
        },
      },
      include: buildChatInclude(currentUserId),
      orderBy: {
        updatedAt: 'desc',
      },
    });
  }

  async renameGroup(currentUserId: string, chatId: string, name: string) {
    const chat = await this.getGroupChatForManagement(currentUserId, chatId);
    this.ensureChatOwner(currentUserId, chat);

    return this.prisma.chat.update({
      where: { id: chatId },
      data: {
        name: name.trim(),
      },
      include: buildChatInclude(currentUserId),
    });
  }

  async addGroupMembers(
    currentUserId: string,
    chatId: string,
    memberIds: string[],
  ) {
    const chat = await this.getGroupChatForManagement(currentUserId, chatId);
    this.ensureChatOwner(currentUserId, chat);

    const existingUserIds = new Set(chat.members.map((member) => member.userId));
    const uniqueNewMembers = Array.from(
      new Set(memberIds.filter((memberId) => !existingUserIds.has(memberId))),
    );

    if (uniqueNewMembers.length === 0) {
      return this.prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
        include: buildChatInclude(currentUserId),
      });
    }

    await this.prisma.chat.update({
      where: { id: chatId },
      data: {
        members: {
          create: uniqueNewMembers.map((userId) => ({
            userId,
            role: 'MEMBER',
          })),
        },
      },
    });

    return this.prisma.chat.findUniqueOrThrow({
      where: { id: chatId },
      include: buildChatInclude(currentUserId),
    });
  }

  async removeGroupMember(
    currentUserId: string,
    chatId: string,
    memberUserId: string,
  ) {
    const chat = await this.getGroupChatForManagement(currentUserId, chatId);
    this.ensureChatOwner(currentUserId, chat);

    if (memberUserId === currentUserId) {
      throw new BadRequestException('Use the leave action to remove yourself');
    }

    const existingMember = chat.members.find(
      (member) => member.userId === memberUserId,
    );

    if (!existingMember) {
      throw new NotFoundException('Member not found in this chat');
    }

    await this.prisma.chatMember.delete({
      where: {
        chatId_userId: {
          chatId,
          userId: memberUserId,
        },
      },
    });

    return this.prisma.chat.findUniqueOrThrow({
      where: { id: chatId },
      include: buildChatInclude(currentUserId),
    });
  }

  async leaveGroup(currentUserId: string, chatId: string) {
    const membership = await this.prisma.chatMember.findUnique({
      where: {
        chatId_userId: {
          chatId,
          userId: currentUserId,
        },
      },
      include: {
        chat: {
          include: {
            members: {
              orderBy: {
                joinedAt: 'asc',
              },
            },
          },
        },
      },
    });

    if (!membership || membership.chat.type !== CreateChatType.GROUP) {
      throw new NotFoundException('Group chat not found');
    }

    const remainingMembers = membership.chat.members.filter(
      (member) => member.userId !== currentUserId,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.chatMember.delete({
        where: {
          chatId_userId: {
            chatId,
            userId: currentUserId,
          },
        },
      });

      if (remainingMembers.length === 0) {
        await tx.chat.delete({
          where: { id: chatId },
        });
        return;
      }

      if (membership.chat.createdBy === currentUserId) {
        const nextOwner = remainingMembers[0];

        await tx.chat.update({
          where: { id: chatId },
          data: {
            createdBy: nextOwner.userId,
          },
        });

        await tx.chatMember.update({
          where: {
            chatId_userId: {
              chatId,
              userId: nextOwner.userId,
            },
          },
          data: {
            role: 'OWNER',
          },
        });
      }
    });

    return {
      status: 'left',
      chatId,
      deleted: remainingMembers.length === 0,
      nextOwnerId:
        membership.chat.createdBy === currentUserId && remainingMembers[0]
          ? remainingMembers[0].userId
          : null,
    };
  }

  private async getGroupChatForManagement(currentUserId: string, chatId: string) {
    const chat = await this.prisma.chat.findFirst({
      where: {
        id: chatId,
        type: CreateChatType.GROUP,
        members: {
          some: {
            userId: currentUserId,
          },
        },
      },
      include: {
        members: {
          orderBy: {
            joinedAt: 'asc',
          },
        },
      },
    });

    if (!chat) {
      throw new NotFoundException('Group chat not found');
    }

    return chat;
  }

  private ensureChatOwner(currentUserId: string, chat: GroupChatRecord) {
    if (chat.createdBy !== currentUserId) {
      throw new ForbiddenException('Only the group owner can manage this chat');
    }
  }
}
