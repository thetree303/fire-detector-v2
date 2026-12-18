var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { InitialSchema1765000000000 } from './database/migrations/1765000000000-InitialSchema.js';
import { DeviceCommand } from './devices/device-command.entity.js';
import { DeviceConfig } from './devices/device-config.entity.js';
import { Device } from './devices/device.entity.js';
import { DevicesModule } from './devices/devices.module.js';
import { HealthModule } from './health/health.module.js';
import { Incident } from './incidents/incident.entity.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { MqttModule } from './mqtt/mqtt.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { SensorReading } from './sensor-readings/sensor-reading.entity.js';
import { SensorReadingsModule } from './sensor-readings/sensor-readings.module.js';
import { FcmToken } from './users/fcm-token.entity.js';
import { User } from './users/user.entity.js';
import { UsersModule } from './users/users.module.js';
let AppModule = class AppModule {
};
AppModule = __decorate([
    Module({
        imports: [
            ConfigModule.forRoot({ isGlobal: true }),
            ScheduleModule.forRoot(),
            TypeOrmModule.forRootAsync({
                inject: [ConfigService],
                useFactory: (config) => ({
                    type: 'postgres',
                    url: config.get('DATABASE_URL', 'postgres://fire_user:fire_pass@127.0.0.1:5432/fire_detector'),
                    entities: [User, FcmToken, Device, DeviceConfig, SensorReading, Incident, DeviceCommand],
                    migrations: [InitialSchema1765000000000],
                    synchronize: false,
                    migrationsRun: true,
                }),
            }),
            DatabaseModule,
            AuthModule,
            UsersModule,
            DevicesModule,
            SensorReadingsModule,
            IncidentsModule,
            NotificationsModule,
            MqttModule,
            HealthModule,
        ],
    })
], AppModule);
export { AppModule };
//# sourceMappingURL=app.module.js.map