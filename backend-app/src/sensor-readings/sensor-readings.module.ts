import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Device } from '../devices/device.entity.js';
import { SensorReading } from './sensor-reading.entity.js';
import { SensorReadingsController } from './sensor-readings.controller.js';
import { SensorReadingsService } from './sensor-readings.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([SensorReading, Device])],
  controllers: [SensorReadingsController],
  providers: [SensorReadingsService],
  exports: [TypeOrmModule, SensorReadingsService],
})
export class SensorReadingsModule {}
