import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { DeviceStatus } from '../devices/enums/device-status.enum.js';
import { DeviceType } from '../devices/enums/device-type.enum.js';
import { UserRole } from '../users/enums/user-role.enum.js';
import { User } from '../users/user.entity.js';

@Injectable()
export class DatabaseSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DatabaseSeedService.name);

  constructor(
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(Device) private readonly devicesRepo: Repository<Device>,
    @InjectRepository(DeviceConfig) private readonly configsRepo: Repository<DeviceConfig>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.SKIP_DB_SEED === 'true') return;
    await this.seedInitialAdmin();
    await this.seedInitialDevice();
  }

  private async seedInitialAdmin(): Promise<void> {
    const username = process.env.INIT_ADMIN_USER || 'admin';
    const password = process.env.INIT_ADMIN_PASSWORD || 'admin123';
    const fullName = process.env.INIT_ADMIN_NAME || 'System Administrator';

    const existing = await this.usersRepo.findOneBy({ username });
    if (existing) return;

    const passwordHash = await bcrypt.hash(password, 10);
    await this.usersRepo
      .createQueryBuilder()
      .insert()
      .into(User)
      .values({
        username,
        passwordHash,
        fullName,
        role: UserRole.ADMIN,
        isActive: true,
      })
      .orIgnore()
      .execute();

    this.logger.log(`Seeded initial ADMIN user "${username}"`);
  }

  private async seedInitialDevice(): Promise<void> {
    const deviceId = process.env.INIT_DEVICE_ID || 'dk-01';
    const deviceName = process.env.INIT_DEVICE_NAME || 'Lab Main Controller';
    const zoneCode = process.env.INIT_ZONE_CODE || 'zone-01';

    await this.devicesRepo
      .createQueryBuilder()
      .insert()
      .into(Device)
      .values({
        deviceId,
        deviceType: DeviceType.CONTROLLER,
        deviceName,
        zoneCode,
        status: DeviceStatus.OFFLINE,
        lastSeenAt: null,
        apiTokenHash: null,
      })
      .orIgnore()
      .execute();

    await this.configsRepo
      .createQueryBuilder()
      .insert()
      .into(DeviceConfig)
      .values({
        deviceId,
        flameTriggerLevel: 2500,
        smokeThreshold: 2000,
        gasThreshold: 2200,
        confirmCyclesN: 5,
        maxPumpDurationSec: 60,
        pumpHoldSec: 5,
      })
      .orIgnore()
      .execute();

    this.logger.log(
      `Ensured initial controller device "${deviceId}" (${zoneCode}) with default config`,
    );
  }
}
