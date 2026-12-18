var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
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
let DevicesModule = class DevicesModule {
};
DevicesModule = __decorate([
    Module({
        imports: [
            TypeOrmModule.forFeature([Device, DeviceConfig, DeviceCommand, Incident]),
            forwardRef(() => MqttModule),
            NotificationsModule,
        ],
        controllers: [StatusController, DevicesController, CommandsController],
        providers: [DevicesService, CommandsService],
        exports: [TypeOrmModule, DevicesService, CommandsService],
    })
], DevicesModule);
export { DevicesModule };
//# sourceMappingURL=devices.module.js.map