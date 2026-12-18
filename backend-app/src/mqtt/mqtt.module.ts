import { Module, forwardRef } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module.js';
import { IncidentsModule } from '../incidents/incidents.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SensorReadingsModule } from '../sensor-readings/sensor-readings.module.js';
import { MqttIngestService } from './mqtt-ingest.service.js';
import { MqttService } from './mqtt.service.js';

@Module({
  imports: [
    forwardRef(() => DevicesModule),
    SensorReadingsModule,
    IncidentsModule,
    NotificationsModule,
  ],
  providers: [MqttIngestService, MqttService],
  exports: [MqttService, MqttIngestService],
})
export class MqttModule {}
