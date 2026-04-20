import { ForbiddenException } from '@nestjs/common';
import { MessagesService } from './messages.service';

describe('MessagesService', () => {
  let service: MessagesService;

  const prisma = {
    $transaction: jest.fn(),
    chatMember: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    chat: {
      update: jest.fn(),
    },
    message: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    messageReceipt: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    messageReaction: {
      findUnique: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        message: prisma.message,
        chat: prisma.chat,
        messageReaction: prisma.messageReaction,
      }),
    );
    service = new MessagesService(prisma as any);
  });

  describe('createMessage', () => {
    it('creates a message with receipts when the user is a chat member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chatId: 'chat-1',
        userId: 'user-1',
      });
      prisma.message.findUnique.mockResolvedValue(null);
      prisma.chatMember.findMany.mockResolvedValue([
        { userId: 'user-1' },
        { userId: 'user-2' },
      ]);
      prisma.message.create.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
        senderId: 'user-1',
        content: 'hello',
        clientMessageId: 'client-1',
      });

      const result = await service.createMessage('user-1', 'chat-1', {
        content: 'hello',
        clientMessageId: 'client-1',
      });

      expect(prisma.chatMember.findUnique).toHaveBeenCalledWith({
        where: {
          chatId_userId: {
            chatId: 'chat-1',
            userId: 'user-1',
          },
        },
      });
      expect(prisma.message.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            chatId: 'chat-1',
            senderId: 'user-1',
            content: 'hello',
            status: 'SENT',
            clientMessageId: 'client-1',
            receipts: {
              create: [{ userId: 'user-2', deliveredAt: expect.any(Date) }],
            },
          }),
        }),
      );
      expect(prisma.chat.update).toHaveBeenCalledWith({
        where: { id: 'chat-1' },
        data: { updatedAt: expect.any(Date) },
      });
      expect(result.id).toBe('msg-1');
    });

    it('throws ForbiddenException when user is not a chat member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue(null);

      await expect(
        service.createMessage('user-1', 'chat-1', {
          content: 'hello',
          clientMessageId: 'client-1',
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.message.create).not.toHaveBeenCalled();
    });

    it('returns the existing message when clientMessageId already exists', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chatId: 'chat-1',
        userId: 'user-1',
      });
      prisma.message.findUnique.mockResolvedValue({
        id: 'existing-msg',
        chatId: 'chat-1',
        senderId: 'user-1',
        content: 'hello',
      });

      const result = await service.createMessage('user-1', 'chat-1', {
        content: 'hello',
        clientMessageId: 'client-1',
      });

      expect(prisma.message.create).not.toHaveBeenCalled();
      expect(result.id).toBe('existing-msg');
    });
  });

  describe('getChatMessages', () => {
    it('returns paginated messages for a chat member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.message.findMany.mockResolvedValue([
        {
          id: 'msg-2',
          chatId: 'chat-1',
          senderId: 'user-2',
          content: 'second',
          createdAt: new Date('2026-04-20T10:01:00.000Z'),
        },
        {
          id: 'msg-1',
          chatId: 'chat-1',
          senderId: 'user-2',
          content: 'first',
          createdAt: new Date('2026-04-20T10:00:00.000Z'),
        },
      ]);

      const result = await service.getChatMessages('user-1', 'chat-1');

      expect(prisma.message.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { chatId: 'chat-1' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 21,
        }),
      );
      expect(result).toEqual({
        items: [
          expect.objectContaining({ id: 'msg-1' }),
          expect.objectContaining({ id: 'msg-2' }),
        ],
        nextCursor: null,
      });
    });

    it('throws ForbiddenException when user is not a member', async () => {
      prisma.chatMember.findUnique.mockResolvedValue(null);

      await expect(service.getChatMessages('user-1', 'chat-1')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('markChatMessagesAsRead', () => {
    it('marks unread message receipts as read and returns the receipt payload', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.messageReceipt.findMany.mockResolvedValue([
        { id: 'receipt-1', messageId: 'msg-1' },
        { id: 'receipt-2', messageId: 'msg-2' },
      ]);
      prisma.messageReceipt.updateMany.mockResolvedValue({ count: 2 });

      const result = await service.markChatMessagesAsRead('user-1', 'chat-1');

      expect(prisma.messageReceipt.findMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          readAt: null,
          message: {
            chatId: 'chat-1',
            senderId: {
              not: 'user-1',
            },
          },
        },
        select: {
          id: true,
          messageId: true,
        },
      });
      expect(prisma.messageReceipt.updateMany).toHaveBeenCalledWith({
        where: {
          id: {
            in: ['receipt-1', 'receipt-2'],
          },
        },
        data: {
          readAt: expect.any(Date),
        },
      });
      expect(result).toEqual({
        status: 'ok',
        chatId: 'chat-1',
        readByUserId: 'user-1',
        messageIds: ['msg-1', 'msg-2'],
        readAt: expect.any(String),
      });
    });

    it('returns an empty payload when there are no unread receipts', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.messageReceipt.findMany.mockResolvedValue([]);

      const result = await service.markChatMessagesAsRead('user-1', 'chat-1');

      expect(prisma.messageReceipt.updateMany).not.toHaveBeenCalled();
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

  describe('getMessageContext', () => {
    it('returns ordered context around the focus message', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.message.findFirst.mockResolvedValueOnce({
        id: 'msg-2',
        chatId: 'chat-1',
        createdAt: new Date('2026-04-20T10:01:00.000Z'),
      });
      prisma.message.findMany
        .mockResolvedValueOnce([
          {
            id: 'msg-1',
            chatId: 'chat-1',
            createdAt: new Date('2026-04-20T10:00:00.000Z'),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'msg-3',
            chatId: 'chat-1',
            createdAt: new Date('2026-04-20T10:02:00.000Z'),
          },
        ]);

      const result = await service.getMessageContext(
        'user-1',
        'chat-1',
        'msg-2',
        5,
      );

      expect(result).toEqual({
        items: [
          expect.objectContaining({ id: 'msg-1' }),
          expect.objectContaining({ id: 'msg-2' }),
          expect.objectContaining({ id: 'msg-3' }),
        ],
        focusMessageId: 'msg-2',
        hasOlderMessages: false,
        hasNewerMessages: false,
      });
    });
  });

  describe('searchChatMessages', () => {
    it('returns empty results for a blank query', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });

      const result = await service.searchChatMessages('user-1', 'chat-1', '   ');

      expect(prisma.message.findMany).not.toHaveBeenCalled();
      expect(result).toEqual({ items: [] });
    });

    it('searches chat messages by content and attachments', async () => {
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.message.findMany.mockResolvedValue([{ id: 'msg-1' }]);

      await service.searchChatMessages('user-1', 'chat-1', 'invoice', 10);

      expect(prisma.message.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            chatId: 'chat-1',
            deletedAt: null,
            OR: [
              {
                content: {
                  contains: 'invoice',
                  mode: 'insensitive',
                },
              },
              {
                attachments: {
                  some: {
                    OR: [
                      {
                        originalName: {
                          contains: 'invoice',
                          mode: 'insensitive',
                        },
                      },
                      {
                        mimeType: {
                          contains: 'invoice',
                          mode: 'insensitive',
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 10,
        }),
      );
    });
  });

  describe('toggleMessageReaction', () => {
    it('creates a reaction when one does not exist', async () => {
      prisma.message.findUnique.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
      });
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.messageReaction.findUnique.mockResolvedValue(null);
      prisma.message.findUniqueOrThrow.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
        reactions: [{ emoji: '👍', userId: 'user-1' }],
      });

      const result = await service.toggleMessageReaction('user-1', 'msg-1', '👍');

      expect(prisma.messageReaction.create).toHaveBeenCalledWith({
        data: {
          messageId: 'msg-1',
          userId: 'user-1',
          emoji: '👍',
        },
      });
      expect(result).toEqual({
        id: 'msg-1',
        chatId: 'chat-1',
        reactions: [{ emoji: '👍', userId: 'user-1' }],
      });
    });

    it('deletes a reaction when it already exists', async () => {
      prisma.message.findUnique.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
      });
      prisma.chatMember.findUnique.mockResolvedValue({
        chat: { id: 'chat-1' },
      });
      prisma.messageReaction.findUnique.mockResolvedValue({
        id: 'reaction-1',
      });
      prisma.message.findUniqueOrThrow.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
        reactions: [],
      });

      await service.toggleMessageReaction('user-1', 'msg-1', '👍');

      expect(prisma.messageReaction.delete).toHaveBeenCalledWith({
        where: {
          id: 'reaction-1',
        },
      });
      expect(prisma.messageReaction.create).not.toHaveBeenCalled();
    });
  });
});
