import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';

type JoinChatPayload = {
  chatId: string;
};

type SendMessagePayload = {
  chatId: string;
  senderId: string;
  content: string;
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

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('join_chat')
  handleJoinChat(
    @MessageBody() payload: JoinChatPayload,
    @ConnectedSocket() client: Socket,
  ) {
    client.join(payload.chatId);

    this.logger.log(`Client ${client.id} joined chat ${payload.chatId}`);

    client.emit('joined_chat', {
      chatId: payload.chatId,
      message: `Joined chat ${payload.chatId}`,
    });
  }

  @SubscribeMessage('send_message')
  handleSendMessage(@MessageBody() payload: SendMessagePayload) {
    const message = {
      chatId: payload.chatId,
      senderId: payload.senderId,
      content: payload.content,
      createdAt: new Date().toISOString(),
    };

    this.server.to(payload.chatId).emit('new_message', message);

    return {
      status: 'ok',
      message: 'Message sent successfully',
    };
  }
}
