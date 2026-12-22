import { Module } from '@nestjs/common';
import { MobileCatalogController } from './mobile-catalog.controller.js';

@Module({ controllers: [MobileCatalogController] })
export class MobileCatalogModule {}
