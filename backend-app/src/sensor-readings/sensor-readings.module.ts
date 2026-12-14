import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SensorReading } from './sensor-reading.entity.js';
import { SensorReadingsService } from './sensor-readings.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([SensorReading])],
  providers: [SensorReadingsService],
  exports: [TypeOrmModule, SensorReadingsService],
})
export class SensorReadingsModule {}
