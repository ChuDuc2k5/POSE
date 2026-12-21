import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsDispatcher } from './notifications.dispatcher.js';
import { QueueModule } from '../queue/queue.module.js';
@Module({ imports: [QueueModule], controllers: [NotificationsController], providers: [NotificationsDispatcher] })
export class NotificationsModule {}
