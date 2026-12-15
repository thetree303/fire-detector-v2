import { type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { Device } from '../devices/device.entity.js';
import { SensorReading } from './sensor-reading.entity.js';
export declare class SensorReadingsService implements OnModuleInit, OnModuleDestroy {
    private readonly dataSource;
    private readonly readingsRepo;
    private readonly devicesRepo;
    private readonly logger;
    private timer;
    constructor(dataSource: DataSource, readingsRepo: Repository<SensorReading>, devicesRepo: Repository<Device>);
    onModuleInit(): void;
    onModuleDestroy(): void;
    getDeviceReadings(deviceId: string, query: {
        limit?: string;
        from?: string;
        to?: string;
    }): Promise<{
        device_id: string;
        points: {
            reading_id: number;
            recorded_at: string;
            flame: number;
            smoke: number;
            gas: number;
            system_state: import("./enums/system-state.enum.js").SystemState;
            pump_on: boolean;
            alarm_on: boolean;
            mq_warmup: boolean;
            pump_limit: boolean;
        }[];
    }>;
    cleanupOldReadings(): Promise<number>;
}
