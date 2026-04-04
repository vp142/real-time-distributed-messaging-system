import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ChatsService } from './chats.service';
import { CreateChatDto } from './dto/create-chat.dto';

type AuthUser = {
  id: string;
  email: string;
  name: string;
};

@UseGuards(JwtAuthGuard)
@Controller('chats')
export class ChatsController {
  constructor(private readonly chatsService: ChatsService) {}

  @Post()
  createChat(@CurrentUser() user: AuthUser, @Body() dto: CreateChatDto) {
    return this.chatsService.createChat(user.id, dto);
  }

  @Get()
  getMyChats(@CurrentUser() user: AuthUser) {
    return this.chatsService.getUserChats(user.id);
  }
}
