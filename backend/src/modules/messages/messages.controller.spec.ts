import { Test, TestingModule } from '@nestjs/testing';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';
import { ChatGateway } from '../websocket/chat.gateway';

describe('MessagesController', () => {
  let controller: MessagesController;

  const messagesService = {
    createMessage: jest.fn(),
    getChatMessages: jest.fn(),
    searchChatMessages: jest.fn(),
    getMessageContext: jest.fn(),
    updateMessage: jest.fn(),
    deleteMessage: jest.fn(),
    toggleMessageReaction: jest.fn(),
    markChatMessagesAsRead: jest.fn(),
  };

  const chatGateway = {
    server: {
      to: jest.fn().mockReturnValue({
        emit: jest.fn(),
      }),
    },
    emitMessageUpdated: jest.fn(),
    emitMessageDeleted: jest.fn(),
    emitMessageReactionUpdated: jest.fn(),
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

  describe('createMessage', () => {
    it('passes the authenticated user and dto to MessagesService', async () => {
      const dto = {
        chatId: 'chat-1',
        content: 'hello',
        clientMessageId: 'client-1',
      };

      await controller.createMessage(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        dto,
      );

      expect(messagesService.createMessage).toHaveBeenCalledWith(
        'user-1',
        'chat-1',
        dto,
      );
    });
  });

  describe('searchMessages', () => {
    it('delegates search to MessagesService with parsed limit', async () => {
      await controller.searchMessages(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'chat-1',
        'invoice',
        '15',
      );

      expect(messagesService.searchChatMessages).toHaveBeenCalledWith(
        'user-1',
        'chat-1',
        'invoice',
        15,
      );
    });
  });

  describe('getMessageContext', () => {
    it('delegates context loading to MessagesService with parsed window size', async () => {
      await controller.getMessageContext(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'chat-1',
        'msg-1',
        '8',
      );

      expect(messagesService.getMessageContext).toHaveBeenCalledWith(
        'user-1',
        'chat-1',
        'msg-1',
        8,
      );
    });
  });

  describe('updateMessage', () => {
    it('emits message_updated after updating a message', async () => {
      messagesService.updateMessage.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
      });

      const result = await controller.updateMessage(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'msg-1',
        { content: 'updated' },
      );

      expect(messagesService.updateMessage).toHaveBeenCalledWith(
        'user-1',
        'msg-1',
        'updated',
      );
      expect(chatGateway.emitMessageUpdated).toHaveBeenCalledWith('chat-1', {
        id: 'msg-1',
        chatId: 'chat-1',
      });
      expect(result).toEqual({
        id: 'msg-1',
        chatId: 'chat-1',
      });
    });
  });

  describe('deleteMessage', () => {
    it('emits message_deleted after deleting a message', async () => {
      messagesService.deleteMessage.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
      });

      await controller.deleteMessage(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'msg-1',
      );

      expect(messagesService.deleteMessage).toHaveBeenCalledWith('user-1', 'msg-1');
      expect(chatGateway.emitMessageDeleted).toHaveBeenCalledWith('chat-1', {
        id: 'msg-1',
        chatId: 'chat-1',
      });
    });
  });

  describe('toggleMessageReaction', () => {
    it('emits message_reaction_updated after toggling a reaction', async () => {
      messagesService.toggleMessageReaction.mockResolvedValue({
        id: 'msg-1',
        chatId: 'chat-1',
      });

      const result = await controller.toggleMessageReaction(
        { id: 'user-1', email: 'user1@example.com', name: 'User 1' },
        'msg-1',
        { emoji: '👍' },
      );

      expect(messagesService.toggleMessageReaction).toHaveBeenCalledWith(
        'user-1',
        'msg-1',
        '👍',
      );
      expect(chatGateway.emitMessageReactionUpdated).toHaveBeenCalledWith(
        'chat-1',
        {
          id: 'msg-1',
          chatId: 'chat-1',
        },
      );
      expect(result).toEqual({
        id: 'msg-1',
        chatId: 'chat-1',
      });
    });
  });
});
