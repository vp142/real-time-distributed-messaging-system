import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Kafka, Producer, Consumer } from 'kafkajs';
import {
  CHAT_CONSUMER_GROUP,
  CHAT_MESSAGE_CREATED_TOPIC,
} from './kafka.constants';

@Injectable()
export class KafkaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaService.name);

  private kafka: Kafka;
  private producer: Producer;
  private consumer: Consumer;

  constructor(private readonly configService: ConfigService) {
    const broker = this.configService.get<string>('KAFKA_BROKER');

    this.kafka = new Kafka({
      clientId: 'messaging-backend',
      brokers: [broker ?? 'kafka:9092'],
    });

    this.producer = this.kafka.producer();
    this.consumer = this.kafka.consumer({
      groupId: CHAT_CONSUMER_GROUP,
    });
  }

  async onModuleInit() {
    await this.producer.connect();
    await this.consumer.connect();

    this.logger.log('Kafka producer connected');
    this.logger.log('Kafka consumer connected');
  }

  async emitMessageCreated(payload: unknown) {
    await this.producer.send({
      topic: CHAT_MESSAGE_CREATED_TOPIC,
      messages: [
        {
          value: JSON.stringify(payload),
        },
      ],
    });
  }

  getConsumer() {
    return this.consumer;
  }

  async onModuleDestroy() {
    await this.producer.disconnect();
    await this.consumer.disconnect();
  }
}
