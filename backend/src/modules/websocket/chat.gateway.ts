import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import { MessagesService } from '../messages/messages.service';
import { RedisService } from 'src/redis/redis.service';
import { KafkaService } from 'src/kafka/kafka.service';

type JoinChatPayload = {
  chatId: string;
};

type SendMessagePayload = {
  chatId: string;
  content: string;
  clientMessageId: string;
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
    // private readonly messagesService: MessagesService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly kafkaService: KafkaService,
  ) {}

  // private redis = this.redisService.getClient();

  // 🔐 AUTH + PRESENCE (CONNECT)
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

      // ✅ REDIS PRESENCE
      await this.redisService.getClient().sadd('online_users', payload.sub);
      //  const users = await this.redis.smembers('online_users');
      // console.log('ONLINE USERS AFTER CONNECT:', users);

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

  // 🔌 DISCONNECT
  async handleDisconnect(client: AuthenticatedSocket) {
    const user = client.data.user;

    if (user) {
      // await this.redis.srem('online_users', user.id);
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
    await this.redisService.subscribe('chat_messages', (data) => {
      const { chatId, message } = data;

      this.server.to(chatId).emit('new_message', message);
    });
  }

  // 📡 GET INITIAL ONLINE USERS
  @SubscribeMessage('get_online_users')
  async handleGetOnlineUsers(@ConnectedSocket() client: AuthenticatedSocket) {
    // const users = await this.redis.smembers('online_users');
    const users = await this.redisService.getClient().smembers('online_users');
    console.log('SENDING ONLINE USERS:', users);

    client.emit('online_users_list', users);
  }

  // 🧑‍🤝‍🧑 JOIN CHAT
  @SubscribeMessage('join_chat')
  handleJoinChat(
    @MessageBody() payload: JoinChatPayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    client.join(payload.chatId);

    this.logger.log(`Client ${client.id} joined chat ${payload.chatId}`);

    client.emit('joined_chat', {
      chatId: payload.chatId,
      message: `Joined chat ${payload.chatId}`,
    });
  }

  // ✏️ TYPING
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

  // 💬 SEND MESSAGE
  // @SubscribeMessage('send_message')
  // async handleSendMessage(
  //   @MessageBody() payload: SendMessagePayload,
  //   @ConnectedSocket() client: AuthenticatedSocket,
  // ) {
  //   if (!client.data.user) {
  //     throw new UnauthorizedException('Unauthenticated socket');
  //   }

  //   const savedMessage = await this.messagesService.createMessage(
  //     client.data.user.id,
  //     payload.chatId,
  //     payload.content,
  //   );

  //   const message = {
  //     id: savedMessage.id,
  //     chatId: savedMessage.chatId,
  //     senderId: savedMessage.senderId,
  //     content: savedMessage.content,
  //     createdAt: savedMessage.createdAt,
  //     sender: savedMessage.sender,
  //   };

  //   // this.server.to(payload.chatId).emit('new_message', message);
  //   await this.redisService.publish('chat_messages', {
  //     chatId: payload.chatId,
  //     message,
  //   });

  //   // stop typing when message sent
  //   client.to(payload.chatId).emit('user_typing', {
  //     chatId: payload.chatId,
  //     userId: client.data.user.id,
  //     email: client.data.user.email,
  //     isTyping: false,
  //   });

  //   return {
  //     status: 'ok',
  //     message: 'Message sent successfully',
  //     data: message,
  //   };

  // }
  @SubscribeMessage('send_message')
  async handleSendMessage(
    @MessageBody() payload: SendMessagePayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    await this.kafkaService.emitMessageCreated({
      senderId: client.data.user.id,
      chatId: payload.chatId,
      content: payload.content,
      clientMessageId: payload.clientMessageId,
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
}
