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

type JoinChatPayload = {
  chatId: string;
};

type SendMessagePayload = {
  chatId: string;
  content: string;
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
export class ChatGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);
  private readonly onlineUsers = new Map<string, number>();

  constructor(
    private readonly messagesService: MessagesService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  handleConnection(client: AuthenticatedSocket) {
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

      const currentCount = this.onlineUsers.get(payload.sub) ?? 0;
      this.onlineUsers.set(payload.sub, currentCount + 1);

      this.server.emit('presence_update', {
        userId: payload.sub,
        email: payload.email,
        isOnline: true,
      });

      this.logger.log(
        `Client connected: ${client.id}, user: ${payload.email}`,
      );
    } catch {
      this.logger.warn(`Socket authentication failed for client ${client.id}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    const user = client.data.user;

    if (user) {
      const currentCount = this.onlineUsers.get(user.id) ?? 0;

      if (currentCount <= 1) {
        this.onlineUsers.delete(user.id);

        this.server.emit('presence_update', {
          userId: user.id,
          email: user.email,
          isOnline: false,
        });
      } else {
        this.onlineUsers.set(user.id, currentCount - 1);
      }
    }

    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('join_chat')
  handleJoinChat(
    @MessageBody() payload: JoinChatPayload,
    @ConnectedSocket() client: AuthenticatedSocket,
  ) {
    if (!client.data.user) {
      throw new UnauthorizedException('Unauthenticated socket');
    }

    client.join(payload.chatId);

    this.logger.log(
      `Client ${client.id} joined chat ${payload.chatId} as ${client.data.user.email}`,
    );

    client.emit('joined_chat', {
      chatId: payload.chatId,
      message: `Joined chat ${payload.chatId}`,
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

    const savedMessage = await this.messagesService.createMessage(
      client.data.user.id,
      payload.chatId,
      payload.content,
    );

    const message = {
      id: savedMessage.id,
      chatId: savedMessage.chatId,
      senderId: savedMessage.senderId,
      content: savedMessage.content,
      createdAt: savedMessage.createdAt,
      sender: savedMessage.sender,
    };

    this.server.to(payload.chatId).emit('new_message', message);

    client.to(payload.chatId).emit('user_typing', {
      chatId: payload.chatId,
      userId: client.data.user.id,
      email: client.data.user.email,
      isTyping: false,
    });

    return {
      status: 'ok',
      message: 'Message sent successfully',
      data: message,
    };
  }
}
