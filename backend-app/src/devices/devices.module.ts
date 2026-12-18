import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from '../incidents/incident.entity.js';
import { MqttModule } from '../mqtt/mqtt.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CommandsController } from './commands.controller.js';
import { CommandsService } from './commands.service.js';
import { DeviceCommand } from './device-command.entity.js';
import { DeviceConfig } from './device-config.entity.js';
import { Device } from './device.entity.js';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';
import { StatusController } from './status.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Device, DeviceConfig, DeviceCommand, Incident]),
    forwardRef(() => MqttModule),
    NotificationsModule,
  ],
  controllers: [StatusController, DevicesController, CommandsController],
  providers: [DevicesService, CommandsService],
  exports: [TypeOrmModule, DevicesService, CommandsService],
})
export class DevicesModule {}
