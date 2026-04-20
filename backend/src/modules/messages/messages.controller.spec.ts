import { Test, TestingModule } from '@nestjs/testing';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';
import { ChatGateway } from '../websocket/chat.gateway';

describe('MessagesController', () => {
  let controller: MessagesController;

  const messagesService = {
    createMessage: jest.fn(),
    getChatMessages: jest.fn(),
    markChatMessagesAsRead: jest.fn(),
  };

  const chatGateway = {
    server: {
      to: jest.fn().mockReturnValue({
        emit: jest.fn(),
      }),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MessagesController],
      providers: [
        {
          provide: MessagesService,
          useValue: messagesService,
        },
        {
          provide: ChatGateway,
          useValue: chatGateway,
        },
      ],
    }).compile();

    controller = module.get<MessagesController>(MessagesController);
  });

  describe('markAsRead', () => {
    it('emits messages_read when messageIds are returned', async () => {
      const emitMock = jest.fn();
      chatGateway.server.to.mockReturnValue({ emit: emitMock });

      messagesService.markChatMessagesAsRead.mockResolvedValue({
        status: 'ok',
        chatId: 'chat-1',
        readByUserId: 'user-1',
        messageIds: ['msg-1', 'msg-2'],
        readAt: '2026-04-19T21:00:00.000Z',
      });

      const result = await controller.markAsRead(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'chat-1',
      );

      expect(messagesService.markChatMessagesAsRead).toHaveBeenCalledWith(
        'user-1',
        'chat-1',
      );

      expect(chatGateway.server.to).toHaveBeenCalledWith('chat-1');
      expect(emitMock).toHaveBeenCalledWith('messages_read', {
        chatId: 'chat-1',
        readByUserId: 'user-1',
        messageIds: ['msg-1', 'msg-2'],
        readAt: '2026-04-19T21:00:00.000Z',
      });

      expect(result.messageIds).toEqual(['msg-1', 'msg-2']);
    });

    it('does not emit messages_read when no messages were updated', async () => {
      const emitMock = jest.fn();
      chatGateway.server.to.mockReturnValue({ emit: emitMock });

      messagesService.markChatMessagesAsRead.mockResolvedValue({
        status: 'ok',
        chatId: 'chat-1',
        readByUserId: 'user-1',
        messageIds: [],
        readAt: null,
      });

      const result = await controller.markAsRead(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'chat-1',
      );

      expect(chatGateway.server.to).not.toHaveBeenCalled();
      expect(emitMock).not.toHaveBeenCalled();
      expect(result.messageIds).toEqual([]);
    });
  });
});
