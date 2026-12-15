import { Controller, Get, Param, Query } from '@nestjs/common';
import { SensorReadingsService } from './sensor-readings.service.js';

@Controller('api/devices')
export class SensorReadingsController {
  constructor(private readonly sensorReadingsService: SensorReadingsService) {}

  @Get(':id/readings')
  getReadings(
    @Param('id') deviceId: string,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.sensorReadingsService.getDeviceReadings(deviceId, { limit, from, to });
  }
}
