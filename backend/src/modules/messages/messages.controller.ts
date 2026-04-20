import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MessagesService } from './messages.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { ChatGateway } from '../websocket/chat.gateway';

type AuthUser = {
  id: string;
  email: string;
  name: string;
};

@UseGuards(JwtAuthGuard)
@Controller('messages')
export class MessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Post()
  createMessage(@CurrentUser() user: AuthUser, @Body() dto: CreateMessageDto) {
    return this.messagesService.createMessage(user.id, dto.chatId, dto.content);
  }

  @Get(':chatId')
  getChatMessages(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
  ) {
    return this.messagesService.getChatMessages(user.id, chatId);
  }

  @Patch(':chatId/read')
  async markAsRead(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
  ) {
    const result = await this.messagesService.markChatMessagesAsRead(
      user.id,
      chatId,
    );

    if (result.messageIds.length > 0) {
      this.chatGateway.server.to(chatId).emit('messages_read', {
        chatId: result.chatId,
        readByUserId: result.readByUserId,
        messageIds: result.messageIds,
        readAt: result.readAt,
      });
    }

    return result;
  }
}
