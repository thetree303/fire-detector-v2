import { Device } from '../devices/device.entity.js';
import { SystemState } from './enums/system-state.enum.js';
export declare class SensorReading {
    readingId: string;
    deviceId: string;
    recordedAt: Date;
    flame: number;
    smoke: number;
    gas: number;
    systemState: SystemState;
    pumpOn: boolean;
    alarmOn: boolean;
    mqWarmup: boolean;
    pumpLimit: boolean;
    device: Device;
}
