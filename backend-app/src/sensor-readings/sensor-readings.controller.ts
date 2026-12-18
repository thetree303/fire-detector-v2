import { Controller, Get, Param, Query } from '@nestjs/common';
import { GetReadingsQueryDto } from './dto/get-readings-query.dto.js';
import { SensorReadingsService } from './sensor-readings.service.js';

@Controller('api/devices')
export class SensorReadingsController {
  constructor(private readonly sensorReadingsService: SensorReadingsService) {}

  @Get(':id/readings')
  getReadings(@Param('id') deviceId: string, @Query() query: GetReadingsQueryDto) {
    return this.sensorReadingsService.getDeviceReadings(deviceId, query);
  }
}
