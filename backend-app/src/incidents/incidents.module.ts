import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { Incident } from './incident.entity.js';
import { IncidentsController } from './incidents.controller.js';
import { IncidentsService } from './incidents.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Incident, DeviceCommand])],
  controllers: [IncidentsController],
  providers: [IncidentsService],
  exports: [TypeOrmModule, IncidentsService],
})
export class IncidentsModule {}
