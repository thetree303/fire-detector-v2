import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { RefreshToken } from './auth/refresh-token.entity.js';
import { DatabaseModule } from './database/database.module.js';
import { InitialSchema1765000000000 } from './database/migrations/1765000000000-InitialSchema.js';
import { ReplaceSmokeWithDht111766000000000 } from './database/migrations/1766000000000-ReplaceSmokeWithDht11.js';
import { AddRefreshTokens1767000000000 } from './database/migrations/1767000000000-AddRefreshTokens.js';
import { AddManualAlarmTriggerSource1768000000000 } from './database/migrations/1768000000000-AddManualAlarmTriggerSource.js';
import { RemoveCameraSupport1769000000000 } from './database/migrations/1769000000000-RemoveCameraSupport.js';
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
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.get<string>(
          'DATABASE_URL',
          'postgres://fire_user:fire_pass@127.0.0.1:5432/fire_detector',
        ),
        entities: [
          User,
          FcmToken,
          RefreshToken,
          Device,
          DeviceConfig,
          SensorReading,
          Incident,
          DeviceCommand,
        ],
        migrations: [
          InitialSchema1765000000000,
          ReplaceSmokeWithDht111766000000000,
          AddRefreshTokens1767000000000,
          AddManualAlarmTriggerSource1768000000000,
          RemoveCameraSupport1769000000000,
        ],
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
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
