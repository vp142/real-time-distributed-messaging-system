import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MessagesService } from './messages.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { ChatGateway } from '../websocket/chat.gateway';
import { UpdateMessageDto } from './dto/update-message.dto';
import { ToggleMessageReactionDto } from './dto/toggle-message-reaction.dto';

type AuthUser = {
  id: string;
  email: string;
  name: string;
};

const ATTACHMENTS_UPLOAD_DIR = join(
  process.cwd(),
  'uploads',
  'message-attachments',
);

const ensureAttachmentsDirectory = () => {
  if (!existsSync(ATTACHMENTS_UPLOAD_DIR)) {
    mkdirSync(ATTACHMENTS_UPLOAD_DIR, { recursive: true });
  }
};

type UploadedAttachmentFile = {
  filename: string;
  originalname: string;
  mimetype: string;
  size: number;
};

@UseGuards(JwtAuthGuard)
@Controller('messages')
export class MessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Post('uploads')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, callback) => {
          ensureAttachmentsDirectory();
          callback(null, ATTACHMENTS_UPLOAD_DIR);
        },
        filename: (_req, file, callback) => {
          const extension = extname(file.originalname);
          const baseName = file.originalname
            .replace(extension, '')
            .replace(/[^a-zA-Z0-9-_]/g, '-')
            .slice(0, 40);

          callback(
            null,
            `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${baseName || 'attachment'}${extension}`,
          );
        },
      }),
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
  )
  uploadAttachment(@UploadedFile() file?: UploadedAttachmentFile) {
    if (!file) {
      throw new BadRequestException('No file was uploaded');
    }

    return {
      fileName: file.filename,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      url: `http://localhost:3000/uploads/message-attachments/${file.filename}`,
    };
  }

  @Post()
  createMessage(@CurrentUser() user: AuthUser, @Body() dto: CreateMessageDto) {
    return this.messagesService.createMessage(user.id, dto.chatId, dto);
  }

  @Get(':chatId/search')
  searchMessages(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
    @Query('q') query: string,
    @Query('limit') limit?: string,
  ) {
    return this.messagesService.searchChatMessages(
      user.id,
      chatId,
      query,
      limit ? Number(limit) : undefined,
    );
  }

  @Get(':chatId/context/:messageId')
  getMessageContext(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
    @Param('messageId') messageId: string,
    @Query('window') windowSize?: string,
  ) {
    return this.messagesService.getMessageContext(
      user.id,
      chatId,
      messageId,
      windowSize ? Number(windowSize) : undefined,
    );
  }

  @Get(':chatId')
  getChatMessages(
    @CurrentUser() user: AuthUser,
    @Param('chatId') chatId: string,
    @Query('before') beforeMessageId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.messagesService.getChatMessages(
      user.id,
      chatId,
      beforeMessageId,
      limit ? Number(limit) : undefined,
    );
  }

  @Patch(':messageId')
  async updateMessage(
    @CurrentUser() user: AuthUser,
    @Param('messageId') messageId: string,
    @Body() dto: UpdateMessageDto,
  ) {
    const message = await this.messagesService.updateMessage(
      user.id,
      messageId,
      dto.content,
    );

    this.chatGateway.emitMessageUpdated(message.chatId, message);

    return message;
  }

  @Delete(':messageId')
  async deleteMessage(
    @CurrentUser() user: AuthUser,
    @Param('messageId') messageId: string,
  ) {
    const message = await this.messagesService.deleteMessage(user.id, messageId);

    this.chatGateway.emitMessageDeleted(message.chatId, message);

    return message;
  }

  @Post(':messageId/reactions')
  async toggleMessageReaction(
    @CurrentUser() user: AuthUser,
    @Param('messageId') messageId: string,
    @Body() dto: ToggleMessageReactionDto,
  ) {
    const message = await this.messagesService.toggleMessageReaction(
      user.id,
      messageId,
      dto.emoji,
    );

    this.chatGateway.emitMessageReactionUpdated(message.chatId, message);

    return message;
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
