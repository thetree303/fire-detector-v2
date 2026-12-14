import { type Relation } from 'typeorm';
import { DeviceConfig } from './device-config.entity.js';
import { DeviceStatus } from './enums/device-status.enum.js';
import { DeviceType } from './enums/device-type.enum.js';
export declare class Device {
    deviceId: string;
    deviceType: DeviceType;
    deviceName: string;
    zoneCode: string;
    status: DeviceStatus;
    lastSeenAt: Date | null;
    apiTokenHash: string | null;
    createdAt: Date;
    config?: Relation<DeviceConfig>;
}
