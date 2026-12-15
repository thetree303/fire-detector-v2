var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceCommand } from '../devices/device-command.entity.js';
import { Incident } from './incident.entity.js';
import { IncidentsController } from './incidents.controller.js';
import { IncidentsService } from './incidents.service.js';
let IncidentsModule = class IncidentsModule {
};
IncidentsModule = __decorate([
    Module({
        imports: [TypeOrmModule.forFeature([Incident, DeviceCommand])],
        controllers: [IncidentsController],
        providers: [IncidentsService],
        exports: [TypeOrmModule, IncidentsService],
    })
], IncidentsModule);
export { IncidentsModule };
//# sourceMappingURL=incidents.module.js.map