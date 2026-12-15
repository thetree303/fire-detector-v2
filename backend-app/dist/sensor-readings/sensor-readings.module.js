var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Device } from '../devices/device.entity.js';
import { SensorReading } from './sensor-reading.entity.js';
import { SensorReadingsController } from './sensor-readings.controller.js';
import { SensorReadingsService } from './sensor-readings.service.js';
let SensorReadingsModule = class SensorReadingsModule {
};
SensorReadingsModule = __decorate([
    Module({
        imports: [TypeOrmModule.forFeature([SensorReading, Device])],
        controllers: [SensorReadingsController],
        providers: [SensorReadingsService],
        exports: [TypeOrmModule, SensorReadingsService],
    })
], SensorReadingsModule);
export { SensorReadingsModule };
//# sourceMappingURL=sensor-readings.module.js.map