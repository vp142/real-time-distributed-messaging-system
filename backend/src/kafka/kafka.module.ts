import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { KafkaService } from './kafka.service';
import { KafkaConsumer } from './kafka.consumer';
import { MessagesModule } from 'src/modules/messages/messages.module';
import { RedisModule } from 'src/redis/redis.module';

@Module({
  imports: [ConfigModule, forwardRef(() => MessagesModule), RedisModule],
  providers: [KafkaService, KafkaConsumer],
  exports: [KafkaService],
})
export class KafkaModule {}
