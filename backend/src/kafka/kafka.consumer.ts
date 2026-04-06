import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { KafkaService } from './kafka.service';
import { MessagesService } from 'src/modules/messages/messages.service';
import { RedisService } from 'src/redis/redis.service';
import { CHAT_MESSAGE_CREATED_TOPIC } from './kafka.constants';

type ChatMessageCreatedEvent = {
  senderId: string;
  chatId: string;
  content: string;
  clientMessageId: string;
};

@Injectable()
export class KafkaConsumer implements OnModuleInit {
  private readonly logger = new Logger(KafkaConsumer.name);

  constructor(
    private readonly kafkaService: KafkaService,
    private readonly messagesService: MessagesService,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit() {
    const consumer = this.kafkaService.getConsumer();

    await consumer.subscribe({
      topic: CHAT_MESSAGE_CREATED_TOPIC,
      fromBeginning: false,
    });

    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        if (topic !== CHAT_MESSAGE_CREATED_TOPIC || !message.value) return;

        try {
          const payload = JSON.parse(
            message.value.toString(),
          ) as ChatMessageCreatedEvent;
          const savedMessage = await this.messagesService.createMessage(
            payload.senderId,
            payload.chatId,
            payload.content,
            payload.clientMessageId,
          );

          const outboundMessage = {
            id: savedMessage.id,
            chatId: savedMessage.chatId,
            senderId: savedMessage.senderId,
            content: savedMessage.content,
            createdAt: savedMessage.createdAt,
            sender: savedMessage.sender,
            status: savedMessage.status,
            clientMessageId: savedMessage.clientMessageId,
          };

          await this.redisService.publish('chat_messages', {
            chatId: payload.chatId,
            message: outboundMessage,
          });

          this.logger.log(`Kafka message processed for chat ${payload.chatId}`);
        } catch (error) {
          this.logger.error('Failed to process Kafka message', error);
        }
      },
    });
  }
}
