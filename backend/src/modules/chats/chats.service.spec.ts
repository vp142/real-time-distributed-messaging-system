import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ChatsService } from './chats.service';
import { CreateChatType } from './dto/create-chat.dto';

describe('ChatsService', () => {
  let service: ChatsService;

  const prisma = {
    $transaction: jest.fn(),
    chat: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    chatMember: {
      findUnique: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        chat: prisma.chat,
        chatMember: prisma.chatMember,
      }),
    );
    service = new ChatsService(prisma as any);
  });

  describe('createChat', () => {
    it('returns an existing direct chat instead of creating a duplicate', async () => {
      prisma.chat.findFirst.mockResolvedValue({
        id: 'chat-1',
        type: 'DIRECT',
      });

      const result = await service.createChat('user-1', {
        type: CreateChatType.DIRECT,
        memberIds: ['user-2'],
      });

      expect(prisma.chat.create).not.toHaveBeenCalled();
      expect(result).toEqual({ id: 'chat-1', type: 'DIRECT' });
    });

    it('throws when creating a group without a name', async () => {
      await expect(
        service.createChat('user-1', {
          type: CreateChatType.GROUP,
          name: '   ',
          memberIds: ['user-2'],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('creates a group with the creator as owner', async () => {
      prisma.chat.create.mockResolvedValue({
        id: 'group-1',
        type: 'GROUP',
      });

      await service.createChat('user-1', {
        type: CreateChatType.GROUP,
        name: 'Team',
        memberIds: ['user-2', 'user-2', 'user-3'],
      });

      expect(prisma.chat.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Team',
            createdBy: 'user-1',
            members: {
              create: [
                { userId: 'user-1', role: 'OWNER' },
                { userId: 'user-2', role: 'MEMBER' },
                { userId: 'user-3', role: 'MEMBER' },
              ],
            },
          }),
        }),
      );
    });
  });

  describe('renameGroup', () => {
    it('throws when a non-owner attempts to rename a group', async () => {
      prisma.chat.findFirst.mockResolvedValue({
        id: 'group-1',
        type: 'GROUP',
        createdBy: 'user-2',
        members: [],
      });

      await expect(
        service.renameGroup('user-1', 'group-1', 'Renamed'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('addGroupMembers', () => {
    it('returns the chat without update when every member already exists', async () => {
      prisma.chat.findFirst.mockResolvedValue({
        id: 'group-1',
        type: 'GROUP',
        createdBy: 'user-1',
        members: [{ userId: 'user-2' }, { userId: 'user-3' }],
      });
      prisma.chat.findUniqueOrThrow.mockResolvedValue({ id: 'group-1' });

      const result = await service.addGroupMembers('user-1', 'group-1', [
        'user-2',
        'user-3',
      ]);

      expect(prisma.chat.update).not.toHaveBeenCalled();
      expect(prisma.chat.findUniqueOrThrow).toHaveBeenCalled();
      expect(result).toEqual({ id: 'group-1' });
    });
  });

  describe('removeGroupMember', () => {
    it('throws when removing yourself through removeGroupMember', async () => {
      prisma.chat.findFirst.mockResolvedValue({
        id: 'group-1',
        type: 'GROUP',
        createdBy: 'user-1',
        members: [{ userId: 'user-1' }],
      });

      await expect(
        service.removeGroupMember('user-1', 'group-1', 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws when the target member is not part of the group', async () => {
      prisma.chat.findFirst.mockResolvedValue({
        id: 'group-1',
        type: 'GROUP',
        createdBy: 'user-1',
        members: [{ userId: 'user-2' }],
      });

      await expect(
        service.removeGroupMember('user-1', 'group-1', 'user-3'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('leaveGroup', () => {
    it('transfers ownership when the current owner leaves', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        userId: 'user-1',
        chat: {
          id: 'group-1',
          type: 'GROUP',
          createdBy: 'user-1',
          members: [
            { userId: 'user-1' },
            { userId: 'user-2' },
            { userId: 'user-3' },
          ],
        },
      });

      const result = await service.leaveGroup('user-1', 'group-1');

      expect(prisma.chatMember.delete).toHaveBeenCalledWith({
        where: {
          chatId_userId: {
            chatId: 'group-1',
            userId: 'user-1',
          },
        },
      });
      expect(prisma.chat.update).toHaveBeenCalledWith({
        where: { id: 'group-1' },
        data: {
          createdBy: 'user-2',
        },
      });
      expect(prisma.chatMember.update).toHaveBeenCalledWith({
        where: {
          chatId_userId: {
            chatId: 'group-1',
            userId: 'user-2',
          },
        },
        data: {
          role: 'OWNER',
        },
      });
      expect(result).toEqual({
        status: 'left',
        chatId: 'group-1',
        deleted: false,
        nextOwnerId: 'user-2',
      });
    });

    it('deletes the group when the last member leaves', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        userId: 'user-1',
        chat: {
          id: 'group-1',
          type: 'GROUP',
          createdBy: 'user-1',
          members: [{ userId: 'user-1' }],
        },
      });

      const result = await service.leaveGroup('user-1', 'group-1');

      expect(prisma.chat.delete).toHaveBeenCalledWith({
        where: { id: 'group-1' },
      });
      expect(result).toEqual({
        status: 'left',
        chatId: 'group-1',
        deleted: true,
        nextOwnerId: null,
      });
    });
  });
});
