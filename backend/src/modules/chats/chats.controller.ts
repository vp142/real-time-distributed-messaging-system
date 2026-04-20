import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ChatsService } from './chats.service';
import { CreateChatDto } from './dto/create-chat.dto';
import { UpdateGroupDto } from './dto/update-group.dto';
import { AddGroupMembersDto } from './dto/add-group-members.dto';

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

  @Patch(':chatId')
  renameGroup(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
    @Body() dto: UpdateGroupDto,
  ) {
    return this.chatsService.renameGroup(user.id, chatId, dto.name);
  }

  @Post(':chatId/members')
  addGroupMembers(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
    @Body() dto: AddGroupMembersDto,
  ) {
    return this.chatsService.addGroupMembers(user.id, chatId, dto.memberIds);
  }

  @Delete(':chatId/members/:memberUserId')
  removeGroupMember(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
    @Param('memberUserId') memberUserId: string,
  ) {
    return this.chatsService.removeGroupMember(user.id, chatId, memberUserId);
  }

  @Delete(':chatId/leave')
  leaveGroup(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
  ) {
    return this.chatsService.leaveGroup(user.id, chatId);
  }
}
