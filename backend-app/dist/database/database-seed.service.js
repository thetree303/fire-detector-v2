var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var DatabaseSeedService_1;
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { DeviceStatus } from '../devices/enums/device-status.enum.js';
import { DeviceType } from '../devices/enums/device-type.enum.js';
import { UserRole } from '../users/enums/user-role.enum.js';
import { User } from '../users/user.entity.js';
let DatabaseSeedService = DatabaseSeedService_1 = class DatabaseSeedService {
    usersRepo;
    devicesRepo;
    configsRepo;
    logger = new Logger(DatabaseSeedService_1.name);
    constructor(usersRepo, devicesRepo, configsRepo) {
        this.usersRepo = usersRepo;
        this.devicesRepo = devicesRepo;
        this.configsRepo = configsRepo;
    }
    async onApplicationBootstrap() {
        if (process.env.SKIP_DB_SEED === 'true')
            return;
        await this.seedInitialAdmin();
        await this.seedInitialDevice();
    }
    async seedInitialAdmin() {
        const username = process.env.INIT_ADMIN_USER || 'admin';
        const password = process.env.INIT_ADMIN_PASSWORD || 'admin123';
        const fullName = process.env.INIT_ADMIN_NAME || 'System Administrator';
        const existing = await this.usersRepo.findOneBy({ username });
        if (existing)
            return;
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
    async seedInitialDevice() {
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
        this.logger.log(`Ensured initial controller device "${deviceId}" (${zoneCode}) with default config`);
    }
};
DatabaseSeedService = DatabaseSeedService_1 = __decorate([
    Injectable(),
    __param(0, InjectRepository(User)),
    __param(1, InjectRepository(Device)),
    __param(2, InjectRepository(DeviceConfig)),
    __metadata("design:paramtypes", [Repository,
        Repository,
        Repository])
], DatabaseSeedService);
export { DatabaseSeedService };
//# sourceMappingURL=database-seed.service.js.map