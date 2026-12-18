var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module, forwardRef } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module.js';
import { IncidentsModule } from '../incidents/incidents.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SensorReadingsModule } from '../sensor-readings/sensor-readings.module.js';
import { MqttIngestService } from './mqtt-ingest.service.js';
import { MqttService } from './mqtt.service.js';
let MqttModule = class MqttModule {
};
MqttModule = __decorate([
    Module({
        imports: [
            forwardRef(() => DevicesModule),
            SensorReadingsModule,
            IncidentsModule,
            NotificationsModule,
        ],
        providers: [MqttIngestService, MqttService],
        exports: [MqttService, MqttIngestService],
    })
], MqttModule);
export { MqttModule };
//# sourceMappingURL=mqtt.module.js.map