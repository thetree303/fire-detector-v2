import { Module } from '@nestjs/common';
import { MqttModule } from '../mqtt/mqtt.module.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [MqttModule],
  controllers: [HealthController],
})
export class HealthModule {}
