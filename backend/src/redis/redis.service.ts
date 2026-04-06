import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private publisher: Redis;
  private subscriber: Redis;
  private client: Redis; // ✅ ADD THIS

  constructor() {
    this.publisher = new Redis({
      host: 'redis',
      port: 6379,
    });

    this.subscriber = new Redis({
      host: 'redis',
      port: 6379,
    });

    this.client = new Redis({ // ✅ NEW
      host: 'redis',
      port: 6379,
    });
  }

  getPublisher() {
    return this.publisher;
  }

  getSubscriber() {
    return this.subscriber;
  }

  getClient() {
    return this.client; // ✅ FIXED
  }

  async publish(channel: string, message: any) {
    await this.publisher.publish(channel, JSON.stringify(message));
  }

  async subscribe(channel: string, callback: (msg: any) => void) {
    await this.subscriber.subscribe(channel);

    this.subscriber.on('message', (ch, msg) => {
      if (ch === channel) {
        callback(JSON.parse(msg));
      }
    });
  }

  async onModuleDestroy() {
    this.publisher.disconnect();
    this.subscriber.disconnect();
    this.client.disconnect(); // ✅ ADD THIS
  }
}