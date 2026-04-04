import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MessagesService } from './messages.service';
import { CreateMessageDto } from './dto/create-message.dto';

type AuthUser = {
  id: string;
  email: string;
  name: string;
};

@UseGuards(JwtAuthGuard)
@Controller('messages')
export class MessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  @Post()
  createMessage(@CurrentUser() user: AuthUser, @Body() dto: CreateMessageDto) {
    return this.messagesService.createMessage(user.id, dto.chatId, dto.content);
  }

  @Get(':chatId')
  getChatMessages(@CurrentUser() user: AuthUser, @Param('chatId') chatId: string) {
    return this.messagesService.getChatMessages(user.id, chatId);
  }
}