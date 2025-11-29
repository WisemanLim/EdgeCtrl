import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { EventsGateway } from './events.gateway';
import { ApiController } from './api.controller';
import { StatusController } from './status.controller';
import { HistoryService } from './history.service';

@Module({
  imports: [],
  controllers: [AppController, ApiController, StatusController],
  providers: [AppService, EventsGateway, HistoryService],
})
export class AppModule {}

