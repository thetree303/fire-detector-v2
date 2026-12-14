import { type Relation } from 'typeorm';
import { Device } from './device.entity.js';
export declare class DeviceConfig {
    deviceId: string;
    flameTriggerLevel: number;
    smokeThreshold: number;
    gasThreshold: number;
    confirmCyclesN: number;
    maxPumpDurationSec: number;
    pumpHoldSec: number;
    updatedAt: Date;
    device: Relation<Device>;
}
