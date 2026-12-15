import { Controller, Get } from '@nestjs/common';
import { DevicesService } from './devices.service.js';

@Controller('api/status')
export class StatusController {
  constructor(private readonly devicesService: DevicesService) {}

  @Get()
  getStatus() {
    return this.devicesService.getSystemStatus();
  }
}
