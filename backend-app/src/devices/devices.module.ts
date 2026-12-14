import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceCommand } from './device-command.entity.js';
import { DeviceConfig } from './device-config.entity.js';
import { Device } from './device.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Device, DeviceConfig, DeviceCommand])],
  exports: [TypeOrmModule],
})
export class DevicesModule {}
