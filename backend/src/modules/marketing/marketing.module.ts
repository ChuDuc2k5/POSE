import { Module } from '@nestjs/common';
import { MarketingPreferenceController, MarketingUnsubscribeController } from './marketing.controller.js';
import { MarketingEmailWorker } from './marketing.worker.js';

@Module({
  controllers: [MarketingPreferenceController, MarketingUnsubscribeController],
  providers: [MarketingEmailWorker],
})
export class MarketingModule {}
