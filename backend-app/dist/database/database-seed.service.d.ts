import { type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { DeviceConfig } from '../devices/device-config.entity.js';
import { Device } from '../devices/device.entity.js';
import { User } from '../users/user.entity.js';
export declare class DatabaseSeedService implements OnApplicationBootstrap {
    private readonly config;
    private readonly usersRepo;
    private readonly devicesRepo;
    private readonly configsRepo;
    private readonly logger;
    constructor(config: ConfigService, usersRepo: Repository<User>, devicesRepo: Repository<Device>, configsRepo: Repository<DeviceConfig>);
    onApplicationBootstrap(): Promise<void>;
    private seedInitialAdmin;
    private seedInitialDevice;
}
