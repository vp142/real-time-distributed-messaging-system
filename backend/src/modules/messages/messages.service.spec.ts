import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { MessagesService } from './messages.service';

describe('MessagesService', () => {
  let service: MessagesService;

  const prisma = {
    chatMember: {
      findUnique: jest.fn(),
    },
    chat: {
      findUnique: jest.fn(),
    },
    message: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new MessagesService(prisma as any);
  });

  describe('createMessage', () => {
    it('creates a message when the user is a chat member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({ chatId: 'chat-1', userId: 'user-1' });
      prisma.message.findUnique.mockResolvedValue(null);
      prisma.message.create.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
        senderId: 'user-1',
        content: 'hello',
        status: 'SENT',
        clientMessageId: 'client-1',
        sender: {
          id: 'user-1',
          name: 'User 1',
          email: 'user1@example.com',
        },
      });

      const result = await service.createMessage(
        'user-1',
        'chat-1',
        'hello',
        'client-1',
      );

      expect(prisma.chatMember.findUnique).toHaveBeenCalledWith({
        where: {
          chatId_userId: {
            chatId: 'chat-1',
            userId: 'user-1',
          },
        },
      });

      expect(prisma.message.create).toHaveBeenCalledWith({
        data: {
          chatId: 'chat-1',
          senderId: 'user-1',
          content: 'hello',
          status: 'SENT',
          clientMessageId: 'client-1',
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

      expect(result.id).toBe('msg-1');
    });

    it('throws ForbiddenException when user is not a chat member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue(null);

      await expect(
        service.createMessage('user-1', 'chat-1', 'hello', 'client-1'),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.message.create).not.toHaveBeenCalled();
    });

    it('returns existing message when clientMessageId already exists', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({ chatId: 'chat-1', userId: 'user-1' });
      prisma.message.findUnique.mockResolvedValue({
        id: 'existing-msg',
        chatId: 'chat-1',
        senderId: 'user-1',
        content: 'hello',
        sender: {
          id: 'user-1',
          name: 'User 1',
          email: 'user1@example.com',
        },
      });

      const result = await service.createMessage(
        'user-1',
        'chat-1',
        'hello',
        'client-1',
      );

      expect(prisma.message.create).not.toHaveBeenCalled();
      expect(result.id).toBe('existing-msg');
    });
  });

  describe('getChatMessages', () => {
    it('returns chat messages when user is a member and chat exists', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({ chatId: 'chat-1', userId: 'user-1' });
      prisma.chat.findUnique.mockResolvedValue({ id: 'chat-1' });
      prisma.message.findMany.mockResolvedValue([
        {
          id: 'msg-1',
          chatId: 'chat-1',
          senderId: 'user-2',
          content: 'hello',
          createdAt: new Date().toISOString(),
        },
      ]);

      const result = await service.getChatMessages('user-1', 'chat-1');

      expect(prisma.message.findMany).toHaveBeenCalledWith({
        where: { chatId: 'chat-1' },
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

      expect(result).toHaveLength(1);
    });

    it('throws ForbiddenException when user is not a member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue(null);

      await expect(service.getChatMessages('user-1', 'chat-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws NotFoundException when chat does not exist', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({ chatId: 'chat-1', userId: 'user-1' });
      prisma.chat.findUnique.mockResolvedValue(null);

      await expect(service.getChatMessages('user-1', 'chat-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('markChatMessagesAsRead', () => {
    it('marks unread messages from other users as read and returns receipt payload', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({ chatId: 'chat-1', userId: 'user-1' });
      prisma.message.findMany.mockResolvedValue([
        { id: 'msg-1', senderId: 'user-2' },
        { id: 'msg-2', senderId: 'user-2' },
      ]);
      prisma.message.updateMany.mockResolvedValue({ count: 2 });

      const result = await service.markChatMessagesAsRead('user-1', 'chat-1');

      expect(prisma.message.findMany).toHaveBeenCalledWith({
        where: {
          chatId: 'chat-1',
          senderId: {
            not: 'user-1',
          },
          readAt: null,
        },
        select: {
          id: true,
          senderId: true,
        },
      });

      expect(prisma.message.updateMany).toHaveBeenCalledWith({
        where: {
          id: {
            in: ['msg-1', 'msg-2'],
          },
        },
        data: {
          readAt: expect.any(Date),
        },
      });

      expect(result.status).toBe('ok');
      expect(result.chatId).toBe('chat-1');
      expect(result.readByUserId).toBe('user-1');
      expect(result.messageIds).toEqual(['msg-1', 'msg-2']);
      expect(result.readAt).toEqual(expect.any(String));
    });

    it('returns empty receipt payload when there are no unread messages', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({ chatId: 'chat-1', userId: 'user-1' });
      prisma.message.findMany.mockResolvedValue([]);

      const result = await service.markChatMessagesAsRead('user-1', 'chat-1');

      expect(prisma.message.updateMany).not.toHaveBeenCalled();
      expect(result).toEqual({
        status: 'ok',
        chatId: 'chat-1',
        readByUserId: 'user-1',
        messageIds: [],
        readAt: null,
      });
    });

    it('throws ForbiddenException when user is not a member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue(null);

      await expect(
        service.markChatMessagesAsRead('user-1', 'chat-1'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
