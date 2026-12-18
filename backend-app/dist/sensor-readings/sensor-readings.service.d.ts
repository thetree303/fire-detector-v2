import { DataSource, Repository } from 'typeorm';
import { Device } from '../devices/device.entity.js';
import type { GetReadingsQueryDto } from './dto/get-readings-query.dto.js';
import { SensorReading } from './sensor-reading.entity.js';
export declare class SensorReadingsService {
    private readonly dataSource;
    private readonly readingsRepo;
    private readonly devicesRepo;
    private readonly logger;
    constructor(dataSource: DataSource, readingsRepo: Repository<SensorReading>, devicesRepo: Repository<Device>);
    getDeviceReadings(deviceId: string, query: GetReadingsQueryDto): Promise<{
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
