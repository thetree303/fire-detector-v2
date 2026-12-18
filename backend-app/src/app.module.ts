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

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.get<string>(
          'DATABASE_URL',
          'postgres://fire_user:fire_pass@127.0.0.1:5432/fire_detector',
        ),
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
export class AppModule {}
