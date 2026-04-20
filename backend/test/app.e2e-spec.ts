import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthService } from '../src/modules/auth/auth.service';
import { ChatsController } from '../src/modules/chats/chats.controller';
import { ChatsService } from '../src/modules/chats/chats.service';
import { MessagesController } from '../src/modules/messages/messages.controller';
import { MessagesService } from '../src/modules/messages/messages.service';
import { ChatGateway } from '../src/modules/websocket/chat.gateway';

describe('Feature Flow (integration)', () => {
  let authController: AuthController;
  let chatsController: ChatsController;
  let messagesController: MessagesController;

  const authService = {
    login: jest.fn(),
    register: jest.fn(),
  };

  const chatsService = {
    createChat: jest.fn(),
  };

  const messagesService = {
    createMessage: jest.fn(),
    markChatMessagesAsRead: jest.fn(),
  };

  const chatGateway = {
    server: {
      to: jest.fn().mockReturnValue({
        emit: jest.fn(),
      }),
    },
  };

  const user = {
    id: 'user-1',
    name: 'User 1',
    email: 'user1@example.com',
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    authService.login.mockResolvedValue({
      message: 'Login successful',
      accessToken: 'token-1',
      user,
    });
    chatsService.createChat.mockResolvedValue({
      id: 'chat-1',
      type: 'DIRECT',
      members: [],
    });
    messagesService.createMessage.mockResolvedValue({
      id: 'msg-1',
      chatId: 'chat-1',
      content: 'hello',
      clientMessageId: 'client-1',
    });
    messagesService.markChatMessagesAsRead.mockResolvedValue({
      status: 'ok',
      chatId: 'chat-1',
      readByUserId: 'user-1',
      messageIds: ['msg-1'],
      readAt: '2026-04-20T14:00:00.000Z',
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AuthController, ChatsController, MessagesController],
      providers: [
        {
          provide: AuthService,
          useValue: authService,
        },
        {
          provide: ChatsService,
          useValue: chatsService,
        },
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

    authController = moduleFixture.get<AuthController>(AuthController);
    chatsController = moduleFixture.get<ChatsController>(ChatsController);
    messagesController =
      moduleFixture.get<MessagesController>(MessagesController);
  });

  it('executes login, create chat, create message, and mark read in sequence', async () => {
    const loginResult = await authController.login({
      email: 'user1@example.com',
      password: 'password123',
    });

    expect(loginResult).toEqual({
      message: 'Login successful',
      accessToken: 'token-1',
      user,
    });

    const chatResult = await chatsController.createChat(user, {
      type: 'DIRECT' as const,
      memberIds: ['user-2'],
    });

    expect(chatResult).toEqual({
      id: 'chat-1',
      type: 'DIRECT',
      members: [],
    });

    const messageResult = await messagesController.createMessage(user, {
      chatId: 'chat-1',
      content: 'hello',
      clientMessageId: 'client-1',
    });

    expect(messageResult).toEqual({
      id: 'msg-1',
      chatId: 'chat-1',
      content: 'hello',
      clientMessageId: 'client-1',
    });

    const readResult = await messagesController.markAsRead(user, 'chat-1');

    expect(readResult).toEqual({
      status: 'ok',
      chatId: 'chat-1',
      readByUserId: 'user-1',
      messageIds: ['msg-1'],
      readAt: '2026-04-20T14:00:00.000Z',
    });

    expect(authService.login).toHaveBeenCalledWith({
      email: 'user1@example.com',
      password: 'password123',
    });
    expect(chatsService.createChat).toHaveBeenCalledWith('user-1', {
      type: 'DIRECT',
      memberIds: ['user-2'],
    });
    expect(messagesService.createMessage).toHaveBeenCalledWith('user-1', 'chat-1', {
      chatId: 'chat-1',
      content: 'hello',
      clientMessageId: 'client-1',
    });
    expect(messagesService.markChatMessagesAsRead).toHaveBeenCalledWith(
      'user-1',
      'chat-1',
    );
    expect(chatGateway.server.to).toHaveBeenCalledWith('chat-1');
  });
});
