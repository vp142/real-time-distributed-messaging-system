import { Test, TestingModule } from '@nestjs/testing';
import { ChatsController } from './chats.controller';
import { ChatsService } from './chats.service';
import { CreateChatType } from './dto/create-chat.dto';

describe('ChatsController', () => {
  let controller: ChatsController;

  const chatsService = {
    createChat: jest.fn(),
    getUserChats: jest.fn(),
    renameGroup: jest.fn(),
    addGroupMembers: jest.fn(),
    removeGroupMember: jest.fn(),
    leaveGroup: jest.fn(),
  };

  const user = {
    id: 'user-1',
    email: 'user1@example.com',
    name: 'User 1',
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatsController],
      providers: [
        {
          provide: ChatsService,
          useValue: chatsService,
        },
      ],
    }).compile();

    controller = module.get<ChatsController>(ChatsController);
  });

  it('delegates createChat to ChatsService', async () => {
    const dto = {
      type: CreateChatType.GROUP,
      name: 'Team',
      memberIds: ['user-2', 'user-3'],
    };

    await controller.createChat(user, dto);

    expect(chatsService.createChat).toHaveBeenCalledWith('user-1', dto);
  });

  it('delegates getMyChats to ChatsService', async () => {
    await controller.getMyChats(user);

    expect(chatsService.getUserChats).toHaveBeenCalledWith('user-1');
  });

  it('delegates renameGroup to ChatsService', async () => {
    await controller.renameGroup(user, 'chat-1', { name: 'Renamed' });

    expect(chatsService.renameGroup).toHaveBeenCalledWith(
      'user-1',
      'chat-1',
      'Renamed',
    );
  });

  it('delegates addGroupMembers to ChatsService', async () => {
    await controller.addGroupMembers(user, 'chat-1', {
      memberIds: ['user-2'],
    });

    expect(chatsService.addGroupMembers).toHaveBeenCalledWith('user-1', 'chat-1', [
      'user-2',
    ]);
  });

  it('delegates removeGroupMember to ChatsService', async () => {
    await controller.removeGroupMember(user, 'chat-1', 'user-2');

    expect(chatsService.removeGroupMember).toHaveBeenCalledWith(
      'user-1',
      'chat-1',
      'user-2',
    );
  });

  it('delegates leaveGroup to ChatsService', async () => {
    await controller.leaveGroup(user, 'chat-1');

    expect(chatsService.leaveGroup).toHaveBeenCalledWith('user-1', 'chat-1');
  });
});
