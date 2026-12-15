import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from '../incidents/incident.entity.js';
import { DeviceCommand } from './device-command.entity.js';
import { DeviceConfig } from './device-config.entity.js';
import { Device } from './device.entity.js';
import { DevicesService } from './devices.service.js';
import { StatusController } from './status.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Device, DeviceConfig, DeviceCommand, Incident])],
  controllers: [StatusController],
  providers: [DevicesService],
  exports: [TypeOrmModule, DevicesService],
})
export class DevicesModule {}
