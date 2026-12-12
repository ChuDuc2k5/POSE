import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller.js';
import { LeadRoutingWorker } from './leads.routing.js';
import { LeadBehaviorWorker } from './lead-behavior.js';
import { LeadBehaviorController } from './lead-behavior.controller.js';

@Module({ controllers: [LeadsController, LeadBehaviorController], providers: [LeadRoutingWorker, LeadBehaviorWorker] })
export class LeadsModule {}
