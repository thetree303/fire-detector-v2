import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { Public } from '../auth/decorators/public.decorator.js';
import { MqttService } from '../mqtt/mqtt.service.js';

@Controller('api/health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mqttService: MqttService,
  ) {}

  @Public()
  @Get()
  async check(@Res() res: Response): Promise<void> {
    let dbOk = false;
    try {
      await this.dataSource.query('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }

    const mqttOk = this.mqttService.isConnected();
    const healthy = dbOk && mqttOk;

    res.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json({
      db: dbOk ? 'ok' : 'error',
      mqtt: mqttOk ? 'ok' : 'disconnected',
    });
  }
}
