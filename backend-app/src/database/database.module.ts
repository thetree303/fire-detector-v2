import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module.js';
import { UsersModule } from '../users/users.module.js';
import { DatabaseSeedService } from './database-seed.service.js';

@Module({
  imports: [UsersModule, DevicesModule],
  providers: [DatabaseSeedService],
})
export class DatabaseModule {}
