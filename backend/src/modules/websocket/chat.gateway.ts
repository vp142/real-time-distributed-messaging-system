import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  BadRequestException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import { RedisService } from '../../redis/redis.service';
import { KafkaService } from '../../kafka/kafka.service';
import { ChatsService } from '../chats/chats.service';

type JoinChatPayload = {
  chatId: string;
};

type LeaveChatPayload = {
  chatId: string;
};

type SendMessagePayload = {
  chatId: string;
  content?: string;
  clientMessageId: string;
  replyToId?: string;
  attachments?: Array<{
    fileName: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    url: string;
  }>;
};

type TypingPayload = {
  chatId: string;
};

type SocketUser = {
  id: string;
  email: string;
};

type AuthenticatedSocket = Socket & {
  data: {
    user?: SocketUser;
  };
};

@WebSocketGateway({
  cors: {
    origin: '*',
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly kafkaService: KafkaService,
    private readonly chatsService: ChatsService,
  ) {}

  // Authenticate the socket once at connect time and publish presence so the
  // rest of the app can treat websocket events as user-scoped.
  async handleConnection(client: AuthenticatedSocket) {
    try {
      const token = client.handshake.auth?.token as string | undefined;

      if (!token) {
        throw new UnauthorizedException('Missing socket auth token');
      }

      const secret = this.configService.get<string>('JWT_SECRET');

      if (!secret) {
        throw new UnauthorizedException('JWT secret not configured');
      }

      const payload = this.jwtService.verify<{ sub: string; email: string }>(
        token,
        { secret },
      );

      client.data.user = {
        id: payload.sub,
        email: payload.email,
      };

      await this.redisService.getClient().sadd('online_users', payload.sub);

      this.server.emit('presence_update', {
        userId: payload.sub,
        email: payload.email,
        isOnline: true,
      });

      this.logger.log(`Client connected: ${client.id}, user: ${payload.email}`);
    } catch {
      this.logger.warn(`Socket authentication failed for client ${client.id}`);
      client.disconnect();
    }
  }

  async handleDisconnect(client: AuthenticatedSocket) {
    const user = client.data.user;

    if (user) {
      await this.redisService.getClient().srem('online_users', user.id);
      this.server.emit('presence_update', {
        userId: user.id,
        email: user.email,
        isOnline: false,
      });
    }

    this.logger.log(`Client disconnected: ${client.id}`);
  }

  async onModuleInit() {
    // Redis pub/sub bridges Kafka-driven writes back into websocket rooms.
    await this.redisService.subscribe('chat_messages', (data) => {
      const { chatId, message } = data;

      this.server.to(chatId).emit('new_message', message);
    });
  }

  @SubscribeMessage('get_online_users')
  async handleGetOnlineUsers(@ConnectedSocket() client: AuthenticatedSocket) {
    const users = await this.redisService.getClient().smembers('online_users');

    client.emit('online_users_list', users);
  }

  @SubscribeMessage('join_chat')
  async handleJoinChat(
    @MessageBody() payload: JoinChatPayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    const isMember = await this.chatsService.isUserMemberOfChat(
      client.data.user.id,
      payload.chatId,
    );

    if (!isMember) {
      client.emit('join_chat_error', {
        chatId: payload.chatId,
        message: 'You are not a member of this chat',
      });
      return;
    }

    // Rooms are the delivery boundary for message, typing, and read events.
    client.join(payload.chatId);

    this.logger.log(`Client ${client.id} joined chat ${payload.chatId}`);

    client.emit('joined_chat', {
      chatId: payload.chatId,
      message: `Joined chat ${payload.chatId}`,
    });
  }

  @SubscribeMessage('leave_chat')
  handleLeaveChat(
    @MessageBody() payload: LeaveChatPayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    client.leave(payload.chatId);

    this.logger.log(`Client ${client.id} left chat ${payload.chatId}`);

    client.emit('left_chat', {
      chatId: payload.chatId,
      message: `Left chat ${payload.chatId}`,
    });
  }

  @SubscribeMessage('typing_start')
  handleTypingStart(
    @MessageBody() payload: TypingPayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    client.to(payload.chatId).emit('user_typing', {
      chatId: payload.chatId,
      userId: client.data.user.id,
      email: client.data.user.email,
      isTyping: true,
    });
  }

  @SubscribeMessage('typing_stop')
  handleTypingStop(
    @MessageBody() payload: TypingPayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    client.to(payload.chatId).emit('user_typing', {
      chatId: payload.chatId,
      userId: client.data.user.id,
      email: client.data.user.email,
      isTyping: false,
    });
  }

  @SubscribeMessage('send_message')
  async handleSendMessage(
    @MessageBody() payload: SendMessagePayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    if (!payload.clientMessageId?.trim()) {
      throw new BadRequestException('clientMessageId is required');
    }

    // Kafka makes message writes asynchronous so the socket handler stays thin
    // and the persistence/delivery pipeline can be retried independently.
    await this.kafkaService.emitMessageCreated({
      senderId: client.data.user.id,
      chatId: payload.chatId,
      content: payload.content,
      clientMessageId: payload.clientMessageId,
      replyToId: payload.replyToId,
      attachments: payload.attachments ?? [],
    });

    client.to(payload.chatId).emit('user_typing', {
      chatId: payload.chatId,
      userId: client.data.user.id,
      email: client.data.user.email,
      isTyping: false,
    });

    return {
      status: 'accepted',
      message: 'Message accepted for processing',
      clientMessageId: payload.clientMessageId,
    };
  }

  emitMessageUpdated(chatId: string, message: unknown) {
    this.server.to(chatId).emit('message_updated', message);
  }

  emitMessageDeleted(chatId: string, message: unknown) {
    this.server.to(chatId).emit('message_deleted', message);
  }

  emitMessageReactionUpdated(chatId: string, message: unknown) {
    this.server.to(chatId).emit('message_reaction_updated', message);
  }

  emitChatUpdated(chatId: string, chat: unknown) {
    this.server.to(chatId).emit('chat_updated', chat);
  }

  emitChatMemberRemoved(chatId: string, userId: string) {
    this.server.to(chatId).emit('chat_member_removed', {
      chatId,
      userId,
    });
  }
}
